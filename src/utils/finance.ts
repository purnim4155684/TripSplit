import type {
  CurrencyCode,
  DaySpendPoint,
  Expense,
  ExpenseCategory,
  ExpenseShare,
  MemberBalance,
  MemberRole,
  MemberStatus,
  RouteStop,
  SettlementRecord,
  SettlementTransfer,
  Trip,
  TripAnalytics,
  TripMember,
  TripStatus,
} from '../types/trip';

const CURRENCY_CONFIG: Record<CurrencyCode, { locale: string; symbol: string; decimals: number }> = {
  INR: { locale: 'en-IN', symbol: '₹', decimals: 2 },
  USD: { locale: 'en-US', symbol: '$', decimals: 2 },
  EUR: { locale: 'de-DE', symbol: '€', decimals: 2 },
  GBP: { locale: 'en-GB', symbol: '£', decimals: 2 },
  JPY: { locale: 'ja-JP', symbol: '¥', decimals: 0 },
};

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'stay',
  'food',
  'transport',
  'activities',
  'shopping',
  'other',
];

export function toMinorUnits(amountMajor: number, currency: CurrencyCode = 'INR'): number {
  if (!Number.isFinite(amountMajor)) return 0;
  const factor = CURRENCY_CONFIG[currency].decimals === 0 ? 1 : 100;
  return Math.round(amountMajor * factor);
}

export function fromMinorUnits(minor: number, currency: CurrencyCode = 'INR'): number {
  const factor = CURRENCY_CONFIG[currency].decimals === 0 ? 1 : 100;
  return minor / factor;
}

export function formatMoney(minor: number, currency: CurrencyCode = 'INR'): string {
  const cfg = CURRENCY_CONFIG[currency];
  const value = fromMinorUnits(Math.abs(minor), currency);
  const formatted = new Intl.NumberFormat(cfg.locale, {
    minimumFractionDigits: cfg.decimals === 0 ? 0 : (minor % 100 === 0 ? 0 : 2),
    maximumFractionDigits: cfg.decimals,
  }).format(value);
  return `${minor < 0 ? '-' : ''}${cfg.symbol}${formatted}`;
}

export function formatMoneyPrecise(minor: number, currency: CurrencyCode = 'INR'): string {
  const cfg = CURRENCY_CONFIG[currency];
  const value = fromMinorUnits(Math.abs(minor), currency);
  const formatted = new Intl.NumberFormat(cfg.locale, {
    minimumFractionDigits: cfg.decimals,
    maximumFractionDigits: cfg.decimals,
  }).format(value);
  return `${minor < 0 ? '-' : ''}${cfg.symbol}${formatted}`;
}

/**
 * Checks whether a member was active in the trip at the expense timestamp.
 * Late joiners (joinedAt > occurredAt) and early leavers (leftAt < occurredAt)
 * are excluded by default unless explicitly overridden by a Trip Admin.
 */
export function isMemberEligibleAt(member: TripMember, occurredAtIso: string): boolean {
  const expenseMs = Date.parse(occurredAtIso);
  const joinedMs = Date.parse(member.joinedAt);
  if (Number.isNaN(expenseMs) || Number.isNaN(joinedMs)) {
    return member.status === 'active';
  }
  if (expenseMs < joinedMs) {
    return false;
  }
  if (member.leftAt) {
    const leftMs = Date.parse(member.leftAt);
    if (!Number.isNaN(leftMs) && expenseMs > leftMs) {
      return false;
    }
  } else if (member.status === 'removed') {
    return false;
  }
  return true;
}

/**
 * Splits an integer minor-unit total evenly across selected memberIds.
 * Remainder pennies/paise are distributed deterministically (+1 minor unit
 * to the first R members sorted lexicographically) so sum(shares) === totalMinor.
 */
export function computeEqualSplitShares(
  totalMinor: number,
  memberIds: string[],
): ExpenseShare[] {
  const uniqueSorted = Array.from(new Set(memberIds)).sort((a, b) => a.localeCompare(b));
  if (uniqueSorted.length === 0 || totalMinor <= 0) {
    return uniqueSorted.map((memberId) => ({ memberId, amountMinor: 0 }));
  }

  const count = uniqueSorted.length;
  const base = Math.floor(totalMinor / count);
  const remainder = totalMinor % count;

  return uniqueSorted.map((memberId, idx) => ({
    memberId,
    amountMinor: base + (idx < remainder ? 1 : 0),
  }));
}

