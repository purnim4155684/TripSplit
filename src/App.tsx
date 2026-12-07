import { useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Calculator,
  Check,
  Compass,
  Copy,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Map as MapIcon,
  Plus,
  Receipt,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import {
  addCloudMember,
  createCloudExpense,
  createCloudTrip,
  deleteCloudExpense,
  deleteCloudSettlement,
  ensureUserProfile,
  joinCloudTripByCode,
  leaveCloudTrip,
  recordCloudSettlement,
  removeCloudMember,
  seedStarterTripForUser,
  subscribeTripDetails,
  subscribeUserTrips,
  syncCloudStops,
  updateCloudExpense,
  updateCloudMember,
  updateCloudStop,
  updateCloudTripSettings,
  updateCloudTripStatus,
  updateOwnMemberContact,
} from './lib/firestoreTrips';
import {
  createInitialDemoWorkspace,
  DEMO_USER_UID,
  loadDemoWorkspace,
  saveDemoWorkspace,
  type DemoTripBundle,
  type DemoWorkspaceState,
} from './data/demoTrip';
import type {
  CurrencyCode,
  Expense,
  MemberRole,
  RouteStop,
  SettlementRecord,
  TravelMode,
  Trip,
  TripLog,
  TripLogAction,
  TripMember,
  TripStatus,
} from './types/trip';
import {
  buildTripAnalytics,
  formatMoney,
  formatMoneyPrecise,
  normalizeStopSequence,
} from './utils/finance';
import { UserDashboardView } from './components/UserDashboardView';
import { RoutePlannerView } from './components/RoutePlannerView';
import { ExpensesView } from './components/ExpensesView';
import { BalancesMembersView } from './components/BalancesMembersView';
import { MembersView } from './components/MembersView';
import { SettlementView } from './components/SettlementView';
import { ExpenseModal } from './components/ExpenseModal';
import { SettlementModal } from './components/SettlementModal';
import { CreateTripModal, JoinTripModal, TripSettingsModal } from './components/TripModals';

type ActiveTab = 'dashboard' | 'itinerary' | 'expenses' | 'balances' | 'members' | 'settlement';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [quotaBannerVisible, setQuotaBannerVisible] = useState(false);

  // Interactive Demo Mode (allows evaluators to test full app without Google OAuth)
  const [demoMode, setDemoMode] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' || params.get('demo') === '1';
  });
  const [demoWorkspace, setDemoWorkspace] = useState<DemoWorkspaceState>(() =>
    loadDemoWorkspace(),
  );

  // Auth & Per-User Cloud State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [cloudTrips, setCloudTrips] = useState<Trip[]>([]);
  const [tripsLoaded, setTripsLoaded] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);

  const [cloudMembers, setCloudMembers] = useState<TripMember[]>([]);
  const [cloudStops, setCloudStops] = useState<RouteStop[]>([]);
  const [cloudExpenses, setCloudExpenses] = useState<Expense[]>([]);
  const [cloudSettlements, setCloudSettlements] = useState<SettlementRecord[]>([]);
  const [cloudError, setCloudError] = useState<string | null>(null);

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

  // Persist demo workspace edits across page reloads
  useEffect(() => {
    if (demoMode) {
      saveDemoWorkspace(demoWorkspace);
    }
  }, [demoMode, demoWorkspace]);

  // Tier-1 / Tier-2 Google Maps Platform quota-exceeded event listener
  useEffect(() => {
    const onQuota = () => setQuotaBannerVisible(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Detect ?join=CODE or ?autostart=1 query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    if (joinParam) {
      setInitialJoinCode(joinParam.toUpperCase());
    }
    if (params.get('autostart') === '1' || params.get('demo') === '1') {
      setDemoMode(true);
      setActiveTab('itinerary');
    }
  }, []);

  // Auth listener & per-user Firestore profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setDemoMode(false);
        void ensureUserProfile(nextUser).catch((err) => {
          setCloudError(err instanceof Error ? err.message : 'Unable to sync profile.');
        });
      } else {
        setCloudTrips([]);
        setTripsLoaded(false);
        setSelectedTripId(null);
        setCloudMembers([]);
        setCloudStops([]);
        setCloudExpenses([]);
        setCloudSettlements([]);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe ONLY to signed-in user's own trips
  useEffect(() => {
    if (!authReady || !user) return;
    setTripsLoaded(false);
    const unsub = subscribeUserTrips(
      user.uid,
      (trips) => {
        setCloudTrips(trips);
        setTripsLoaded(true);
        setSelectedTripId((prev) => {
          if (prev && trips.some((t) => t.id === prev)) return prev;
          return trips[0]?.id ?? null;
        });
      },
      (err) => {
        setCloudError(err.message);
        setTripsLoaded(true);
      },
    );
    return () => unsub();
  }, [authReady, user]);

  // If user arrives via ?join=CODE and signs in, open the Join modal automatically
  useEffect(() => {
    if (authReady && user && initialJoinCode) {
      setJoinTripOpen(true);
    }
  }, [authReady, user, initialJoinCode]);

  // Subscribe to selected trip's members, stops, expenses, and settlements in Firestore
  useEffect(() => {
    if (!authReady || !user || !selectedTripId) {
      setCloudMembers([]);
      setCloudStops([]);
      setCloudExpenses([]);
      setCloudSettlements([]);
      return;
    }
    const unsub = subscribeTripDetails(selectedTripId, {
      onMembers: setCloudMembers,
      onStops: setCloudStops,
      onExpenses: setCloudExpenses,
      onSettlements: setCloudSettlements,
      onError: (err) => setCloudError(err.message),
    });
    return () => unsub();
  }, [authReady, user, selectedTripId]);

  const isDemoActive = !user && demoMode;

  const activeDemoBundle: DemoTripBundle | null = useMemo(() => {
    if (!isDemoActive) return null;
    return (
      demoWorkspace.bundles.find((b) => b.trip.id === demoWorkspace.selectedTripId) ??
      demoWorkspace.bundles[0] ??
      null
    );
  }, [isDemoActive, demoWorkspace]);

  const displayUser = useMemo(() => {
    if (user) {
      return {
        uid: user.uid,
        displayName: user.displayName ?? user.email ?? 'Traveler',
        email: user.email ?? null,
      };
    }
    return {
      uid: DEMO_USER_UID,
      displayName: 'Aman Verma (Demo Admin)',
      email: 'aman@tripsplit.demo',
    };
  }, [user]);

  const tripsList: Trip[] = useMemo(
    () => (isDemoActive ? demoWorkspace.bundles.map((b) => b.trip) : cloudTrips),
    [isDemoActive, demoWorkspace, cloudTrips],
  );

  const effectiveSelectedTripId = isDemoActive
    ? activeDemoBundle?.trip.id ?? null
    : selectedTripId;

  const activeTrip: Trip | null = useMemo(
    () =>
      isDemoActive
        ? activeDemoBundle?.trip ?? null
        : cloudTrips.find((t) => t.id === selectedTripId) ?? null,
    [isDemoActive, activeDemoBundle, cloudTrips, selectedTripId],
  );

  const activeMembers = isDemoActive ? activeDemoBundle?.members ?? [] : cloudMembers;
  const activeStops = isDemoActive ? activeDemoBundle?.stops ?? [] : cloudStops;
  const activeExpenses = isDemoActive ? activeDemoBundle?.expenses ?? [] : cloudExpenses;
  const activeSettlements = isDemoActive ? activeDemoBundle?.settlements ?? [] : cloudSettlements;
  const effectiveTripsLoaded = isDemoActive ? true : tripsLoaded;

  const currentActorMember = useMemo(
    () => activeMembers.find((m) => m.uid === displayUser.uid) ?? activeMembers[0],
    [activeMembers, displayUser.uid],
  );

  const isCurrentUserAdmin = useMemo(() => {
    if (!activeTrip) return false;
    return (
      activeTrip.createdBy === displayUser.uid ||
      currentActorMember?.role === 'admin'
    );
  }, [displayUser.uid, activeTrip, currentActorMember]);

  const isTripEditable = activeTrip?.status === 'active';

  const analytics = useMemo(
    () => buildTripAnalytics(activeMembers, activeExpenses, activeSettlements),
    [activeMembers, activeExpenses, activeSettlements],
  );

  function mutateDemoBundle(
    updater: (bundle: DemoTripBundle) => DemoTripBundle,
    logAction?: { action: TripLogAction; summary: string; targetMemberId?: string | null },
  ) {
    setDemoWorkspace((prev) => {
      const targetId = prev.selectedTripId || prev.bundles[0]?.trip.id;
      return {
        ...prev,
        bundles: prev.bundles.map((b) => {
          if (b.trip.id !== targetId) return b;
          const next = updater(b);
          if (!logAction) return next;
          const logEntry: TripLog = {
            id: `demo_log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            action: logAction.action,
            actorUid: displayUser.uid,
            actorName: 'Aman Verma',
            summary: logAction.summary,
            targetMemberId: logAction.targetMemberId ?? null,
            createdAt: new Date().toISOString(),
          };
          return { ...next, logs: [logEntry, ...next.logs] };
        }),
      };
    });
  }

  function handleEnterDemoMode() {
    setAuthError(null);
    setCloudError(null);
    setDemoMode(true);
    setActiveTab('itinerary');
  }

  function handleResetDemo() {
    const fresh = createInitialDemoWorkspace();
    setDemoWorkspace(fresh);
    saveDemoWorkspace(fresh);
  }

  async function handleSignIn() {
    setAuthError(null);
    setCloudError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setDemoMode(false);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/popup-blocked') {
        setAuthError(
          'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.',
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Sign-in was cancelled before completing. Click Sign in with Google to try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `This domain (${window.location.hostname}) is not authorized in Firebase Auth settings.`,
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Network error while contacting Google Sign-In. Please check your connection and retry.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    setCloudError(null);
    if (isDemoActive) {
      setDemoMode(false);
      setActiveTab('dashboard');
      return;
    }
    await signOut(auth);
  }

  async function handleCreateTrip(input: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
    initialTravelMode: TravelMode;
  }) {
    if (isDemoActive) {
      const tripId = `demo_trip_${Date.now().toString(36)}`;
      const joinCode = `DM${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const newBundle: DemoTripBundle = {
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
          createdBy: DEMO_USER_UID,
          createdAt: new Date().toISOString(),
          closedAt: null,
        },
        members: [
          {
            id: DEMO_USER_UID,
            uid: DEMO_USER_UID,
            displayName: 'Aman Verma',
            email: 'aman@tripsplit.demo',
            role: 'admin',
            status: 'active',
            joinedAt: new Date().toISOString(),
            leftAt: null,
          },
        ],
        stops: [
          {
            id: `stop_${Date.now().toString(36)}_0`,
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
            id: `stop_${Date.now().toString(36)}_1`,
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
            id: `demo_log_${Date.now().toString(36)}`,
            action: 'trip_created',
            actorUid: DEMO_USER_UID,
            actorName: 'Aman Verma',
            summary: `Aman Verma created "${input.name.trim()}" (${input.origin.trim()} → ${input.destination.trim()}).`,
            createdAt: new Date().toISOString(),
          },
        ],
      };
      setDemoWorkspace((prev) => ({
        bundles: [newBundle, ...prev.bundles],
        selectedTripId: tripId,
      }));
      setActiveTab('itinerary');
      return;
    }

    if (!user) return;
    setCloudError(null);
    const newId = await createCloudTrip(user, input);
    setSelectedTripId(newId);
    setActiveTab('itinerary');
  }

  async function handleSeedStarterTrip() {
    if (isDemoActive) {
      handleResetDemo();
      setActiveTab('itinerary');
      return;
    }
    if (!user) return;
    setCloudError(null);
    const newId = await seedStarterTripForUser(user);
    setSelectedTripId(newId);
    setActiveTab('itinerary');
  }

  async function handleJoinTrip(code: string) {
    if (isDemoActive) {
      const normalized = code.trim().toUpperCase();
      const found = demoWorkspace.bundles.find((b) => b.trip.joinCode === normalized);
      if (!found) {
        throw new Error(`Demo mode only contains local trips (try code ${demoWorkspace.bundles[0]?.trip.joinCode ?? 'RAJ2026'}). Sign in with Google to join cloud trips.`);
      }
      setDemoWorkspace((prev) => ({ ...prev, selectedTripId: found.trip.id }));
      setActiveTab('itinerary');
      return;
    }
    if (!user) return;
    setCloudError(null);
    const joinedId = await joinCloudTripByCode(user, code);
    setInitialJoinCode('');
    setSelectedTripId(joinedId);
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
      mutateDemoBundle(
        (b) => ({
          ...b,
          trip: {
            ...b.trip,
            ...patch,
          },
        }),
        {
          action: 'trip_updated',
          summary: `Aman Verma updated trip settings ("${patch.name}", ${patch.startDate} to ${patch.endDate}, ${patch.baseCurrency}).`,
        },
      );
      return;
    }
    if (!user) return;
    await updateCloudTripSettings(activeTrip.id, user, patch);
  }

  async function handleUpdateStops(nextStops: RouteStop[], removedIds: string[] = []) {
    if (!activeTrip || !isTripEditable) return;
    if (isDemoActive) {
      const normalized = normalizeStopSequence(nextStops);
      mutateDemoBundle(
        (b) => ({ ...b, stops: normalized }),
        {
          action: 'route_updated',
          summary: `Aman Verma updated route (${normalized.length} stops: ${normalized.map((s) => s.name).join(' → ')}).`,
        },
      );
      return;
    }
    if (!user) return;
    await syncCloudStops(activeTrip.id, user, nextStops, removedIds);
  }

  async function handleUpdateSingleStop(
    stopId: string,
    patch: Partial<
      Pick<
        RouteStop,
        'name' | 'arrivalAt' | 'departureAt' | 'durationLabel' | 'travelModeFromPrev' | 'notes'
      >
    >,
  ) {
    if (!activeTrip || !isTripEditable) return;
    const existingStop = activeStops.find((s) => s.id === stopId);
    const stopName = existingStop?.name ?? 'Stop';

    if (isDemoActive) {
      mutateDemoBundle(
        (b) => ({
          ...b,
          stops: b.stops.map((s) => (s.id === stopId ? { ...s, ...patch } : s)),
        }),
        {
          action: 'route_updated',
          summary:
            patch.travelModeFromPrev !== undefined && Object.keys(patch).length === 1
              ? `Aman Verma changed travel mode to ${patch.travelModeFromPrev} for ${stopName}.`
              : `Aman Verma updated stop "${patch.name?.trim() || stopName}".`,
        },
      );
      return;
    }
    if (!user) return;
    await updateCloudStop(activeTrip.id, user, stopId, stopName, patch);
  }

  async function handleSubmitExpense(
    expenseInput: Omit<Expense, 'id' | 'createdByUid' | 'createdAt'>,
    editingExpenseId?: string,
  ) {
    if (!activeTrip || !isTripEditable) return;
    const formatted = formatMoneyPrecise(expenseInput.amountMinor, activeTrip.baseCurrency);

    if (isDemoActive) {
      if (editingExpenseId) {
        mutateDemoBundle(
          (b) => ({
            ...b,
            expenses: b.expenses.map((e) =>
              e.id === editingExpenseId ? { ...e, ...expenseInput } : e,
            ),
          }),
          {
            action: 'expense_updated',
            summary: `Aman Verma updated "${expenseInput.title}" (${formatted}, split among ${expenseInput.shares.length}).`,
          },
        );
      } else {
        const created: Expense = {
          ...expenseInput,
          id: `demo_exp_${Date.now().toString(36)}`,
          createdByUid: DEMO_USER_UID,
          createdAt: new Date().toISOString(),
        };
        mutateDemoBundle(
          (b) => ({ ...b, expenses: [created, ...b.expenses] }),
          {
            action: 'expense_added',
            summary: `Aman Verma logged "${expenseInput.title}" (${formatted}, split among ${expenseInput.shares.length}).`,
          },
        );
      }
      return;
    }

    if (!user) return;
    if (editingExpenseId) {
      await updateCloudExpense(activeTrip.id, user, editingExpenseId, expenseInput, formatted);
    } else {
      await createCloudExpense(activeTrip.id, user, expenseInput, formatted);
    }
  }

  async function handleDeleteExpense(expenseId: string) {
    if (!activeTrip || !isTripEditable) return;
    const exp = activeExpenses.find((e) => e.id === expenseId);
    if (isDemoActive) {
      mutateDemoBundle(
        (b) => ({ ...b, expenses: b.expenses.filter((e) => e.id !== expenseId) }),
        {
          action: 'expense_deleted',
          summary: `Aman Verma deleted expense "${exp?.title ?? 'Expense'}".`,
        },
      );
      return;
    }
    if (!user) return;
    await deleteCloudExpense(activeTrip.id, user, expenseId, exp?.title ?? 'Expense');
  }

  async function handleAddMember(input: {
    displayName: string;
    role: MemberRole;
    joinedAt: string;
    phone?: string;
    emergencyContact?: string;
    paymentHandle?: string;
  }) {
    if (!activeTrip || !isTripEditable || !isCurrentUserAdmin) return;
    if (isDemoActive) {
      const id = `demo_mem_${Date.now().toString(36)}`;
      const created: TripMember = {
        id,
        uid: id,
        displayName: input.displayName.trim(),
        email: null,
        phone: input.phone ?? null,
        emergencyContact: input.emergencyContact ?? null,
        paymentHandle: input.paymentHandle ?? null,
        role: input.role,
        status: 'active',
        joinedAt: input.joinedAt,
        leftAt: null,
      };
      mutateDemoBundle(
        (b) => ({ ...b, members: [...b.members, created] }),
        {
          action: 'member_added',
          summary: `Aman Verma added ${created.displayName} (${created.role}) effective ${created.joinedAt.slice(0, 10)}.`,
          targetMemberId: id,
        },
      );
      return;
    }
    if (!user) return;
    await addCloudMember(
      activeTrip.id,
      user,
      input.displayName,
      input.role,
      input.joinedAt,
      {
        phone: input.phone,
        emergencyContact: input.emergencyContact,
        paymentHandle: input.paymentHandle,
      },
    );
  }

  async function handleUpdateMember(
    memberId: string,
    patch: Partial<Pick<TripMember, 'role' | 'status' | 'leftAt' | 'joinedAt'>>,
  ) {
    if (!activeTrip || !isTripEditable || !isCurrentUserAdmin) return;
    const target = activeMembers.find((m) => m.id === memberId);
    if (isDemoActive) {
      mutateDemoBundle(
        (b) => ({
          ...b,
          members: b.members.map((m) => (m.id === memberId ? { ...m, ...patch } : m)),
        }),
        {
          action: 'member_updated',
          summary: `Aman Verma updated ${target?.displayName ?? 'Member'}${patch.status === 'left' ? ` (marked left from ${patch.leftAt?.slice(0, 10) ?? ''})` : ''}.`,
          targetMemberId: memberId,
        },
      );
      return;
    }
    if (!user) return;
    await updateCloudMember(
      activeTrip.id,
      user,
      memberId,
      target?.displayName ?? 'Member',
      patch,
    );
  }

  async function handleUpdateOwnContact(
    memberId: string,
    input: {
      displayName: string;
      phone: string;
      emergencyContact: string;
      paymentHandle: string;
    },
  ) {
    if (!activeTrip || !isTripEditable) return;
    if (isDemoActive) {
      mutateDemoBundle(
        (b) => ({
          ...b,
          members: b.members.map((m) =>
            m.id === memberId
              ? {
                  ...m,
                  displayName: input.displayName.trim() || m.displayName,
                  phone: input.phone.trim() || null,
                  emergencyContact: input.emergencyContact.trim() || null,
                  paymentHandle: input.paymentHandle.trim() || null,
                }
              : m,
          ),
        }),
        {
          action: 'member_updated',
          summary: `${input.displayName.trim()} updated their trip contact details.`,
          targetMemberId: memberId,
        },
      );
      return;
    }
    if (!user) return;
    await updateOwnMemberContact(activeTrip.id, user, memberId, input);
  }

  async function handleLeaveTrip(memberId: string) {
    if (!activeTrip || !isTripEditable) return;
    if (isDemoActive) {
      mutateDemoBundle(
        (b) => ({
          ...b,
          members: b.members.map((m) =>
            m.id === memberId ? { ...m, status: 'left', leftAt: new Date().toISOString() } : m,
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
    if (!user) return;
    await leaveCloudTrip(activeTrip.id, user, memberId);
  }

  async function handleRemoveMember(
    member: TripMember,
    hasFinancialHistory: boolean,
  ) {
    if (!activeTrip || !isTripEditable || !isCurrentUserAdmin) return;
    if (isDemoActive) {
      mutateDemoBundle(
        (b) => ({
          ...b,
          members: hasFinancialHistory
            ? b.members.map((m) =>
                m.id === member.id
                  ? { ...m, status: 'removed', leftAt: m.leftAt ?? new Date().toISOString() }
                  : m,
              )
            : b.members.filter((m) => m.id !== member.id),
        }),
        {
          action: 'member_removed',
          summary: `Aman Verma removed ${member.displayName} from the trip.`,
          targetMemberId: member.id,
        },
      );
      return;
    }
    if (!user) return;
    await removeCloudMember(activeTrip.id, user, member, hasFinancialHistory);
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
      mutateDemoBundle(
        (b) => ({ ...b, settlements: [created, ...b.settlements] }),
        {
          action: 'settlement_recorded',
          summary: `Aman Verma recorded en-route settlement: ${label}.`,
        },
      );
      return;
    }
    if (!user) return;
    await recordCloudSettlement(activeTrip.id, user, input, label);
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
      mutateDemoBundle(
        (b) => ({ ...b, settlements: b.settlements.filter((s) => s.id !== settlementId) }),
        {
          action: 'settlement_deleted',
          summary: `Aman Verma removed settlement entry (${label}).`,
        },
      );
      return;
    }
    if (!user) return;
    await deleteCloudSettlement(activeTrip.id, user, settlementId, label);
  }

  async function handleToggleTripStatus(nextStatus: TripStatus) {
    if (!activeTrip || !isCurrentUserAdmin) return;
    if (isDemoActive) {
      mutateDemoBundle(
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
          summary: `Aman Verma ${nextStatus === 'closed' ? 'closed and locked the trip for settlement' : 'reopened the trip ledger'}.`,
        },
      );
      return;
    }
    if (!user) return;
    await updateCloudTripStatus(activeTrip.id, user, nextStatus);
  }

  function handleCopyInviteLink() {
    if (!activeTrip) return;
    const url = `${window.location.origin}/?join=${activeTrip.joinCode}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    });
  }

  const quotaBanner = quotaBannerVisible && (
    <div
      role="alert"
      className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm sticky top-0 z-50 shadow-sm flex flex-wrap items-center justify-between gap-2"
    >
      <span className="flex-1 text-center">
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
      <button
        type="button"
        onClick={() => setQuotaBannerVisible(false)}
        className="text-xs font-medium underline shrink-0"
      >
        Dismiss
      </button>
    </div>
  );

  // 1. Auth Initialization Loading Screen (skipped if Demo Mode is already active via ?autostart=1)
  if (!authReady && !demoMode) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col">
        {quotaBanner}
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <div className="font-serif text-2xl font-semibold text-[#18181B]">TripSplit</div>
            <p className="text-xs text-[#57534E]">Verifying your session...</p>
          </div>
        </div>
      </div>
    );
  }

  // 2. Welcome & Sign-In Screen (with instant Pre-Filled Interactive Demo access for evaluators)
  if (!user && !demoMode) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col">
        {quotaBanner}

        <header className="border-b border-[#E5E2DC] bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5 shrink-0">
              <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#18181B]">
                TripSplit
              </span>
              <span className="hidden sm:inline text-xs text-[#57534E]">Collaborative Travel Ledger</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleEnterDemoMode}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] transition-colors whitespace-nowrap min-h-[40px]"
              >
                <Compass className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                <span>Try Demo Trip</span>
              </button>
              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors whitespace-nowrap min-h-[40px] disabled:opacity-60"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="max-w-xl w-full bg-white border border-[#E5E2DC] rounded-xl p-8 sm:p-10 space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8]">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Real-Time Multi-User &amp; Pre-Filled Demo Mode</span>
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#18181B] leading-tight">
                Plan multi-stop trips and settle group expenses fairly.
              </h1>
              <p className="text-sm text-[#57534E] leading-relaxed">
                Sign in with Google for real-time collaborative Firestore sync across your group, or launch the pre-filled Rajasthan demo trip immediately to explore multi-stop routes, late-joiner splits, and minimized settlements.
              </p>
            </div>

            {initialJoinCode && (
              <div className="p-3.5 bg-[#FAF9F6] border border-[#1D4ED8]/30 rounded-lg text-xs text-[#18181B]">
                Invite code <span className="font-mono font-semibold text-[#1D4ED8]">{initialJoinCode}</span> detected. Sign in below to join the trip ledger.
              </div>
            )}

            {authError && (
              <div role="alert" className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]">
                {authError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#E5E2DC] text-xs text-[#57534E]">
              <div>
                <div className="font-semibold text-[#18181B] mb-0.5">Dynamic Routes</div>
                <div>Mid-route stops, 6 travel modes &amp; Google Maps view</div>
              </div>
              <div>
                <div className="font-semibold text-[#18181B] mb-0.5">Date-Aware Splits</div>
                <div>Late joiners &amp; early leavers handled automatically</div>
              </div>
              <div>
                <div className="font-semibold text-[#18181B] mb-0.5">Smart Settlement</div>
                <div>Category &amp; daily charts plus minimal debt transfers</div>
              </div>
            </div>

            <div className="pt-2 space-y-2.5">
              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors disabled:opacity-60 min-h-[44px]"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                <span>{signingIn ? 'Opening Google Sign-In...' : 'Sign in with Google (Cloud Sync)'}</span>
              </button>
              <button
                type="button"
                onClick={handleEnterDemoMode}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-[#18181B] bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg hover:border-[#18181B] transition-colors min-h-[44px]"
              >
                <Compass className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                <span>Explore Pre-Filled Rajasthan Demo (No Sign-In)</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof MapIcon;
    requiresTrip?: boolean;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'itinerary', label: 'Itinerary', icon: MapIcon, requiresTrip: true },
    { id: 'expenses', label: 'Expenses', icon: Receipt, requiresTrip: true },
    { id: 'balances', label: 'Balances', icon: Wallet, requiresTrip: true },
    { id: 'members', label: 'Members', icon: Users, requiresTrip: true },
    { id: 'settlement', label: 'Settlement', icon: Calculator, requiresTrip: true },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col pb-20 md:pb-10">
      {quotaBanner}

      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 bg-[#FAF9F6]/95 backdrop-blur-xs border-b border-[#E5E2DC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Left: Brand Wordmark */}
          <div className="flex items-baseline gap-2.5 shrink-0">
            <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#18181B]">
              TripSplit
            </span>
            <span className="hidden lg:inline text-xs text-[#57534E]">
              Travel Ledger
            </span>
          </div>

          {/* Center: 6 Single-Line Navigation Views (Desktop) */}
          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-1 p-1 bg-white border border-[#E5E2DC] rounded-lg"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const disabled = Boolean(item.requiresTrip && !activeTrip);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                    isActive
                      ? 'bg-[#18181B] text-white'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: 1 Primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              disabled={!activeTrip || !isTripEditable}
              onClick={() => {
                setEditingExpense(null);
                setExpenseModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed min-h-[40px]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {!activeTrip
                  ? 'Select Trip'
                  : isTripEditable
                    ? 'Add Expense'
                    : 'Trip Closed'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Contextual Per-User Trip Workspace Strip */}
      <div className="bg-white border-b border-[#E5E2DC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#57534E]">
              <span className="font-medium text-[#18181B] whitespace-nowrap">
                {displayUser.displayName}
              </span>
              {activeTrip && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    {activeTrip.startDate} to {activeTrip.endDate}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">
                    Status:{' '}
                    <strong className={activeTrip.status === 'active' ? 'text-[#15803D]' : 'text-[#57534E]'}>
                      {activeTrip.status === 'active' ? 'Active' : 'Closed'}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#18181B] whitespace-nowrap">
                    Total {formatMoney(analytics.totalMinor, activeTrip.baseCurrency)}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#18181B] tracking-tight">
                {activeTrip ? activeTrip.name : 'Your TripSplit Dashboard'}
              </h1>

              {tripsList.length > 0 && (
                <select
                  value={effectiveSelectedTripId ?? ''}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (isDemoActive) {
                      setDemoWorkspace((prev) => ({ ...prev, selectedTripId: nextId }));
                    } else {
                      setSelectedTripId(nextId);
                    }
                  }}
                  aria-label="Switch active trip"
                  className="px-2.5 py-1 text-xs font-medium bg-[#FAF9F6] border border-[#E5E2DC] rounded-md focus:outline-none focus:border-[#1D4ED8]"
                >
                  {tripsList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.status})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {activeTrip && (
              <button
                type="button"
                onClick={handleCopyInviteLink}
                title="Copy shareable trip invite link"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono font-medium text-[#18181B] bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg hover:border-[#18181B] whitespace-nowrap min-h-[34px]"
              >
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedCode ? 'Link Copied' : `Code: ${activeTrip.joinCode}`}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCreateTripOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] whitespace-nowrap min-h-[34px]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Trip</span>
            </button>

            <button
              type="button"
              onClick={() => setJoinTripOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] whitespace-nowrap min-h-[34px]"
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Join Code</span>
            </button>

            {isDemoActive ? (
              <>
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] border border-[#1D4ED8]/40 rounded-lg hover:bg-[#1D4ED8]/5 whitespace-nowrap min-h-[34px]"
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{signingIn ? 'Signing in...' : 'Sign in for Cloud Sync'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] whitespace-nowrap min-h-[34px]"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Exit Demo</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] whitespace-nowrap min-h-[34px]"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline Cloud Error Alert */}
      {cloudError && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 w-full">
          <div
            role="alert"
            className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C] flex items-center justify-between gap-2"
          >
            <span>{cloudError}</span>
            <button
              type="button"
              onClick={() => setCloudError(null)}
              className="underline font-medium"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {!effectiveTripsLoaded ? (
          <div className="bg-white border border-[#E5E2DC] rounded-xl p-10 text-center text-sm text-[#57534E]">
            Loading your trips from Firestore...
          </div>
        ) : activeTab === 'dashboard' || !activeTrip ? (
          <UserDashboardView
            user={displayUser}
            trips={tripsList}
            selectedTripId={effectiveSelectedTripId}
            isDemoMode={isDemoActive}
            onSelectTrip={(id, openItinerary) => {
              if (isDemoActive) {
                setDemoWorkspace((prev) => ({ ...prev, selectedTripId: id }));
              } else {
                setSelectedTripId(id);
              }
              if (openItinerary) setActiveTab('itinerary');
            }}
            onOpenCreateTrip={() => setCreateTripOpen(true)}
            onOpenJoinTrip={() => setJoinTripOpen(true)}
            onSeedStarterTrip={handleSeedStarterTrip}
            onResetDemo={handleResetDemo}
          />
        ) : (
          <>
            {activeTab === 'itinerary' && (
              <RoutePlannerView
                tripName={activeTrip.name}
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
                isEditable={Boolean(isTripEditable)}
                isCurrentUserAdmin={isCurrentUserAdmin}
                tripCreatorUid={activeTrip.createdBy}
                onAddMember={handleAddMember}
                onUpdateMember={handleUpdateMember}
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
                onAddMember={handleAddMember}
                onUpdateOwnContact={handleUpdateOwnContact}
                onLeaveTrip={handleLeaveTrip}
                onRemoveMember={handleRemoveMember}
                onUpdateMemberRole={(memberId, role) =>
                  handleUpdateMember(memberId, { role })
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
      </main>

      {/* Mobile Sticky Bottom Tab Navigation (< 15% viewport height) */}
      <nav
        aria-label="Mobile sections"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E5E2DC] grid grid-cols-6 h-14"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const disabled = Boolean(item.requiresTrip && !activeTrip);
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] leading-tight tracking-tight font-medium disabled:opacity-35 ${
                isActive ? 'text-[#1D4ED8]' : 'text-[#57534E]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {activeTrip && (
        <>
          <ExpenseModal
            isOpen={expenseModalOpen}
            currency={activeTrip.baseCurrency}
            members={activeMembers}
            currentUserMemberId={currentActorMember?.id ?? activeMembers[0]?.id ?? ''}
            isCurrentUserAdmin={isCurrentUserAdmin}
            defaultDateIso={new Date().toISOString()}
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
        isSignedIn={Boolean(user) || isDemoActive}
        onClose={() => setCreateTripOpen(false)}
        onSignIn={handleSignIn}
        onCreateTrip={handleCreateTrip}
      />

      <JoinTripModal
        isOpen={joinTripOpen}
        initialCode={initialJoinCode}
        isSignedIn={Boolean(user) || isDemoActive}
        onClose={() => setJoinTripOpen(false)}
        onSignIn={handleSignIn}
        onJoinTrip={handleJoinTrip}
      />
    </div>
  );
}
