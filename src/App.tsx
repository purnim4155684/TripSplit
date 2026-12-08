import { useEffect, useMemo, useState } from 'react';
import { signOut, updateProfile } from 'firebase/auth';
import { auth } from './lib/firebase';
import {
  createCloudExpense,
  createCloudTrip,
  deleteCloudExpense,
  deleteCloudSettlement,
  deleteCloudTripFromDashboard,
  joinCloudTripByCode,
  leaveCloudTrip,
  recordCloudSettlement,
  rejoinCloudTrip,
  removeCloudMember,
  syncCloudStops,
  updateCloudExpense,
  updateCloudMemberRole,
  updateCloudStop,
  updateCloudTripSettings,
  updateCloudTripStatus,
  updateMyAccountProfile,
} from './lib/firestoreTrips';
import { DEMO_USER_UID } from './data/demoTrip';
import type {
  CurrencyCode,
  Expense,
  MemberStatus,
  RouteStop,
  SettlementRecord,
  Trip,
  TripMember,
  TripStatus,
  UserProfile,
} from './types/trip';
import {
  buildTripAnalytics,
  formatMoneyPrecise,
  getTripMembershipPermissions,
  normalizeStopSequence,
} from './utils/finance';
import {
  applyDemoProfileUpdate,
  applyOptimisticExpenseCreate,
  applyOptimisticExpenseDelete,
  applyOptimisticExpenseUpdate,
  applyOptimisticSettlementDelete,
  applyOptimisticStopPatch,
  buildFallbackUserProfile,
  buildMemberStatusMap,
  buildNewDemoTripBundle,
  type ActiveTab,
  type CreateTripInput,
  type StopPatch,
} from './utils/workspaceState';
import { useCloudTripWorkspace } from './hooks/useCloudTripWorkspace';
import { useDemoWorkspace } from './hooks/useDemoWorkspace';
import { AppShell } from './components/AppShell';
import { AuthScreen } from './components/AuthScreen';
import { MyAccountView } from './components/MyAccountView';
import { UserDashboardView } from './components/UserDashboardView';
import { RoutePlannerView } from './components/RoutePlannerView';
import { ExpensesView } from './components/ExpensesView';
import { BalancesMembersView } from './components/BalancesMembersView';
import { MembersView } from './components/MembersView';
import { SettlementView } from './components/SettlementView';
import { ExpenseModal } from './components/ExpenseModal';
import { SettlementModal } from './components/SettlementModal';
import { CreateTripModal, JoinTripModal, TripSettingsModal } from './components/TripModals';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  const cloud = useCloudTripWorkspace();
  const demo = useDemoWorkspace(Boolean(cloud.user));

  // Modals & UI Helpers
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [settlementModalOpen, setSettlementModalOpen] = useState(false);
  const [settlementPrefill, setSettlementPrefill] = useState<{
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
  } | null>(null);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [joinTripOpen, setJoinTripOpen] = useState(false);
  const [tripSettingsOpen, setTripSettingsOpen] = useState(false);
  const [initialJoinCode, setInitialJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Detect ?join=CODE or ?autostart=1 query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    if (joinParam) {
      setInitialJoinCode(joinParam.toUpperCase());
    }
    if (params.get('autostart') === '1' || params.get('demo') === '1') {
      demo.setDemoMode(true);
      setActiveTab('dashboard');
    }
  }, [demo.setDemoMode]);

  // If user arrives via ?join=CODE and completes auth/onboarding, open Join modal automatically
  useEffect(() => {
    if (
      cloud.authReady &&
      cloud.user &&
      cloud.profileLoaded &&
      !cloud.needsOnboarding &&
      initialJoinCode
    ) {
      setJoinTripOpen(true);
    }
  }, [cloud.authReady, cloud.user, cloud.profileLoaded, cloud.needsOnboarding, initialJoinCode]);

  const isDemoActive = demo.isDemoActive;

  const effectiveProfile: UserProfile = useMemo(() => {
    if (isDemoActive) return demo.demoProfile;
    if (cloud.userProfile) return cloud.userProfile;
    return buildFallbackUserProfile(cloud.user, cloud.userProviderIds);
  }, [isDemoActive, demo.demoProfile, cloud.userProfile, cloud.user, cloud.userProviderIds]);

  const displayUser = useMemo(() => {
    if (cloud.user) {
      return {
        uid: cloud.user.uid,
        displayName:
          effectiveProfile.displayName || cloud.user.displayName || cloud.user.email || 'Traveler',
        email: effectiveProfile.email ?? cloud.user.email ?? null,
      };
    }
    return {
      uid: DEMO_USER_UID,
      displayName: demo.demoProfile.displayName,
      email: demo.demoProfile.email,
    };
  }, [cloud.user, effectiveProfile, demo.demoProfile]);

  const tripsList: Trip[] = useMemo(
    () => (isDemoActive ? demo.demoWorkspace.bundles.map((b) => b.trip) : cloud.cloudTrips),
    [isDemoActive, demo.demoWorkspace, cloud.cloudTrips],
  );

  const effectiveSelectedTripId = isDemoActive
    ? demo.activeDemoBundle?.trip.id ?? null
    : cloud.selectedTripId;

  const activeTrip: Trip | null = useMemo(
    () =>
      isDemoActive
        ? demo.activeDemoBundle?.trip ?? null
        : cloud.cloudTrips.find((t) => t.id === cloud.selectedTripId) ?? null,
    [isDemoActive, demo.activeDemoBundle, cloud.cloudTrips, cloud.selectedTripId],
  );

  const activeMembers = isDemoActive ? demo.activeDemoBundle?.members ?? [] : cloud.cloudMembers;
  const activeStops = isDemoActive ? demo.activeDemoBundle?.stops ?? [] : cloud.cloudStops;
  const activeExpenses = isDemoActive ? demo.activeDemoBundle?.expenses ?? [] : cloud.cloudExpenses;
  const activeSettlements = isDemoActive
    ? demo.activeDemoBundle?.settlements ?? []
    : cloud.cloudSettlements;
  const effectiveActivities = isDemoActive ? demo.demoActivities : cloud.userActivities;
  const effectiveTripsLoaded = isDemoActive ? true : cloud.tripsLoaded;

  const currentActorMember = useMemo(
    () => activeMembers.find((m) => m.uid === displayUser.uid),
    [activeMembers, displayUser.uid],
  );

  const memberStatusByTripId = useMemo(
    () =>
      buildMemberStatusMap(
        tripsList,
        displayUser.uid,
        activeTrip?.id ?? null,
        currentActorMember,
        isDemoActive ? demo.demoWorkspace.bundles : undefined,
      ),
    [tripsList, displayUser.uid, activeTrip?.id, currentActorMember, isDemoActive, demo.demoWorkspace],
  );

  const currentUserMemberStatus: MemberStatus = activeTrip
    ? memberStatusByTripId[activeTrip.id] ?? 'active'
    : 'active';

  const membershipPerms = useMemo(() => {
    if (!activeTrip) {
      return {
        isActiveInTrip: false,
        isViewOnlyMember: false,
        canEditTripContent: false,
        isActiveAdmin: false,
        canRejoinOwnTrip: false,
        canDeleteOwnTripFromDashboard: false,
      };
    }
    return getTripMembershipPermissions({
      tripStatus: activeTrip.status,
      memberStatus: currentUserMemberStatus,
      memberRole: currentActorMember?.role ?? null,
      isCreator: activeTrip.createdBy === displayUser.uid,
    });
  }, [activeTrip, currentUserMemberStatus, currentActorMember?.role, displayUser.uid]);

  const isCurrentUserAdmin = membershipPerms.isActiveAdmin;
  const isTripEditable = membershipPerms.canEditTripContent;
  const isViewOnlyMember = membershipPerms.isViewOnlyMember;

  const analytics = useMemo(
    () => buildTripAnalytics(activeMembers, activeExpenses, activeSettlements),
    [activeMembers, activeExpenses, activeSettlements],
  );

  function handleSelectTripId(nextId: string) {
    if (isDemoActive) {
      demo.setDemoWorkspace((prev) => ({ ...prev, selectedTripId: nextId }));
    } else {
      cloud.setSelectedTripId(nextId);
    }
  }

  function handleGoToEmailSignIn() {
    setCreateTripOpen(false);
    setJoinTripOpen(false);
    demo.setDemoMode(false);
  }

  async function handleSignOut() {
    cloud.setCloudError(null);
    if (isDemoActive) {
      demo.setDemoMode(false);
      setActiveTab('dashboard');
      return;
    }
    cloud.setSelectedTripId(null);
    await signOut(auth);
  }

  async function handleSaveMyAccount(input: {
    displayName: string;
    phone: string | null;
    phoneVerified: boolean;
    emergencyContact: string;
    paymentHandle: string;
  }) {
    if (isDemoActive) {
      const updated: UserProfile = {
        ...demo.demoProfile,
        displayName: input.displayName.trim(),
        phone: input.phone,
        phoneVerified: input.phoneVerified,
        emergencyContact: input.emergencyContact.trim() || null,
        paymentHandle: input.paymentHandle.trim() || null,
        updatedAt: new Date().toISOString(),
      };
      demo.setDemoProfile(updated);
      demo.setDemoWorkspace((prev) => applyDemoProfileUpdate(prev, DEMO_USER_UID, updated));
      demo.setDemoActivities((prev) => [
        {
          id: `demo_act_${Date.now().toString(36)}`,
          action: 'profile_updated',
          summary: `Updated personal details in My Account (${updated.displayName}${updated.phone ? `, ${updated.phone}` : ''}).`,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      return;
    }

    if (!cloud.user) return;
    cloud.setCloudError(null);

    if (input.displayName.trim() !== (cloud.user.displayName ?? '')) {
      await updateProfile(cloud.user, { displayName: input.displayName.trim() });
    }

    const tripIds = Array.from(
      new Set([...cloud.cloudTrips.map((t) => t.id), ...(cloud.userProfile?.tripIds ?? [])]),
    );
    await updateMyAccountProfile(
      cloud.user,
      {
        displayName: input.displayName,
        phone: input.phone,
        phoneVerified: input.phoneVerified,
        emergencyContact: input.emergencyContact,
        paymentHandle: input.paymentHandle,
      },
      tripIds,
    );
  }

  async function handleCreateTrip(input: CreateTripInput) {
    if (isDemoActive) {
      const newBundle = buildNewDemoTripBundle(input, DEMO_USER_UID, demo.demoProfile);
      demo.setDemoWorkspace((prev) => ({
        bundles: [newBundle, ...prev.bundles],
        selectedTripId: newBundle.trip.id,
      }));
      setActiveTab('itinerary');
      return;
    }

    if (!cloud.user) return;
    cloud.setCloudError(null);
    const newId = await createCloudTrip(cloud.user, input, cloud.userProfile);
    cloud.setSelectedTripId(newId);
    setActiveTab('itinerary');
  }

  async function handleJoinTrip(code: string) {
    if (isDemoActive) {
      const normalized = code.trim().toUpperCase();
      const found = demo.demoWorkspace.bundles.find((b) => b.trip.joinCode === normalized);
      if (!found) {
        throw new Error(
          `Preview mode only contains local trips (try code ${demo.demoWorkspace.bundles[0]?.trip.joinCode ?? 'RAJ2026'}). Sign in to join cloud trips.`,
        );
      }
      demo.setDemoWorkspace((prev) => ({ ...prev, selectedTripId: found.trip.id }));
      setActiveTab('itinerary');
      return;
    }
    if (!cloud.user) return;
    cloud.setCloudError(null);
    const joinedId = await joinCloudTripByCode(cloud.user, code, cloud.userProfile);
    setInitialJoinCode('');
    cloud.setSelectedTripId(joinedId);
    setActiveTab('itinerary');
  }

  async function handleUpdateTripSettings(patch: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
  }) {
    if (!activeTrip || !isCurrentUserAdmin) return;
    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({ ...b, trip: { ...b.trip, ...patch } }),
        {
          action: 'trip_updated',
          summary: `${demo.demoProfile.displayName} updated trip settings ("${patch.name}", ${patch.startDate} to ${patch.endDate}, ${patch.baseCurrency}).`,
        },
      );
      return;
    }
    if (!cloud.user) return;
    await updateCloudTripSettings(activeTrip.id, cloud.user, patch, cloud.userProfile);
    void cloud.notifyTripChange(activeTrip.id, 'trip');
  }

  async function handleUpdateStops(nextStops: RouteStop[], removedIds: string[] = []) {
    if (!activeTrip || !isTripEditable) return;
    const normalized = normalizeStopSequence(nextStops);
    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({ ...b, stops: normalized }),
        {
          action: 'route_updated',
          summary: `${demo.demoProfile.displayName} updated route (${normalized.length} stops: ${normalized.map((s) => s.name).join(' → ')}).`,
        },
      );
      return;
    }
    if (!cloud.user) return;
    const previousStops = cloud.cloudStops;
    cloud.setCloudStops(normalized);
    try {
      await syncCloudStops(activeTrip.id, cloud.user, normalized, removedIds, cloud.userProfile);
      void cloud.notifyTripChange(activeTrip.id, 'stops');
    } catch (err) {
      cloud.setCloudStops(previousStops);
      throw err;
    }
  }

  async function handleUpdateSingleStop(stopId: string, patch: StopPatch) {
    if (!activeTrip || !isTripEditable) return;
    const existingStop = activeStops.find((s) => s.id === stopId);
    const stopName = existingStop?.name ?? 'Stop';

    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({ ...b, stops: applyOptimisticStopPatch(b.stops, stopId, patch) }),
        {
          action: 'route_updated',
          summary:
            patch.travelModeFromPrev !== undefined && Object.keys(patch).length === 1
              ? `${demo.demoProfile.displayName} changed travel mode to ${patch.travelModeFromPrev} for ${stopName}.`
              : `${demo.demoProfile.displayName} updated stop "${patch.name?.trim() || stopName}".`,
        },
      );
      return;
    }
    if (!cloud.user) return;
    const previousStops = cloud.cloudStops;
    cloud.setCloudStops((prev) => applyOptimisticStopPatch(prev, stopId, patch));
    try {
      await updateCloudStop(activeTrip.id, cloud.user, stopId, stopName, patch, cloud.userProfile);
      void cloud.notifyTripChange(activeTrip.id, 'stops');
    } catch (err) {
      cloud.setCloudStops(previousStops);
      throw err;
    }
  }

  async function handleSubmitExpense(
    expenseInput: Omit<Expense, 'id' | 'createdByUid' | 'createdAt'>,
    editingExpenseId?: string,
  ) {
    if (!activeTrip || !isTripEditable) return;
    const formatted = formatMoneyPrecise(expenseInput.amountMinor, activeTrip.baseCurrency);

    if (isDemoActive) {
      if (editingExpenseId) {
        demo.mutateDemoBundle(
          (b) => ({
            ...b,
            expenses: applyOptimisticExpenseUpdate(b.expenses, editingExpenseId, expenseInput),
          }),
          {
            action: 'expense_updated',
            summary: `${demo.demoProfile.displayName} updated "${expenseInput.title}" (${formatted}, split among ${expenseInput.shares.length}).`,
          },
        );
      } else {
        const created: Expense = {
          ...expenseInput,
          id: `demo_exp_${Date.now().toString(36)}`,
          createdByUid: DEMO_USER_UID,
          createdAt: new Date().toISOString(),
        };
        demo.mutateDemoBundle(
          (b) => ({ ...b, expenses: applyOptimisticExpenseCreate(b.expenses, created) }),
          {
            action: 'expense_added',
            summary: `${demo.demoProfile.displayName} logged "${expenseInput.title}" (${formatted}, split among ${expenseInput.shares.length}).`,
          },
        );
      }
      return;
    }

    if (!cloud.user) return;
    const previousExpenses = cloud.cloudExpenses;
    if (editingExpenseId) {
      cloud.setCloudExpenses((prev) =>
        applyOptimisticExpenseUpdate(prev, editingExpenseId, expenseInput),
      );
      try {
        await updateCloudExpense(
          activeTrip.id,
          cloud.user,
          editingExpenseId,
          expenseInput,
          formatted,
          cloud.userProfile,
        );
        void cloud.notifyTripChange(activeTrip.id, 'expenses');
      } catch (err) {
        cloud.setCloudExpenses(previousExpenses);
        throw err;
      }
    } else {
      const optimisticId = `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      const optimisticExpense: Expense = {
        ...expenseInput,
        id: optimisticId,
        createdByUid: cloud.user.uid,
        createdAt: new Date().toISOString(),
      };
      cloud.setCloudExpenses((prev) => applyOptimisticExpenseCreate(prev, optimisticExpense));
      try {
        await createCloudExpense(
          activeTrip.id,
          cloud.user,
          expenseInput,
          formatted,
          cloud.userProfile,
          optimisticId,
        );
        void cloud.notifyTripChange(activeTrip.id, 'expenses');
      } catch (err) {
        cloud.setCloudExpenses(previousExpenses);
        throw err;
      }
    }
  }

  async function handleDeleteExpense(expenseId: string) {
    if (!activeTrip || !isTripEditable) return;
    const exp = activeExpenses.find((e) => e.id === expenseId);
    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({ ...b, expenses: applyOptimisticExpenseDelete(b.expenses, expenseId) }),
        {
          action: 'expense_deleted',
          summary: `${demo.demoProfile.displayName} deleted expense "${exp?.title ?? 'Expense'}".`,
        },
      );
      return;
    }
    if (!cloud.user) return;
    const previousExpenses = cloud.cloudExpenses;
    cloud.setCloudExpenses((prev) => applyOptimisticExpenseDelete(prev, expenseId));
    try {
      await deleteCloudExpense(
        activeTrip.id,
        cloud.user,
        expenseId,
        exp?.title ?? 'Expense',
        cloud.userProfile,
      );
      void cloud.notifyTripChange(activeTrip.id, 'expenses');
    } catch (err) {
      cloud.setCloudExpenses(previousExpenses);
      throw err;
    }
  }

  async function handleUpdateMemberRole(
    memberId: string,
    patch: Partial<Pick<TripMember, 'role' | 'joinedAt'>>,
  ) {
    if (!activeTrip || !isTripEditable || !isCurrentUserAdmin) return;
    const target = activeMembers.find((m) => m.id === memberId);
    if (!target || target.status !== 'active' || target.uid === activeTrip.createdBy) {
      return;
    }
    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({
          ...b,
          members: b.members.map((m) => (m.id === memberId ? { ...m, ...patch } : m)),
        }),
        {
          action: 'member_updated',
          summary: `${demo.demoProfile.displayName} updated ${target.displayName}.`,
          targetMemberId: memberId,
        },
      );
      return;
    }
    if (!cloud.user) return;
    await updateCloudMemberRole(
      activeTrip.id,
      cloud.user,
      memberId,
      target.displayName,
      patch,
      cloud.userProfile,
    );
  }

  async function handleLeaveTrip(memberId: string) {
    if (!activeTrip || !isTripEditable) return;
    const isTripCreator = activeTrip.createdBy === displayUser.uid;
    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({
          ...b,
          trip: {
            ...b.trip,
            leftUids: Array.from(new Set([...(b.trip.leftUids ?? []), displayUser.uid])),
          },
          members: b.members.map((m) =>
            m.id === memberId
              ? {
                  ...m,
                  status: 'left',
                  leftAt: new Date().toISOString(),
                  role: isTripCreator ? m.role : 'member',
                }
              : m,
          ),
        }),
        {
          action: 'member_updated',
          summary: `${displayUser.displayName} left the trip early (future expenses excluded).`,
          targetMemberId: memberId,
        },
      );
      return;
    }
    if (!cloud.user) return;
    await leaveCloudTrip(activeTrip.id, cloud.user, memberId, isTripCreator, cloud.userProfile);
  }

  async function handleRemoveMember(member: TripMember) {
    if (!activeTrip || !isTripEditable || !isCurrentUserAdmin) return;
    if (
      member.status !== 'active' ||
      member.uid === activeTrip.createdBy ||
      member.uid === displayUser.uid
    ) {
      return;
    }
    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({
          ...b,
          trip: {
            ...b.trip,
            removedUids: Array.from(new Set([...(b.trip.removedUids ?? []), member.uid])),
            leftUids: (b.trip.leftUids ?? []).filter((id) => id !== member.uid),
          },
          members: b.members.map((m) =>
            m.id === member.id
              ? {
                  ...m,
                  status: 'removed',
                  role: 'member',
                  leftAt: m.leftAt ?? new Date().toISOString(),
                }
              : m,
          ),
        }),
        {
          action: 'member_removed',
          summary: `${demo.demoProfile.displayName} removed ${member.displayName} from the trip.`,
          targetMemberId: member.id,
        },
      );
      return;
    }
    if (!cloud.user) return;
    await removeCloudMember(activeTrip.id, cloud.user, member, cloud.userProfile);
  }

  async function handleRejoinTrip(tripId: string) {
    if (isDemoActive) {
      demo.setDemoWorkspace((prev) => ({
        ...prev,
        selectedTripId: tripId,
        bundles: prev.bundles.map((b) => {
          if (b.trip.id !== tripId) return b;
          return {
            ...b,
            trip: {
              ...b.trip,
              leftUids: (b.trip.leftUids ?? []).filter((id) => id !== displayUser.uid),
              removedUids: (b.trip.removedUids ?? []).filter((id) => id !== displayUser.uid),
            },
            members: b.members.map((m) =>
              m.uid === displayUser.uid ? { ...m, status: 'active', leftAt: null } : m,
            ),
          };
        }),
      }));
      return;
    }
    if (!cloud.user) return;
    cloud.setCloudError(null);
    await rejoinCloudTrip(tripId, cloud.user, cloud.userProfile);
    cloud.setSelectedTripId(tripId);
  }

  async function handleDeleteTripFromDashboard(tripId: string) {
    if (isDemoActive) {
      demo.setDemoWorkspace((prev) => {
        const remaining = prev.bundles.filter((b) => b.trip.id !== tripId);
        return {
          bundles: remaining,
          selectedTripId:
            prev.selectedTripId === tripId ? remaining[0]?.trip.id ?? null : prev.selectedTripId,
        };
      });
      return;
    }
    if (!cloud.user) return;
    cloud.setCloudError(null);
    if (cloud.selectedTripId === tripId) {
      const nextTripId = cloud.cloudTrips.find((t) => t.id !== tripId)?.id ?? null;
      cloud.setSelectedTripId(nextTripId);
    }
    await deleteCloudTripFromDashboard(tripId, cloud.user, cloud.userProfile);
  }

  async function handleRecordSettlement(input: {
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
    occurredAt: string;
    notes?: string;
  }) {
    if (!activeTrip || !isTripEditable) return;
    const fromName =
      activeMembers.find((m) => m.id === input.fromMemberId)?.displayName ?? 'Member';
    const toName =
      activeMembers.find((m) => m.id === input.toMemberId)?.displayName ?? 'Member';
    const formatted = formatMoneyPrecise(input.amountMinor, activeTrip.baseCurrency);
    const label = `${fromName} paid ${toName} ${formatted}`;

    if (isDemoActive) {
      const created: SettlementRecord = {
        id: `demo_settle_${Date.now().toString(36)}`,
        fromMemberId: input.fromMemberId,
        toMemberId: input.toMemberId,
        amountMinor: Math.round(input.amountMinor),
        occurredAt: input.occurredAt,
        notes: input.notes ?? null,
        createdByUid: DEMO_USER_UID,
        createdAt: new Date().toISOString(),
      };
      demo.mutateDemoBundle(
        (b) => ({ ...b, settlements: [created, ...b.settlements] }),
        {
          action: 'settlement_recorded',
          summary: `${demo.demoProfile.displayName} recorded en-route settlement: ${label}.`,
        },
      );
      return;
    }
    if (!cloud.user) return;
    await recordCloudSettlement(activeTrip.id, cloud.user, input, label, cloud.userProfile);
    void cloud.notifyTripChange(activeTrip.id, 'settlements');
  }

  async function handleDeleteSettlement(settlementId: string) {
    if (!activeTrip || !isTripEditable) return;
    const rec = activeSettlements.find((s) => s.id === settlementId);
    const fromName =
      activeMembers.find((m) => m.id === rec?.fromMemberId)?.displayName ?? 'Member';
    const toName =
      activeMembers.find((m) => m.id === rec?.toMemberId)?.displayName ?? 'Member';
    const formatted = rec
      ? formatMoneyPrecise(rec.amountMinor, activeTrip.baseCurrency)
      : '';
    const label = `${fromName} -> ${toName} ${formatted}`.trim();

    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({
          ...b,
          settlements: applyOptimisticSettlementDelete(b.settlements, settlementId),
        }),
        {
          action: 'settlement_deleted',
          summary: `${demo.demoProfile.displayName} removed settlement entry (${label}).`,
        },
      );
      return;
    }
    if (!cloud.user) return;
    const previousSettlements = cloud.cloudSettlements;
    cloud.setCloudSettlements((prev) => applyOptimisticSettlementDelete(prev, settlementId));
    try {
      await deleteCloudSettlement(activeTrip.id, cloud.user, settlementId, label, cloud.userProfile);
      void cloud.notifyTripChange(activeTrip.id, 'settlements');
    } catch (err) {
      cloud.setCloudSettlements(previousSettlements);
      throw err;
    }
  }

  async function handleToggleTripStatus(nextStatus: TripStatus) {
    if (!activeTrip || !isCurrentUserAdmin) return;
    if (isDemoActive) {
      demo.mutateDemoBundle(
        (b) => ({
          ...b,
          trip: {
            ...b.trip,
            status: nextStatus,
            closedAt: nextStatus === 'closed' ? new Date().toISOString() : null,
          },
        }),
        {
          action: 'trip_status_changed',
          summary: `${demo.demoProfile.displayName} ${nextStatus === 'closed' ? 'closed and locked the trip for settlement' : 'reopened the trip ledger'}.`,
        },
      );
      return;
    }
    if (!cloud.user) return;
    await updateCloudTripStatus(activeTrip.id, cloud.user, nextStatus, cloud.userProfile);
    void cloud.notifyTripChange(activeTrip.id, 'trip');
  }

  function handleCopyInviteLink() {
    if (!activeTrip) return;
    const url = `${window.location.origin}/?join=${activeTrip.joinCode}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    });
  }

  // 1. Auth Initialization Loading Screen
  if ((!cloud.authReady || (cloud.user && !cloud.profileLoaded)) && !demo.demoMode) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col">
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <div className="font-serif text-2xl font-semibold text-[#18181B]">TripSplit</div>
            <p className="text-xs text-[#57534E]">Verifying your secure session...</p>
          </div>
        </div>
      </div>
    );
  }

  // 2. Mandatory Profile Completion Gate (if a returning user is missing required profile fields)
  if (cloud.user && cloud.profileLoaded && cloud.needsOnboarding) {
    return (
      <AuthScreen
        mode="complete-profile"
        onboardingUser={cloud.user}
        authError={cloud.authError}
        onOnboardingComplete={() => setActiveTab('dashboard')}
        onSignOutOnboarding={handleSignOut}
      />
    );
  }

  // 3. Email Sign-In / Registration Screen
  if (!cloud.user && !demo.demoMode) {
    return (
      <AuthScreen
        mode="auth"
        initialJoinCode={initialJoinCode}
        authError={cloud.authError}
        onOnboardingComplete={() => setActiveTab('dashboard')}
      />
    );
  }

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      displayUserName={displayUser.displayName}
      activeTrip={activeTrip}
      tripsList={tripsList}
      effectiveSelectedTripId={effectiveSelectedTripId}
      onSelectTripId={handleSelectTripId}
      totalMinor={analytics.totalMinor}
      isViewOnlyMember={isViewOnlyMember}
      copiedCode={copiedCode}
      onCopyInviteLink={handleCopyInviteLink}
      cloudError={cloud.cloudError}
      onDismissCloudError={() => cloud.setCloudError(null)}
      modals={
        <>
          {activeTrip && (
            <>
              <ExpenseModal
                isOpen={expenseModalOpen}
                currency={activeTrip.baseCurrency}
                members={activeMembers}
                currentUserMemberId={currentActorMember?.id ?? activeMembers[0]?.id ?? ''}
                isCurrentUserAdmin={isCurrentUserAdmin}
                initialExpense={editingExpense}
                onClose={() => {
                  setExpenseModalOpen(false);
                  setEditingExpense(null);
                }}
                onSubmitExpense={handleSubmitExpense}
              />

              <SettlementModal
                isOpen={settlementModalOpen}
                currency={activeTrip.baseCurrency}
                members={activeMembers}
                pendingTransfers={analytics.settlements}
                prefill={settlementPrefill}
                onClose={() => {
                  setSettlementModalOpen(false);
                  setSettlementPrefill(null);
                }}
                onSubmitSettlement={handleRecordSettlement}
              />

              <TripSettingsModal
                isOpen={tripSettingsOpen}
                trip={activeTrip}
                onClose={() => setTripSettingsOpen(false)}
                onSaveSettings={handleUpdateTripSettings}
              />
            </>
          )}

          <CreateTripModal
            isOpen={createTripOpen}
            isSignedIn={Boolean(cloud.user) || isDemoActive}
            onClose={() => setCreateTripOpen(false)}
            onSignIn={handleGoToEmailSignIn}
            onCreateTrip={handleCreateTrip}
          />

          <JoinTripModal
            isOpen={joinTripOpen}
            initialCode={initialJoinCode}
            isSignedIn={Boolean(cloud.user) || isDemoActive}
            onClose={() => setJoinTripOpen(false)}
            onSignIn={handleGoToEmailSignIn}
            onJoinTrip={handleJoinTrip}
          />
        </>
      }
    >
      {!effectiveTripsLoaded ? (
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-10 text-center text-sm text-[#57534E]">
          Loading your trips from Firestore...
        </div>
      ) : activeTab === 'account' ? (
        <MyAccountView
          profile={effectiveProfile}
          activities={effectiveActivities}
          isDemoMode={isDemoActive}
          onSaveAccount={handleSaveMyAccount}
          onSignOut={handleSignOut}
        />
      ) : activeTab === 'dashboard' || !activeTrip ? (
        <UserDashboardView
          user={displayUser}
          userProfile={effectiveProfile}
          trips={tripsList}
          selectedTripId={effectiveSelectedTripId}
          memberStatusByTripId={memberStatusByTripId}
          isDemoMode={isDemoActive}
          onSelectTrip={(id, openItinerary) => {
            handleSelectTripId(id);
            if (openItinerary) setActiveTab('itinerary');
          }}
          onOpenCreateTrip={() => setCreateTripOpen(true)}
          onOpenJoinTrip={() => setJoinTripOpen(true)}
          onOpenMyAccount={() => setActiveTab('account')}
          onRejoinTrip={handleRejoinTrip}
          onDeleteTripFromDashboard={handleDeleteTripFromDashboard}
        />
      ) : (
        <>
          {isViewOnlyMember && (
            <div
              role="status"
              className="mb-6 p-4 bg-white border border-[#B91C1C]/35 rounded-xl flex flex-wrap items-center justify-between gap-3"
            >
              <p className="text-xs sm:text-sm text-[#18181B]">
                <strong className="text-[#B91C1C]">View-Only Mode:</strong>{' '}
                {currentUserMemberStatus === 'removed'
                  ? 'You were removed from this trip by an admin. Itinerary and Expenses are read-only.'
                  : 'You left this trip. Itinerary and Expenses are read-only.'}{' '}
                Go to your Dashboard to rejoin or permanently delete this trip from your list.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="px-3.5 py-1.5 text-xs font-medium text-[#1D4ED8] border border-[#1D4ED8]/40 rounded-lg hover:bg-[#1D4ED8]/5 whitespace-nowrap"
              >
                Open Dashboard
              </button>
            </div>
          )}

          {activeTab === 'itinerary' && (
            <RoutePlannerView
              stops={activeStops}
              isEditable={Boolean(isTripEditable)}
              onUpdateStops={handleUpdateStops}
              onUpdateSingleStop={handleUpdateSingleStop}
              canOpenTripSettings={isCurrentUserAdmin}
              onOpenTripSettings={() => setTripSettingsOpen(true)}
            />
          )}

          {activeTab === 'expenses' && (
            <ExpensesView
              currency={activeTrip.baseCurrency}
              members={activeMembers}
              expenses={activeExpenses}
              isEditable={Boolean(isTripEditable)}
              currentUid={displayUser.uid}
              isCurrentUserAdmin={isCurrentUserAdmin}
              onOpenAddExpense={() => {
                setEditingExpense(null);
                setExpenseModalOpen(true);
              }}
              onEditExpense={(exp) => {
                setEditingExpense(exp);
                setExpenseModalOpen(true);
              }}
              onDeleteExpense={handleDeleteExpense}
            />
          )}

          {activeTab === 'balances' && (
            <BalancesMembersView
              currency={activeTrip.baseCurrency}
              members={activeMembers}
              balances={analytics.balances}
              currentUid={displayUser.uid}
              isEditable={Boolean(isTripEditable)}
              isCurrentUserAdmin={isCurrentUserAdmin}
              tripCreatorUid={activeTrip.createdBy}
              onUpdateMember={handleUpdateMemberRole}
              onRemoveMember={handleRemoveMember}
            />
          )}

          {activeTab === 'members' && (
            <MembersView
              members={activeMembers}
              expenses={activeExpenses}
              settlementRecords={activeSettlements}
              currentUid={displayUser.uid}
              currentUserEmail={displayUser.email}
              isEditable={Boolean(isTripEditable)}
              isCurrentUserAdmin={isCurrentUserAdmin}
              tripCreatorUid={activeTrip.createdBy}
              onOpenMyAccount={() => setActiveTab('account')}
              onLeaveTrip={handleLeaveTrip}
              onRemoveMember={handleRemoveMember}
              onUpdateMemberRole={(memberId, role) =>
                handleUpdateMemberRole(memberId, { role })
              }
            />
          )}

          {activeTab === 'settlement' && (
            <SettlementView
              tripName={activeTrip.name}
              currency={activeTrip.baseCurrency}
              status={activeTrip.status}
              members={activeMembers}
              settlementRecords={activeSettlements}
              analytics={analytics}
              currentUid={displayUser.uid}
              isEditable={Boolean(isTripEditable)}
              isCurrentUserAdmin={isCurrentUserAdmin}
              onOpenSettlementModal={(prefill) => {
                setSettlementPrefill(prefill ?? null);
                setSettlementModalOpen(true);
              }}
              onDeleteSettlement={handleDeleteSettlement}
              onToggleTripStatus={handleToggleTripStatus}
            />
          )}
        </>
      )}
    </AppShell>
  );
}
