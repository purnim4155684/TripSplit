import { isValidPhone10 } from '../utils/account';
import type {
  CurrencyCode,
  Expense,
  MemberRole,
  MemberStatus,
  RouteStop,
  SettlementRecord,
  Trip,
  TripLog,
  TripLogAction,
  TripMember,
  TripStatus,
  UserActivity,
  UserActivityAction,
  UserProfile,
} from '../types/trip';

interface TimestampLike {
  toDate: () => Date;
}

function isTimestampLike(value: unknown): value is TimestampLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as TimestampLike).toDate === 'function'
  );
}

/**
 * Normalizes Firestore Timestamp values, Date objects, or ISO strings into an ISO-8601 string.
 */
export function toIsoString(val: unknown, fallbackIso?: string): string {
  if (isTimestampLike(val)) {
    return val.toDate().toISOString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'string') return val;
  return fallbackIso ?? new Date().toISOString();
}

export function makeId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${raw}`;
}

export function makeJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'TRP';
  for (let i = 0; i < 5; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function parseUserProfileDoc(uid: string, data: Record<string, unknown>): UserProfile {
  return {
    uid: String(data.uid ?? uid),
    displayName: String(data.displayName ?? 'Traveler'),
    email: typeof data.email === 'string' ? data.email : null,
    phone: typeof data.phone === 'string' && isValidPhone10(data.phone) ? data.phone : null,
    phoneVerified: Boolean(data.phoneVerified),
    emergencyContact:
      typeof data.emergencyContact === 'string' ? data.emergencyContact : null,
    paymentHandle: typeof data.paymentHandle === 'string' ? data.paymentHandle : null,
    hasPassword: Boolean(data.hasPassword),
    authProviders: Array.isArray(data.authProviders) ? data.authProviders.map(String) : [],
    onboardingCompleted: Boolean(data.onboardingCompleted),
    tripIds: Array.isArray(data.tripIds) ? data.tripIds.map(String) : [],
    deletedTripIds: Array.isArray(data.deletedTripIds) ? data.deletedTripIds.map(String) : [],
    createdAt: data.createdAt ? toIsoString(data.createdAt) : undefined,
    updatedAt: toIsoString(data.updatedAt),
  };
}

export function parseUserActivityDoc(
  id: string,
  data: Record<string, unknown>,
): UserActivity {
  return {
    id,
    action: (data.action ?? 'profile_updated') as UserActivityAction,
    summary: String(data.summary ?? ''),
    tripId: typeof data.tripId === 'string' ? data.tripId : null,
    createdAt: toIsoString(data.createdAt),
  };
}

export function parseTripDoc(id: string, data: Record<string, unknown>): Trip {
  return {
    id,
    name: String(data.name ?? ''),
    origin: String(data.origin ?? ''),
    destination: String(data.destination ?? ''),
    startDate: String(data.startDate ?? ''),
    endDate: String(data.endDate ?? ''),
    baseCurrency: (data.baseCurrency ?? 'INR') as CurrencyCode,
    status: (data.status ?? 'active') as TripStatus,
    joinCode: String(data.joinCode ?? ''),
    createdBy: String(data.createdBy ?? ''),
    createdAt: toIsoString(data.createdAt),
    closedAt: data.closedAt ? toIsoString(data.closedAt) : null,
    leftUids: Array.isArray(data.leftUids) ? data.leftUids.map(String) : [],
    removedUids: Array.isArray(data.removedUids) ? data.removedUids.map(String) : [],
  };
}

export function parseMemberDoc(id: string, data: Record<string, unknown>): TripMember {
  return {
    id,
    uid: String(data.uid ?? id),
    displayName: String(data.displayName ?? 'Member'),
    email: typeof data.email === 'string' ? data.email : null,
    phone: typeof data.phone === 'string' ? data.phone : null,
    emergencyContact: typeof data.emergencyContact === 'string' ? data.emergencyContact : null,
    paymentHandle: typeof data.paymentHandle === 'string' ? data.paymentHandle : null,
    role: (data.role ?? 'member') as MemberRole,
    status: (data.status ?? 'active') as MemberStatus,
    joinedAt: String(data.joinedAt ?? new Date().toISOString()),
    leftAt: data.leftAt ? String(data.leftAt) : null,
  };
}

export function parseStopDoc(id: string, data: Record<string, unknown>): RouteStop {
  return {
    id,
    name: String(data.name ?? ''),
    type: (data.type ?? 'stop') as RouteStop['type'],
    order: Number(data.order ?? 0),
    arrivalAt: String(data.arrivalAt ?? ''),
    departureAt: String(data.departureAt ?? ''),
    durationLabel: String(data.durationLabel ?? ''),
    travelModeFromPrev: (data.travelModeFromPrev ?? null) as RouteStop['travelModeFromPrev'],
    notes: String(data.notes ?? ''),
    lat: typeof data.lat === 'number' ? data.lat : null,
    lng: typeof data.lng === 'number' ? data.lng : null,
  };
}

export function parseExpenseDoc(id: string, data: Record<string, unknown>): Expense {
  return {
    id,
    title: String(data.title ?? ''),
    amountMinor: Number(data.amountMinor ?? 0),
    category: (data.category ?? 'other') as Expense['category'],
    occurredAt: String(data.occurredAt ?? ''),
    paidByMemberId: String(data.paidByMemberId ?? ''),
    splitType: (data.splitType ?? 'equal') as Expense['splitType'],
    shares: Array.isArray(data.shares) ? (data.shares as Expense['shares']) : [],
    isFixedAdvance: Boolean(data.isFixedAdvance),
    adminOverrideMemberIds: Array.isArray(data.adminOverrideMemberIds)
      ? data.adminOverrideMemberIds.map(String)
      : [],
    createdByUid: String(data.createdByUid ?? ''),
    createdAt: toIsoString(data.createdAt),
    notes: typeof data.notes === 'string' ? data.notes : undefined,
  };
}

export function parseSettlementDoc(
  id: string,
  data: Record<string, unknown>,
): SettlementRecord {
  return {
    id,
    fromMemberId: String(data.fromMemberId ?? ''),
    toMemberId: String(data.toMemberId ?? ''),
    amountMinor: Number(data.amountMinor ?? 0),
    occurredAt: String(data.occurredAt ?? ''),
    notes: typeof data.notes === 'string' ? data.notes : null,
    createdByUid: String(data.createdByUid ?? ''),
    createdAt: toIsoString(data.createdAt),
  };
}

export function parseTripLogDoc(id: string, data: Record<string, unknown>): TripLog {
  return {
    id,
    action: (data.action ?? 'trip_created') as TripLogAction,
    actorUid: String(data.actorUid ?? ''),
    actorName: String(data.actorName ?? 'Traveler'),
    summary: String(data.summary ?? ''),
    targetMemberId: data.targetMemberId ? String(data.targetMemberId) : null,
    createdAt: toIsoString(data.createdAt),
  };
}

export function sortTripsNewestFirst(trips: readonly Trip[]): Trip[] {
  return [...trips].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function sortMembersByJoinedAt(members: readonly TripMember[]): TripMember[] {
  return [...members].sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
}

export function sortStopsByOrder(stops: readonly RouteStop[]): RouteStop[] {
  return [...stops].sort((a, b) => a.order - b.order);
}

export function sortExpensesNewestFirst(expenses: readonly Expense[]): Expense[] {
  return [...expenses].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

export function sortSettlementsNewestFirst(
  settlements: readonly SettlementRecord[],
): SettlementRecord[] {
  return [...settlements].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}
