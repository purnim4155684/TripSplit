import { useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  Calculator,
  Check,
  Copy,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Map as MapIcon,
  Receipt,
  ShieldCheck,
  UserCircle,
  Users,
  Wallet,
} from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import {
  clearOtpSession,
  fetchOtpSession,
  updateServerVerifiedPhone,
  type VerifiedOtpAccountSummary,
} from './lib/authApi';
import {
  createCloudExpense,
  createCloudTrip,
  deleteCloudExpense,
  deleteCloudSettlement,
  deleteCloudTripFromDashboard,
  ensureUserProfile,
  joinCloudTripByCode,
  leaveCloudTrip,
  recordCloudSettlement,
  rejoinCloudTrip,
  removeCloudMember,
  subscribeTripDetails,
  subscribeUserActivities,
  subscribeUserProfile,
  subscribeUserTrips,
  syncCloudStops,
  updateCloudExpense,
  updateCloudMemberRole,
  updateCloudStop,
  updateCloudTripSettings,
  updateCloudTripStatus,
  updateMyAccountProfile,
} from './lib/firestoreTrips';
import {
  DEMO_USER_UID,
  loadDemoWorkspace,
  saveDemoWorkspace,
  type DemoTripBundle,
  type DemoWorkspaceState,
} from './data/demoTrip';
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
  TripStatus,
  UserActivity,
  UserProfile,
} from './types/trip';
import {
  buildTripAnalytics,
  formatMoney,
  formatMoneyPrecise,
  getTripMembershipPermissions,
  getUserMembershipStatusForTrip,
  normalizeStopSequence,
} from './utils/finance';
import { requiresAccountOnboarding } from './utils/account';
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

type ActiveTab =
  | 'dashboard'
  | 'itinerary'
  | 'expenses'
  | 'balances'
  | 'members'
  | 'settlement'
  | 'account';

const DEMO_PROFILE_STORAGE_KEY = 'tripsplit_demo_profile_v1';

function loadInitialDemoProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(DEMO_PROFILE_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as UserProfile;
    }
  } catch {
    // ignore storage errors
  }
  return {
    uid: DEMO_USER_UID,
    displayName: 'Aman Verma',
    email: 'aman@tripsplit.demo',
    phone: null,
    phoneVerified: false,
    emergencyContact: null,
    paymentHandle: null,
    hasPassword: true,
    authProviders: ['password', 'phone-otp'],
    onboardingCompleted: true,
    tripIds: ['demo_rajasthan_2026'],
    deletedTripIds: [],
    updatedAt: new Date().toISOString(),
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  // Interactive Demo Mode (only activated via ?demo=1 or ?autostart=1 URL param)
  const [demoMode, setDemoMode] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' || params.get('demo') === '1';
  });
  const [demoWorkspace, setDemoWorkspace] = useState<DemoWorkspaceState>(() =>
    loadDemoWorkspace(),
  );
  const [demoProfile, setDemoProfile] = useState<UserProfile>(() => loadInitialDemoProfile());
  const [demoActivities, setDemoActivities] = useState<UserActivity[]>([
    {
      id: 'demo_act_1',
      action: 'account_registered',
      summary: 'Signed in to local preview workspace.',
      createdAt: new Date().toISOString(),
    },
  ]);

  // Auth & Per-User Cloud State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [userActivities, setUserActivities] = useState<UserActivity[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Mobile + OTP verified server session (HttpOnly cookie)
  const [otpVerifiedAccount, setOtpVerifiedAccount] = useState<VerifiedOtpAccountSummary | null>(
    null,
  );
  const [otpUnlockPassword, setOtpUnlockPassword] = useState('');
  const [otpUnlockError, setOtpUnlockError] = useState<string | null>(null);
  const [otpUnlocking, setOtpUnlocking] = useState(false);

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

  useEffect(() => {
    if (demoMode) {
      try {
        localStorage.setItem(DEMO_PROFILE_STORAGE_KEY, JSON.stringify(demoProfile));
      } catch {
        // ignore storage errors
      }
    }
  }, [demoMode, demoProfile]);

  // Detect ?join=CODE or ?autostart=1 query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    if (joinParam) {
      setInitialJoinCode(joinParam.toUpperCase());
    }
    if (params.get('autostart') === '1' || params.get('demo') === '1') {
      setDemoMode(true);
      setActiveTab('dashboard');
    }
  }, []);

  // Check if an HttpOnly Mobile OTP session cookie is active
  useEffect(() => {
    void fetchOtpSession()
      .then((res) => {
        if (res.authenticated && res.account) {
          setOtpVerifiedAccount(res.account);
        }
      })
      .catch(() => {});
  }, []);

  // Auth listener & per-user Firestore profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setDemoMode(false);
        setOtpVerifiedAccount(null);
        setProfileLoaded(false);
        void ensureUserProfile(nextUser)
          .then((prof) => {
            setUserProfile(prof);
            setProfileLoaded(true);
          })
          .catch((err) => {
            setCloudError(err instanceof Error ? err.message : 'Unable to sync profile.');
            setProfileLoaded(true);
          });
      } else {
        setUserProfile(null);
        setProfileLoaded(false);
        setUserActivities([]);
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

  // Live subscription to owner's private UserProfile & UserActivities
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubProfile = subscribeUserProfile(
      user.uid,
      (prof) => {
        if (prof) setUserProfile(prof);
        setProfileLoaded(true);
      },
      (err) => {
        setCloudError(err.message);
        setProfileLoaded(true);
      },
    );
    const unsubActivities = subscribeUserActivities(
      user.uid,
      setUserActivities,
      () => {},
    );
    return () => {
      unsubProfile();
      unsubActivities();
    };
  }, [authReady, user]);

  const userProviderIds = useMemo(
    () => (user?.providerData ?? []).map((p) => p.providerId).filter(Boolean),
    [user],
  );

  // Enforce mandatory Post-Google Onboarding (10-digit OTP + Password setup) before Dashboard access
  const needsOnboarding = useMemo(() => {
    if (!user || !profileLoaded) return false;
    return requiresAccountOnboarding(userProfile, userProviderIds);
  }, [user, profileLoaded, userProfile, userProviderIds]);

  // Subscribe ONLY to signed-in user's own trips once onboarding is complete
  useEffect(() => {
    if (!authReady || !user || !profileLoaded || needsOnboarding) return;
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
  }, [authReady, user, profileLoaded, needsOnboarding]);

  // If user arrives via ?join=CODE and completes auth/onboarding, open Join modal automatically
  useEffect(() => {
    if (authReady && user && profileLoaded && !needsOnboarding && initialJoinCode) {
      setJoinTripOpen(true);
    }
  }, [authReady, user, profileLoaded, needsOnboarding, initialJoinCode]);

  const confirmedSelectedTripId = useMemo(
    () =>
      selectedTripId && cloudTrips.some((t) => t.id === selectedTripId)
        ? selectedTripId
        : null,
    [selectedTripId, cloudTrips],
  );

  // Subscribe to selected trip's members, stops, expenses, and settlements in Firestore
  useEffect(() => {
    if (!authReady || !user || needsOnboarding || !confirmedSelectedTripId) {
      setCloudMembers([]);
      setCloudStops([]);
      setCloudExpenses([]);
      setCloudSettlements([]);
      return;
    }
    const unsub = subscribeTripDetails(confirmedSelectedTripId, {
      onMembers: setCloudMembers,
      onStops: setCloudStops,
      onExpenses: setCloudExpenses,
      onSettlements: setCloudSettlements,
      onError: (err) => setCloudError(err.message),
    });
    return () => unsub();
  }, [authReady, user, needsOnboarding, confirmedSelectedTripId]);

  const isDemoActive = !user && demoMode;

  const activeDemoBundle: DemoTripBundle | null = useMemo(() => {
    if (!isDemoActive) return null;
    return (
      demoWorkspace.bundles.find((b) => b.trip.id === demoWorkspace.selectedTripId) ??
      demoWorkspace.bundles[0] ??
      null
    );
  }, [isDemoActive, demoWorkspace]);

  const effectiveProfile: UserProfile = useMemo(() => {
    if (isDemoActive) return demoProfile;
    if (userProfile) return userProfile;
    return {
      uid: user?.uid ?? '',
      displayName: user?.displayName ?? user?.email?.split('@')[0] ?? 'Traveler',
      email: user?.email ?? null,
      phone: null,
      phoneVerified: false,
      emergencyContact: null,
      paymentHandle: null,
      hasPassword: userProviderIds.includes('password'),
      authProviders: userProviderIds,
      onboardingCompleted: false,
      tripIds: [],
      deletedTripIds: [],
      updatedAt: new Date().toISOString(),
    };
  }, [isDemoActive, demoProfile, userProfile, user, userProviderIds]);

  const displayUser = useMemo(() => {
    if (user) {
      return {
        uid: user.uid,
        displayName: effectiveProfile.displayName || user.displayName || user.email || 'Traveler',
        email: effectiveProfile.email ?? user.email ?? null,
      };
    }
    return {
      uid: DEMO_USER_UID,
      displayName: demoProfile.displayName,
      email: demoProfile.email,
    };
  }, [user, effectiveProfile, demoProfile]);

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
  const effectiveActivities = isDemoActive ? demoActivities : userActivities;
  const effectiveTripsLoaded = isDemoActive ? true : tripsLoaded;

  const currentActorMember = useMemo(
    () => activeMembers.find((m) => m.uid === displayUser.uid),
    [activeMembers, displayUser.uid],
  );

  const memberStatusByTripId = useMemo(() => {
    const map: Record<string, MemberStatus> = {};
    for (const trip of tripsList) {
      const liveMember =
        trip.id === activeTrip?.id
          ? currentActorMember
          : isDemoActive
            ? demoWorkspace.bundles
                .find((b) => b.trip.id === trip.id)
                ?.members.find((m) => m.uid === displayUser.uid)
            : undefined;
      map[trip.id] = getUserMembershipStatusForTrip(trip, displayUser.uid, liveMember);
    }
    return map;
  }, [tripsList, activeTrip?.id, currentActorMember, isDemoActive, demoWorkspace, displayUser.uid]);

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
            actorName: demoProfile.displayName,
            summary: logAction.summary,
            targetMemberId: logAction.targetMemberId ?? null,
            createdAt: new Date().toISOString(),
          };
          return { ...next, logs: [logEntry, ...next.logs] };
        }),
      };
    });
  }

  async function handleGoogleSignIn() {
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
        setAuthError('Sign-in was cancelled before completing. Click Continue with Google to try again.');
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
    setOtpVerifiedAccount(null);
    await clearOtpSession();
    if (isDemoActive) {
      setDemoMode(false);
      setActiveTab('dashboard');
      return;
    }
    setSelectedTripId(null);
    await signOut(auth);
  }

  async function handleSaveMyAccount(input: {
    displayName: string;
    phone: string | null;
    phoneVerified: boolean;
    phoneProofToken: string | null;
    emergencyContact: string;
    paymentHandle: string;
  }) {
    if (isDemoActive) {
      const updated: UserProfile = {
        ...demoProfile,
        displayName: input.displayName.trim(),
        phone: input.phone,
        phoneVerified: input.phoneVerified,
        emergencyContact: input.emergencyContact.trim() || null,
        paymentHandle: input.paymentHandle.trim() || null,
        updatedAt: new Date().toISOString(),
      };
      setDemoProfile(updated);
      // Propagate to every trip bundle so Members tab shows updated details immediately
      setDemoWorkspace((prev) => ({
        ...prev,
        bundles: prev.bundles.map((b) => ({
          ...b,
          members: b.members.map((m) =>
            m.uid === DEMO_USER_UID
              ? {
                  ...m,
                  displayName: updated.displayName,
                  email: updated.email,
                  phone: updated.phone,
                  emergencyContact: updated.emergencyContact,
                  paymentHandle: updated.paymentHandle,
                }
              : m,
          ),
        })),
      }));
      setDemoActivities((prev) => [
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

    if (!user) return;
    setCloudError(null);

    // If user verified a new 10-digit phone number, update server auth phone registry first
    if (input.phone && input.phoneProofToken) {
      const idToken = await user.getIdToken(true);
      await updateServerVerifiedPhone(idToken, {
        displayName: input.displayName,
        phone: input.phone,
        phoneProofToken: input.phoneProofToken,
      });
    }

    if (input.displayName.trim() !== (user.displayName ?? '')) {
      await updateProfile(user, { displayName: input.displayName.trim() });
    }

    const tripIds = Array.from(
      new Set([...cloudTrips.map((t) => t.id), ...(userProfile?.tripIds ?? [])]),
    );
    await updateMyAccountProfile(
      user,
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
            displayName: demoProfile.displayName,
            email: demoProfile.email,
            phone: demoProfile.phone,
            emergencyContact: demoProfile.emergencyContact,
            paymentHandle: demoProfile.paymentHandle,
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
            actorName: demoProfile.displayName,
            summary: `${demoProfile.displayName} created "${input.name.trim()}" (${input.origin.trim()} → ${input.destination.trim()}).`,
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
    const newId = await createCloudTrip(user, input, userProfile);
    setSelectedTripId(newId);
    setActiveTab('itinerary');
  }

  async function handleJoinTrip(code: string) {
    if (isDemoActive) {
      const normalized = code.trim().toUpperCase();
      const found = demoWorkspace.bundles.find((b) => b.trip.joinCode === normalized);
      if (!found) {
        throw new Error(
          `Preview mode only contains local trips (try code ${demoWorkspace.bundles[0]?.trip.joinCode ?? 'RAJ2026'}). Sign in to join cloud trips.`,
        );
      }
      setDemoWorkspace((prev) => ({ ...prev, selectedTripId: found.trip.id }));
      setActiveTab('itinerary');
      return;
    }
    if (!user) return;
    setCloudError(null);
    const joinedId = await joinCloudTripByCode(user, code, userProfile);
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
          summary: `${demoProfile.displayName} updated trip settings ("${patch.name}", ${patch.startDate} to ${patch.endDate}, ${patch.baseCurrency}).`,
        },
      );
      return;
    }
    if (!user) return;
    await updateCloudTripSettings(activeTrip.id, user, patch, userProfile);
  }

  async function handleUpdateStops(nextStops: RouteStop[], removedIds: string[] = []) {
    if (!activeTrip || !isTripEditable) return;
    if (isDemoActive) {
      const normalized = normalizeStopSequence(nextStops);
      mutateDemoBundle(
        (b) => ({ ...b, stops: normalized }),
        {
          action: 'route_updated',
          summary: `${demoProfile.displayName} updated route (${normalized.length} stops: ${normalized.map((s) => s.name).join(' → ')}).`,
        },
      );
      return;
    }
    if (!user) return;
    await syncCloudStops(activeTrip.id, user, nextStops, removedIds, userProfile);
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
              ? `${demoProfile.displayName} changed travel mode to ${patch.travelModeFromPrev} for ${stopName}.`
              : `${demoProfile.displayName} updated stop "${patch.name?.trim() || stopName}".`,
        },
      );
      return;
    }
    if (!user) return;
    await updateCloudStop(activeTrip.id, user, stopId, stopName, patch, userProfile);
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
            summary: `${demoProfile.displayName} updated "${expenseInput.title}" (${formatted}, split among ${expenseInput.shares.length}).`,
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
            summary: `${demoProfile.displayName} logged "${expenseInput.title}" (${formatted}, split among ${expenseInput.shares.length}).`,
          },
        );
      }
      return;
    }

    if (!user) return;
    if (editingExpenseId) {
      await updateCloudExpense(
        activeTrip.id,
        user,
        editingExpenseId,
        expenseInput,
        formatted,
        userProfile,
      );
    } else {
      await createCloudExpense(activeTrip.id, user, expenseInput, formatted, userProfile);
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
          summary: `${demoProfile.displayName} deleted expense "${exp?.title ?? 'Expense'}".`,
        },
      );
      return;
    }
    if (!user) return;
    await deleteCloudExpense(activeTrip.id, user, expenseId, exp?.title ?? 'Expense', userProfile);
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
      mutateDemoBundle(
        (b) => ({
          ...b,
          members: b.members.map((m) => (m.id === memberId ? { ...m, ...patch } : m)),
        }),
        {
          action: 'member_updated',
          summary: `${demoProfile.displayName} updated ${target.displayName}.`,
          targetMemberId: memberId,
        },
      );
      return;
    }
    if (!user) return;
    await updateCloudMemberRole(
      activeTrip.id,
      user,
      memberId,
      target.displayName,
      patch,
      userProfile,
    );
  }

  async function handleLeaveTrip(memberId: string) {
    if (!activeTrip || !isTripEditable) return;
    const isTripCreator = activeTrip.createdBy === displayUser.uid;
    if (isDemoActive) {
      mutateDemoBundle(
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
    if (!user) return;
    await leaveCloudTrip(activeTrip.id, user, memberId, isTripCreator, userProfile);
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
      mutateDemoBundle(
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
          summary: `${demoProfile.displayName} removed ${member.displayName} from the trip.`,
          targetMemberId: member.id,
        },
      );
      return;
    }
    if (!user) return;
    await removeCloudMember(activeTrip.id, user, member, userProfile);
  }

  async function handleRejoinTrip(tripId: string) {
    if (isDemoActive) {
      setDemoWorkspace((prev) => ({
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
    if (!user) return;
    setCloudError(null);
    await rejoinCloudTrip(tripId, user, userProfile);
    setSelectedTripId(tripId);
  }

  async function handleDeleteTripFromDashboard(tripId: string) {
    if (isDemoActive) {
      setDemoWorkspace((prev) => {
        const remaining = prev.bundles.filter((b) => b.trip.id !== tripId);
        return {
          bundles: remaining,
          selectedTripId:
            prev.selectedTripId === tripId ? remaining[0]?.trip.id ?? null : prev.selectedTripId,
        };
      });
      return;
    }
    if (!user) return;
    setCloudError(null);
    if (selectedTripId === tripId) {
      const nextTripId = cloudTrips.find((t) => t.id !== tripId)?.id ?? null;
      setSelectedTripId(nextTripId);
    }
    await deleteCloudTripFromDashboard(tripId, user, userProfile);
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
          summary: `${demoProfile.displayName} recorded en-route settlement: ${label}.`,
        },
      );
      return;
    }
    if (!user) return;
    await recordCloudSettlement(activeTrip.id, user, input, label, userProfile);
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
          summary: `${demoProfile.displayName} removed settlement entry (${label}).`,
        },
      );
      return;
    }
    if (!user) return;
    await deleteCloudSettlement(activeTrip.id, user, settlementId, label, userProfile);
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
          summary: `${demoProfile.displayName} ${nextStatus === 'closed' ? 'closed and locked the trip for settlement' : 'reopened the trip ledger'}.`,
        },
      );
      return;
    }
    if (!user) return;
    await updateCloudTripStatus(activeTrip.id, user, nextStatus, userProfile);
  }

  function handleCopyInviteLink() {
    if (!activeTrip) return;
    const url = `${window.location.origin}/?join=${activeTrip.joinCode}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    });
  }

  async function handleOtpUnlockWithPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!otpVerifiedAccount || !otpUnlockPassword) return;
    setOtpUnlockError(null);
    setOtpUnlocking(true);
    try {
      await signInWithEmailAndPassword(auth, otpVerifiedAccount.email, otpUnlockPassword);
      setOtpUnlockPassword('');
    } catch (err) {
      setOtpUnlockError(
        err instanceof Error
          ? err.message
          : 'Unable to unlock cloud sync. Check your password or continue with Google.',
      );
    } finally {
      setOtpUnlocking(false);
    }
  }

  // 1. Auth Initialization Loading Screen
  if ((!authReady || (user && !profileLoaded)) && !demoMode) {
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

  // 2. Mandatory Post-Google Onboarding Gate (10-digit Mobile OTP + Password Creation)
  if (user && profileLoaded && needsOnboarding) {
    return (
      <AuthScreen
        mode="google-onboarding"
        onboardingUser={user}
        authError={authError}
        signingInGoogle={signingIn}
        onGoogleSignIn={handleGoogleSignIn}
        onOnboardingComplete={() => setActiveTab('dashboard')}
        onOtpSessionSuccess={setOtpVerifiedAccount}
        onSignOutOnboarding={handleSignOut}
      />
    );
  }

  // 3. Mobile + OTP Verified Session Unlock Screen (attaches Firestore Auth session cleanly)
  if (!user && !demoMode && otpVerifiedAccount) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col">
        <header className="border-b border-[#E5E2DC] bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
            <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#18181B]">
              TripSplit
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B]"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="max-w-md w-full bg-white border border-[#E5E2DC] rounded-xl p-6 sm:p-8 space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Mobile OTP Verified ({otpVerifiedAccount.phone})</span>
              </div>
              <h1 className="font-serif text-2xl font-semibold text-[#18181B]">
                Welcome back, {otpVerifiedAccount.displayName}
              </h1>
              <p className="text-xs text-[#57534E]">
                Your mobile number is verified for account <span className="font-mono">{otpVerifiedAccount.maskedEmail}</span>. Confirm your password or continue with Google once to connect live Firestore database sync.
              </p>
            </div>

            {otpUnlockError && (
              <div role="alert" className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]">
                {otpUnlockError}
              </div>
            )}

            <form onSubmit={handleOtpUnlockWithPassword} className="space-y-3">
              <div>
                <label htmlFor="otp-unlock-pwd" className="block text-xs font-medium text-[#57534E] mb-1">
                  Account Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#57534E] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    id="otp-unlock-pwd"
                    type="password"
                    required
                    value={otpUnlockPassword}
                    onChange={(e) => setOtpUnlockPassword(e.target.value)}
                    placeholder="Enter password to unlock cloud ledger"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={otpUnlocking}
                className="w-full py-2.5 text-xs font-medium bg-[#18181B] text-white rounded-lg hover:bg-[#27272A] disabled:opacity-50 min-h-[40px]"
              >
                {otpUnlocking ? 'Connecting Cloud Sync...' : 'Unlock Dashboard'}
              </button>
            </form>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-50 min-h-[40px]"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{signingIn ? 'Opening Google...' : 'Continue with Google'}</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  // 4. Welcome & Multi-Method Sign-In / Registration Screen
  if (!user && !demoMode) {
    return (
      <AuthScreen
        mode="auth"
        initialJoinCode={initialJoinCode}
        authError={authError}
        signingInGoogle={signingIn}
        onGoogleSignIn={handleGoogleSignIn}
        onOnboardingComplete={() => setActiveTab('dashboard')}
        onOtpSessionSuccess={setOtpVerifiedAccount}
      />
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
    { id: 'account', label: 'My Account', icon: UserCircle },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col pb-20 md:pb-10">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-[#FAF9F6]/95 backdrop-blur-xs border-b border-[#E5E2DC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-2.5 shrink-0">
            <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#18181B]">
              TripSplit
            </span>
            <span className="hidden lg:inline text-xs text-[#57534E]">
              Travel Ledger
            </span>
          </div>

          {/* 7 Single-Line Navigation Views (Identical labels on Desktop and Mobile) */}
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
                  className={`inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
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
                {activeTab === 'account'
                  ? 'My Account'
                  : activeTrip
                    ? activeTrip.name
                    : 'Your TripSplit Dashboard'}
              </h1>

              {tripsList.length > 0 && activeTab !== 'account' && (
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
            {activeTrip && !isViewOnlyMember && (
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
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] whitespace-nowrap min-h-[34px]"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isDemoActive ? 'Exit Preview' : 'Sign Out'}</span>
            </button>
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
        ) : activeTab === 'account' ? (
          <MyAccountView
            profile={effectiveProfile}
            activities={effectiveActivities}
            isDemoMode={isDemoActive}
            onSaveAccount={handleSaveMyAccount}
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
              if (isDemoActive) {
                setDemoWorkspace((prev) => ({ ...prev, selectedTripId: id }));
              } else {
                setSelectedTripId(id);
              }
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
      </main>

      {/* Mobile Sticky Bottom Tab Navigation (Exact same tab names as desktop) */}
      <nav
        aria-label="Mobile sections"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E5E2DC] grid grid-cols-7 h-14"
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
              className={`flex flex-col items-center justify-center gap-0.5 px-0.5 text-[9px] leading-tight tracking-tight font-medium disabled:opacity-35 ${
                isActive ? 'text-[#1D4ED8]' : 'text-[#57534E]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
        onSignIn={handleGoogleSignIn}
        onCreateTrip={handleCreateTrip}
      />

      <JoinTripModal
        isOpen={joinTripOpen}
        initialCode={initialJoinCode}
        isSignedIn={Boolean(user) || isDemoActive}
        onClose={() => setJoinTripOpen(false)}
        onSignIn={handleGoogleSignIn}
        onJoinTrip={handleJoinTrip}
      />
    </div>
  );
}