export function resolveExactSplitShares(
  selectedIds: string[],
  exactInputs: Record<string, string>,
  fallbackEqualShares: ExpenseShare[],
  currency: CurrencyCode = 'INR',
): ExpenseShare[] {
  const fallbackMap: Record<string, number> = {};
  for (const s of fallbackEqualShares) {
    fallbackMap[s.memberId] = s.amountMinor;
  }
  return selectedIds.map((memberId) => {
    const raw = exactInputs[memberId];
    if (raw === undefined) {
      return { memberId, amountMinor: fallbackMap[memberId] ?? 0 };
    }
    const parsed = Number(raw);
    return {
      memberId,
      amountMinor: Number.isFinite(parsed) && parsed >= 0 ? toMinorUnits(parsed, currency) : 0,
    };
  });
}

export function validateExactSplitShares(
  totalMinor: number,
  shares: ExpenseShare[],
): { valid: boolean; sumMinor: number; diffMinor: number } {
  const sumMinor = shares.reduce((acc, s) => acc + Math.round(s.amountMinor), 0);
  const diffMinor = totalMinor - sumMinor;
  return {
    valid: totalMinor > 0 && shares.length > 0 && diffMinor === 0 && shares.every((s) => s.amountMinor >= 0),
    sumMinor,
    diffMinor,
  };
}

/**
 * Calculates each member's running Paid, Consumed, En-Route Settlement adjustments,
 * and Net Balance. En-route settlements transfer credit from payer to recipient
 * without inflating total trip expenditure.
 */
export function calculateMemberBalances(
  members: TripMember[],
  expenses: Expense[],
  settlementRecords: SettlementRecord[] = [],
): MemberBalance[] {
  const paidMap: Record<string, number> = {};
  const consumedMap: Record<string, number> = {};
  const settledPaidMap: Record<string, number> = {};
  const settledReceivedMap: Record<string, number> = {};

  for (const m of members) {
    paidMap[m.id] = 0;
    consumedMap[m.id] = 0;
    settledPaidMap[m.id] = 0;
    settledReceivedMap[m.id] = 0;
  }

  for (const exp of expenses) {
    paidMap[exp.paidByMemberId] = (paidMap[exp.paidByMemberId] ?? 0) + exp.amountMinor;
    for (const share of exp.shares) {
      consumedMap[share.memberId] = (consumedMap[share.memberId] ?? 0) + share.amountMinor;
    }
  }

  for (const rec of settlementRecords) {
    if (rec.amountMinor > 0 && rec.fromMemberId !== rec.toMemberId) {
      settledPaidMap[rec.fromMemberId] = (settledPaidMap[rec.fromMemberId] ?? 0) + rec.amountMinor;
      settledReceivedMap[rec.toMemberId] = (settledReceivedMap[rec.toMemberId] ?? 0) + rec.amountMinor;
    }
  }

  return members.map((m) => {
    const paidMinor = paidMap[m.id] ?? 0;
    const consumedMinor = consumedMap[m.id] ?? 0;
    const settledPaidMinor = settledPaidMap[m.id] ?? 0;
    const settledReceivedMinor = settledReceivedMap[m.id] ?? 0;
    return {
      memberId: m.id,
      displayName: m.displayName,
      role: m.role,
      status: m.status,
      paidMinor,
      consumedMinor,
      settledPaidMinor,
      settledReceivedMinor,
      netMinor: (paidMinor - consumedMinor) + settledPaidMinor - settledReceivedMinor,
    };
  });
}

/**
 * Deterministic min-cash-flow debt simplification.
 * 1) Exact-pair cancellation pass matches equal debtor/creditor balances first
 *    to reduce transfer count below N-1 whenever exact subsets exist.
 * 2) Greedy largest-debtor to largest-creditor matching settles remaining nets.
 * Eliminates circular debts (A -> B -> C -> A) with exact integer minor units.
 */
