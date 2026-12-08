import type { DemoTripBundle, DemoWorkspaceState } from '../data/demoTrip';
import { sortExpensesNewestFirst } from '../lib/firestoreMappers';
import type {
  CurrencyCode,
  Expense,
  MemberStatus,
  RouteStop,
  SettlementRecord,
  TravelMode,
  Trip,
  TripLog,
  TripLogAction,
  TripMember,
  UserProfile,
} from '../types/trip';
import { getUserMembershipStatusForTrip } from './finance';

export type ActiveTab =
  | 'dashboard'
  | 'itinerary'
  | 'expenses'
  | 'balances'
  | 'members'
  | 'settlement'
  | 'account';

export interface CreateTripInput {
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: CurrencyCode;
  initialTravelMode: TravelMode;
}

export type StopPatch = Partial<
  Pick<
    RouteStop,
    'name' | 'arrivalAt' | 'departureAt' | 'durationLabel' | 'travelModeFromPrev' | 'notes'
  >
>;

/**
 * Keeps the currently selected trip if it still exists in the user's trip list,
 * otherwise falls back to the newest trip or null.
 */
export function resolveSelectedTripId(
  currentTripId: string | null,
  trips: readonly Trip[],
): string | null {
  if (currentTripId && trips.some((t) => t.id === currentTripId)) {
    return currentTripId;
  }
  return trips[0]?.id ?? null;
}

export function applyOptimisticExpenseUpdate(
  expenses: readonly Expense[],
  expenseId: string,
  patch: Omit<Expense, 'id' | 'createdByUid' | 'createdAt'>,
): Expense[] {
  return sortExpensesNewestFirst(
    expenses.map((e) => (e.id === expenseId ? { ...e, ...patch } : e)),
  );
}

export function applyOptimisticExpenseCreate(
  expenses: readonly Expense[],
  created: Expense,
): Expense[] {
  return sortExpensesNewestFirst([
    created,
    ...expenses.filter((e) => e.id !== created.id),
  ]);
}

export function applyOptimisticExpenseDelete(
  expenses: readonly Expense[],
  expenseId: string,
): Expense[] {
  return expenses.filter((e) => e.id !== expenseId);
}

export function applyOptimisticStopPatch(
  stops: readonly RouteStop[],
  stopId: string,
  patch: StopPatch,
): RouteStop[] {
  return stops.map((s) => (s.id === stopId ? { ...s, ...patch } : s));
}

export function applyOptimisticSettlementDelete(
  settlements: readonly SettlementRecord[],
  settlementId: string,
): SettlementRecord[] {
  return settlements.filter((s) => s.id !== settlementId);
}

