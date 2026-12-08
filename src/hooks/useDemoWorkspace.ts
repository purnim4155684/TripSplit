import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEMO_STORAGE_KEY,
  DEMO_USER_UID,
  loadDemoWorkspace,
  saveDemoWorkspace,
  type DemoTripBundle,
  type DemoWorkspaceState,
} from '../data/demoTrip';
import type { TripLogAction, UserActivity, UserProfile } from '../types/trip';
import { applyDemoBundleMutation } from '../utils/workspaceState';

export const DEMO_PROFILE_STORAGE_KEY = 'tripsplit_demo_profile_v1';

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
    authProviders: ['password'],
    onboardingCompleted: true,
    tripIds: ['demo_rajasthan_2026'],
    deletedTripIds: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Manages local preview workspace state (?demo=1 or ?autostart=1) including
 * localStorage persistence and cross-tab real-time storage synchronization.
 */
export function useDemoWorkspace(hasSignedInUser: boolean) {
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

  // Exit preview mode immediately once a real user signs in
  useEffect(() => {
    if (hasSignedInUser) {
      setDemoMode(false);
    }
  }, [hasSignedInUser]);

  // Persist demo workspace edits across page reloads & sync live across open tabs
  useEffect(() => {
    if (!demoMode) return;
    saveDemoWorkspace(demoWorkspace);
  }, [demoMode, demoWorkspace]);

  useEffect(() => {
    if (!demoMode) return;
    function handleStorageSync(e: StorageEvent) {
      if (e.key === DEMO_STORAGE_KEY && e.newValue) {
        try {
          setDemoWorkspace(JSON.parse(e.newValue) as DemoWorkspaceState);
        } catch {
          // ignore malformed payload
        }
      }
      if (e.key === DEMO_PROFILE_STORAGE_KEY && e.newValue) {
        try {
          setDemoProfile(JSON.parse(e.newValue) as UserProfile);
        } catch {
          // ignore malformed payload
        }
      }
    }
    window.addEventListener('storage', handleStorageSync);
    return () => window.removeEventListener('storage', handleStorageSync);
  }, [demoMode]);

  useEffect(() => {
    if (!demoMode) return;
    try {
      localStorage.setItem(DEMO_PROFILE_STORAGE_KEY, JSON.stringify(demoProfile));
    } catch {
      // ignore storage errors
    }
  }, [demoMode, demoProfile]);

  const isDemoActive = !hasSignedInUser && demoMode;

  const activeDemoBundle: DemoTripBundle | null = useMemo(() => {
    if (!isDemoActive) return null;
    return (
      demoWorkspace.bundles.find((b) => b.trip.id === demoWorkspace.selectedTripId) ??
      demoWorkspace.bundles[0] ??
      null
    );
  }, [isDemoActive, demoWorkspace]);

  const mutateDemoBundle = useCallback(
    (
      updater: (bundle: DemoTripBundle) => DemoTripBundle,
      logAction?: { action: TripLogAction; summary: string; targetMemberId?: string | null },
    ) => {
      setDemoWorkspace((prev) =>
        applyDemoBundleMutation(
          prev,
          { uid: DEMO_USER_UID, displayName: demoProfile.displayName },
          updater,
          logAction,
        ),
      );
    },
    [demoProfile.displayName],
  );

  return {
    demoMode,
    setDemoMode,
    isDemoActive,
    demoWorkspace,
    setDemoWorkspace,
    demoProfile,
    setDemoProfile,
    demoActivities,
    setDemoActivities,
    activeDemoBundle,
    mutateDemoBundle,
  };
}