export function simplifyDebts(balances: MemberBalance[]): SettlementTransfer[] {
  const creditors = balances
    .filter((b) => b.netMinor > 0)
    .map((b) => ({ memberId: b.memberId, name: b.displayName, remaining: b.netMinor }))
    .sort((a, b) => b.remaining - a.remaining || a.memberId.localeCompare(b.memberId));

  const debtors = balances
    .filter((b) => b.netMinor < 0)
    .map((b) => ({ memberId: b.memberId, name: b.displayName, remaining: -b.netMinor }))
    .sort((a, b) => b.remaining - a.remaining || a.memberId.localeCompare(b.memberId));

  const transfers: SettlementTransfer[] = [];

  // Pass 1: exact-amount 1-to-1 matches eliminate two nodes per single transfer
  for (const debtor of debtors) {
    if (debtor.remaining <= 0) continue;
    const exactCreditor = creditors.find(
      (c) => c.remaining === debtor.remaining && c.memberId !== debtor.memberId,
    );
    if (exactCreditor) {
      transfers.push({
        fromMemberId: debtor.memberId,
        fromName: debtor.name,
        toMemberId: exactCreditor.memberId,
        toName: exactCreditor.name,
        amountMinor: debtor.remaining,
      });
      debtor.remaining = 0;
      exactCreditor.remaining = 0;
    }
  }

  // Pass 2: greedy matching of remaining sorted debtors and creditors
  const remDebtors = debtors
    .filter((d) => d.remaining > 0)
    .sort((a, b) => b.remaining - a.remaining || a.memberId.localeCompare(b.memberId));
  const remCreditors = creditors
    .filter((c) => c.remaining > 0)
    .sort((a, b) => b.remaining - a.remaining || a.memberId.localeCompare(b.memberId));

  let i = 0;
  let j = 0;

  while (i < remDebtors.length && j < remCreditors.length) {
    const debtor = remDebtors[i];
    const creditor = remCreditors[j];
    const transferMinor = Math.min(debtor.remaining, creditor.remaining);

    if (transferMinor > 0 && debtor.memberId !== creditor.memberId) {
      transfers.push({
        fromMemberId: debtor.memberId,
        fromName: debtor.name,
        toMemberId: creditor.memberId,
        toName: creditor.name,
        amountMinor: transferMinor,
      });
    }

    debtor.remaining -= transferMinor;
    creditor.remaining -= transferMinor;

    if (debtor.remaining === 0) i += 1;
    if (creditor.remaining === 0) j += 1;
  }

  return transfers;
}

export function buildTripAnalytics(
  members: TripMember[],
  expenses: Expense[],
  settlementRecords: SettlementRecord[] = [],
): TripAnalytics {
  const totalMinor = expenses.reduce((acc, exp) => acc + exp.amountMinor, 0);
  const balances = calculateMemberBalances(members, expenses, settlementRecords);
  const settlements = simplifyDebts(balances);

  const catTotals: Record<ExpenseCategory, { totalMinor: number; count: number }> = {
    stay: { totalMinor: 0, count: 0 },
    food: { totalMinor: 0, count: 0 },
    transport: { totalMinor: 0, count: 0 },
    activities: { totalMinor: 0, count: 0 },
    shopping: { totalMinor: 0, count: 0 },
    other: { totalMinor: 0, count: 0 },
  };

  const dayMap: Record<string, number> = {};

  for (const exp of expenses) {
    const bucket = catTotals[exp.category] ?? catTotals.other;
    bucket.totalMinor += exp.amountMinor;
    bucket.count += 1;

    const dayKey = exp.occurredAt.slice(0, 10);
    dayMap[dayKey] = (dayMap[dayKey] ?? 0) + exp.amountMinor;
  }

  const categoryBreakdown = EXPENSE_CATEGORIES.map((category) => {
    const entry = catTotals[category];
    return {
      category,
      totalMinor: entry.totalMinor,
      count: entry.count,
      percentage: totalMinor > 0 ? Math.round((entry.totalMinor / totalMinor) * 1000) / 10 : 0,
    };
  }).sort((a, b) => b.totalMinor - a.totalMinor);

  const sortedDays = Object.keys(dayMap).sort((a, b) => a.localeCompare(b));
  let running = 0;
  const dayTrend: DaySpendPoint[] = sortedDays.map((date) => {
    const daily = dayMap[date];
    running += daily;
    return {
      date,
      totalMinor: daily,
      cumulativeMinor: running,
    };
  });

  const activeMemberCount = Math.max(1, members.length);
  return {
    totalMinor,
    perPersonAverageMinor: Math.round(totalMinor / activeMemberCount),
    expenseCount: expenses.length,
    categoryBreakdown,
    dayTrend,
    balances,
    settlements,
  };
}

export function normalizeStopSequence(stops: RouteStop[]): RouteStop[] {
  return stops.map((stop, idx) => ({
    ...stop,
    order: idx,
    type: idx === 0 ? 'origin' : idx === stops.length - 1 ? 'destination' : 'stop',
    travelModeFromPrev: idx === 0 ? null : stop.travelModeFromPrev ?? 'car',
  }));
}