export function applyDemoBundleMutation(
  workspace: DemoWorkspaceState,
  actor: { uid: string; displayName: string },
  updater: (bundle: DemoTripBundle) => DemoTripBundle,
  logAction?: { action: TripLogAction; summary: string; targetMemberId?: string | null },
): DemoWorkspaceState {
  const targetId = workspace.selectedTripId || workspace.bundles[0]?.trip.id;
  return {
    ...workspace,
    bundles: workspace.bundles.map((b) => {
      if (b.trip.id !== targetId) return b;
      const next = updater(b);
      if (!logAction) return next;
      const logEntry: TripLog = {
        id: `demo_log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        action: logAction.action,
        actorUid: actor.uid,
        actorName: actor.displayName,
        summary: logAction.summary,
        targetMemberId: logAction.targetMemberId ?? null,
        createdAt: new Date().toISOString(),
      };
      return { ...next, logs: [logEntry, ...next.logs] };
    }),
  };
}

export function applyDemoProfileUpdate(
  workspace: DemoWorkspaceState,
  demoUid: string,
  updatedProfile: UserProfile,
): DemoWorkspaceState {
  return {
    ...workspace,
    bundles: workspace.bundles.map((b) => ({
      ...b,
      members: b.members.map((m) =>
        m.uid === demoUid
          ? {
              ...m,
              displayName: updatedProfile.displayName,
              email: updatedProfile.email,
              phone: updatedProfile.phone,
              emergencyContact: updatedProfile.emergencyContact,
              paymentHandle: updatedProfile.paymentHandle,
            }
          : m,
      ),
    })),
  };
}

export function buildNewDemoTripBundle(
  input: CreateTripInput,
  demoUid: string,
  profile: UserProfile,
  nowIso = new Date().toISOString(),
): DemoTripBundle {
  const stamp = Date.now().toString(36);
  const tripId = `demo_trip_${stamp}`;
  const joinCode = `DM${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

  return {
    trip: {
      id: tripId,
      name: input.name.trim(),
      origin: input.origin.trim(),
      destination: input.destination.trim(),
      startDate: input.startDate,
      endDate: input.endDate,
      baseCurrency: input.baseCurrency,
      status: 'active',
      joinCode,
      createdBy: demoUid,
      createdAt: nowIso,
      closedAt: null,
    },
    members: [
      {
        id: demoUid,
        uid: demoUid,
        displayName: profile.displayName,
        email: profile.email,
        phone: profile.phone,
        emergencyContact: profile.emergencyContact,
        paymentHandle: profile.paymentHandle,
        role: 'admin',
        status: 'active',
        joinedAt: nowIso,
        leftAt: null,
      },
    ],
    stops: [
      {
        id: `stop_${stamp}_0`,
        name: input.origin.trim(),
        type: 'origin',
        order: 0,
        arrivalAt: `${input.startDate}T08:00`,
        departureAt: `${input.startDate}T09:00`,
        durationLabel: 'Departure',
        travelModeFromPrev: null,
        notes: 'Trip starting point',
      },
      {
        id: `stop_${stamp}_1`,
        name: input.destination.trim(),
        type: 'destination',
        order: 1,
        arrivalAt: `${input.endDate}T12:00`,
        departureAt: `${input.endDate}T18:00`,
        durationLabel: 'Final stop',
        travelModeFromPrev: input.initialTravelMode,
        notes: 'Trip destination',
      },
    ],
    expenses: [],
    settlements: [],
    logs: [
      {
        id: `demo_log_${stamp}`,
        action: 'trip_created',
        actorUid: demoUid,
        actorName: profile.displayName,
        summary: `${profile.displayName} created "${input.name.trim()}" (${input.origin.trim()} → ${input.destination.trim()}).`,
        createdAt: nowIso,
      },
    ],
  };
}

export function buildMemberStatusMap(
  trips: readonly Trip[],
  userUid: string,
  activeTripId: string | null,
  activeMember: TripMember | undefined,
  demoBundles?: readonly DemoTripBundle[],
): Record<string, MemberStatus> {
  const map: Record<string, MemberStatus> = {};
  for (const trip of trips) {
    const liveMember =
      trip.id === activeTripId
        ? activeMember
        : demoBundles
            ?.find((b) => b.trip.id === trip.id)
            ?.members.find((m) => m.uid === userUid);
    map[trip.id] = getUserMembershipStatusForTrip(trip, userUid, liveMember);
  }
  return map;
}

export function buildFallbackUserProfile(
  user: { uid: string; displayName: string | null; email: string | null } | null,
  providerIds: string[],
  nowIso = new Date().toISOString(),
): UserProfile {
  return {
    uid: user?.uid ?? '',
    displayName: user?.displayName ?? user?.email?.split('@')[0] ?? 'Traveler',
    email: user?.email ?? null,
    phone: null,
    phoneVerified: false,
    emergencyContact: null,
    paymentHandle: null,
    hasPassword: providerIds.includes('password'),
    authProviders: providerIds,
    onboardingCompleted: false,
    tripIds: [],
    deletedTripIds: [],
    updatedAt: nowIso,
  };
}
