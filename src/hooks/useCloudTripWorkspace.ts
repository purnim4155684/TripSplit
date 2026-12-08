import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  ensureUserProfile,
  fetchTripCollectionNow,
  subscribeTripDetails,
  subscribeUserActivities,
  subscribeUserProfile,
  subscribeUserTrips,
} from '../lib/firestoreTrips';
import {
  publishTripLiveUpdate,
  subscribeTripLiveEvents,
  type TripSyncScope,
} from '../lib/liveSync';
import type {
  Expense,
  RouteStop,
  SettlementRecord,
  Trip,
  TripMember,
  UserActivity,
  UserProfile,
} from '../types/trip';
import { requiresAccountOnboarding } from '../utils/account';
import { resolveSelectedTripId } from '../utils/workspaceState';

/**
 * Manages Firebase Authentication state, private user profile/activity listeners,
 * cloud trip list & active trip detail subscriptions, and real-time SSE/BroadcastChannel
 * reconciliation without requiring page refreshes.
 */
export function useCloudTripWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [userActivities, setUserActivities] = useState<UserActivity[]>([]);
  const [authError] = useState<string | null>(null);

  const [cloudTrips, setCloudTrips] = useState<Trip[]>([]);
  const [tripsLoaded, setTripsLoaded] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);

  const [cloudMembers, setCloudMembers] = useState<TripMember[]>([]);
  const [cloudStops, setCloudStops] = useState<RouteStop[]>([]);
  const [cloudExpenses, setCloudExpenses] = useState<Expense[]>([]);
  const [cloudSettlements, setCloudSettlements] = useState<SettlementRecord[]>([]);
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Auth listener & per-user Firestore profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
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

  // Enforce mandatory profile completion before Dashboard access if any required details are missing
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
        setSelectedTripId((prev) => resolveSelectedTripId(prev, trips));
      },
      (err) => {
        setCloudError(err.message);
        setTripsLoaded(true);
      },
    );
    return () => unsub();
  }, [authReady, user, profileLoaded, needsOnboarding]);

  const confirmedSelectedTripId = useMemo(
    () =>
      selectedTripId && cloudTrips.some((t) => t.id === selectedTripId)
        ? selectedTripId
        : null,
    [selectedTripId, cloudTrips],
  );

  // Subscribe to selected trip's members, stops, expenses, and settlements in Firestore
  // + real-time SSE / BroadcastChannel / tab-resume reconciliation so changes appear without refreshing
  useEffect(() => {
    if (!authReady || !user || needsOnboarding || !confirmedSelectedTripId) {
      setCloudMembers([]);
      setCloudStops([]);
      setCloudExpenses([]);
      setCloudSettlements([]);
      return;
    }

    const tripId = confirmedSelectedTripId;
    const syncCallbacks = {
      onMembers: setCloudMembers,
      onStops: setCloudStops,
      onExpenses: setCloudExpenses,
      onSettlements: setCloudSettlements,
    };

    const unsubFirestore = subscribeTripDetails(tripId, {
      ...syncCallbacks,
      onError: (err) => setCloudError(err.message),
    });

    const unsubLive = subscribeTripLiveEvents(tripId, (scope) => {
      void fetchTripCollectionNow(tripId, scope, syncCallbacks);
    });

    function handleResumeSync() {
      if (document.visibilityState === 'visible') {
        void fetchTripCollectionNow(tripId, 'all', syncCallbacks);
      }
    }

    function handleOnlineSync() {
      void fetchTripCollectionNow(tripId, 'all', syncCallbacks);
    }

    document.addEventListener('visibilitychange', handleResumeSync);
    window.addEventListener('online', handleOnlineSync);

    return () => {
      unsubFirestore();
      unsubLive();
      document.removeEventListener('visibilitychange', handleResumeSync);
      window.removeEventListener('online', handleOnlineSync);
    };
  }, [authReady, user, needsOnboarding, confirmedSelectedTripId]);

  const notifyTripChange = useCallback(
    async (tripId: string, scope: TripSyncScope) => {
      try {
        const idToken = user ? await user.getIdToken() : null;
        await publishTripLiveUpdate(tripId, scope, idToken);
      } catch {
        // Non-fatal: Firestore onSnapshot still syncs independently
      }
    },
    [user],
  );

  return {
    authReady,
    user,
    userProfile,
    profileLoaded,
    userActivities,
    authError,
    userProviderIds,
    needsOnboarding,
    cloudTrips,
    tripsLoaded,
    selectedTripId,
    setSelectedTripId,
    cloudMembers,
    cloudStops,
    setCloudStops,
    cloudExpenses,
    setCloudExpenses,
    cloudSettlements,
    setCloudSettlements,
    cloudError,
    setCloudError,
    notifyTripChange,
  };
}