export function insertStopBetween(
  stops: RouteStop[],
  newStop: Omit<RouteStop, 'order' | 'type'>,
  afterStopId: string | null,
): RouteStop[] {
  const ordered = [...stops].sort((a, b) => a.order - b.order);
  const created: RouteStop = {
    ...newStop,
    order: 0,
    type: 'stop',
  };

  if (afterStopId === null) {
    return normalizeStopSequence([created, ...ordered]);
  }

  const idx = ordered.findIndex((s) => s.id === afterStopId);
  if (idx === -1) {
    return normalizeStopSequence([...ordered, created]);
  }

  const next = [...ordered.slice(0, idx + 1), created, ...ordered.slice(idx + 1)];
  return normalizeStopSequence(next);
}

export function reorderStops(
  stops: RouteStop[],
  fromIndex: number,
  toIndex: number,
): RouteStop[] {
  const ordered = [...stops].sort((a, b) => a.order - b.order);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ordered.length ||
    toIndex >= ordered.length ||
    fromIndex === toIndex
  ) {
    return normalizeStopSequence(ordered);
  }
  const [moved] = ordered.splice(fromIndex, 1);
  ordered.splice(toIndex, 0, moved);
  return normalizeStopSequence(ordered);
}

/**
 * Resolves a user's membership status for a trip using trip-level UID arrays
 * and (when available) the live TripMember document.
 */
export function getUserMembershipStatusForTrip(
  trip: Pick<Trip, 'leftUids' | 'removedUids'>,
  uid: string,
  memberDoc?: Pick<TripMember, 'status'> | null,
): MemberStatus {
  if (memberDoc) return memberDoc.status;
  if (trip.removedUids?.includes(uid)) return 'removed';
  if (trip.leftUids?.includes(uid)) return 'left';
  return 'active';
}

export interface TripMembershipPermissions {
  isActiveInTrip: boolean;
  isViewOnlyMember: boolean;
  canEditTripContent: boolean;
  isActiveAdmin: boolean;
  canRejoinOwnTrip: boolean;
  canDeleteOwnTripFromDashboard: boolean;
}

/**
 * Computes deterministic capabilities for the signed-in user within a trip:
 * - Left or removed members are strictly view-only in Itinerary, Expenses, and trip mutations.
 * - Left or removed members can Rejoin (while trip is active) or Delete from their own dashboard forever.
 * - Admin powers require the user to be currently active in the trip.
 */
export function getTripMembershipPermissions(params: {
  tripStatus: TripStatus;
  memberStatus: MemberStatus;
  memberRole: MemberRole | null;
  isCreator: boolean;
}): TripMembershipPermissions {
  const isActiveInTrip = params.memberStatus === 'active';
  const isViewOnlyMember = !isActiveInTrip;
  const isTripActive = params.tripStatus === 'active';
  const isActiveAdmin =
    isActiveInTrip && (params.isCreator || params.memberRole === 'admin');

  return {
    isActiveInTrip,
    isViewOnlyMember,
    canEditTripContent: isTripActive && isActiveInTrip,
    isActiveAdmin,
    canRejoinOwnTrip: isTripActive && isViewOnlyMember,
    canDeleteOwnTripFromDashboard: isViewOnlyMember,
  };
}

/**
 * Computes what an active Trip Admin can do to a target member row:
 * - Admin can only promote/demote members who are currently active in the trip (never left/removed).
 * - Admin can only remove active non-creator, non-self members (never rejoin them).
 */
export function getAdminTargetMemberControls(params: {
  isActorActiveAdmin: boolean;
  isTripEditable: boolean;
  actorUid: string;
  tripCreatorUid: string;
  target: Pick<TripMember, 'uid' | 'status'>;
}): {
  canChangeRole: boolean;
  canRemove: boolean;
  canAdminRejoin: false;
} {
  const isTargetCreator = params.target.uid === params.tripCreatorUid;
  const isTargetSelf = params.target.uid === params.actorUid;
  const isTargetActive = params.target.status === 'active';

  return {
    canChangeRole:
      params.isActorActiveAdmin &&
      params.isTripEditable &&
      !isTargetCreator &&
      isTargetActive,
    canRemove:
      params.isActorActiveAdmin &&
      params.isTripEditable &&
      !isTargetCreator &&
      !isTargetSelf &&
      isTargetActive,
    canAdminRejoin: false,
  };
}
