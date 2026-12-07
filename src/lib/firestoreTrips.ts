import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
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

function makeId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${raw}`;
}

function makeJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'TRP';
  for (let i = 0; i < 5; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function getActorName(user: User, profile?: UserProfile | null): string {
  return (
    profile?.displayName ||
    user.displayName ||
    user.email?.split('@')[0] ||
    'Traveler'
  ).slice(0, 80);
}

function buildLogDoc(
  user: User,
  action: TripLogAction,
  summary: string,
  targetMemberId?: string | null,
  profile?: UserProfile | null,
) {
  return {
    action,
    actorUid: user.uid,
    actorName: getActorName(user, profile),
    summary: summary.slice(0, 300),
    targetMemberId: targetMemberId ?? null,
    createdAt: serverTimestamp(),
  };
}

function buildUserActivityDoc(
  action: UserActivityAction,
  summary: string,
  tripId?: string | null,
) {
  return {
    action,
    summary: summary.slice(0, 300),
    tripId: tripId ?? null,
    createdAt: serverTimestamp(),
  };
}

function parseUserProfileDoc(uid: string, data: Record<string, unknown>): UserProfile {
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
    authProviders: Array.isArray(data.authProviders)
      ? data.authProviders.map(String)
      : [],
    onboardingCompleted: Boolean(data.onboardingCompleted),
    tripIds: Array.isArray(data.tripIds) ? data.tripIds.map(String) : [],
    deletedTripIds: Array.isArray(data.deletedTripIds)
      ? data.deletedTripIds.map(String)
      : [],
    createdAt: data.createdAt ? toIsoString(data.createdAt) : undefined,
    updatedAt: toIsoString(data.updatedAt),
  };
}

export async function recordUserActivity(
  uid: string,
  action: UserActivityAction,
  summary: string,
  tripId?: string | null,
): Promise<void> {
  try {
    await setDoc(
      doc(db, 'users', uid, 'activities', makeId('act')),
      buildUserActivityDoc(action, summary, tripId),
    );
  } catch (err) {
    // Non-fatal fallback log; do not mask primary operation
    console.error('Failed to record user activity:', err);
  }
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const ref = doc(db, 'users', user.uid);
  try {
    const existing = await getDoc(ref);
    const providerIds = (user.providerData ?? [])
      .map((p) => p.providerId)
      .filter((id): id is string => Boolean(id));
    const hasPasswordProvider = providerIds.includes('password');
    const displayName = getActorName(user);
    const email = user.email ? user.email.toLowerCase().slice(0, 160) : null;

    if (!existing.exists()) {
      const payload = {
        uid: user.uid,
        displayName,
        email,
        phone: null,
        phoneVerified: false,
        emergencyContact: null,
        paymentHandle: null,
        hasPassword: hasPasswordProvider,
        authProviders: providerIds.slice(0, 5),
        onboardingCompleted: false,
        tripIds: [],
        deletedTripIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return {
        uid: user.uid,
        displayName,
        email,
        phone: null,
        phoneVerified: false,
        emergencyContact: null,
        paymentHandle: null,
        hasPassword: hasPasswordProvider,
        authProviders: providerIds.slice(0, 5),
        onboardingCompleted: false,
        tripIds: [],
        deletedTripIds: [],
        updatedAt: new Date().toISOString(),
      };
    }

    const current = parseUserProfileDoc(user.uid, existing.data() as Record<string, unknown>);
    const mergedProviders = Array.from(new Set([...current.authProviders, ...providerIds])).slice(0, 5);
    const nextHasPassword = current.hasPassword || hasPasswordProvider;

    const patch: Record<string, unknown> = {
      authProviders: mergedProviders,
      hasPassword: nextHasPassword,
      updatedAt: serverTimestamp(),
    };
    if (!current.email && email) {
      patch.email = email;
    }

    await setDoc(ref, patch, { merge: true });
    return {
      ...current,
      email: current.email ?? email,
      authProviders: mergedProviders,
      hasPassword: nextHasPassword,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function completeUserRegistrationProfile(
  user: User,
  input: {
    displayName: string;
    phone: string;
    emergencyContact: string;
    paymentHandle: string;
    authProviders: string[];
    isProfileCompletion?: boolean;
  },
): Promise<void> {
  const ref = doc(db, 'users', user.uid);
  const cleanName = input.displayName.trim().slice(0, 80) || getActorName(user);
  const email = user.email ? user.email.toLowerCase().slice(0, 160) : null;
  const cleanPhone = input.phone.trim();
  const cleanEmergency = input.emergencyContact.trim().slice(0, 120) || null;
  const cleanPayment = input.paymentHandle.trim().slice(0, 80) || null;

  if (!isValidPhone10(cleanPhone)) {
    throw new Error('Phone number must be exactly 10 digits.');
  }

  try {
    const existing = await getDoc(ref);
    const batch = writeBatch(db);
    const providers = Array.from(
      new Set([
        ...(existing.exists() && Array.isArray(existing.data()?.authProviders)
          ? (existing.data()?.authProviders as unknown[]).map(String)
          : []),
        ...input.authProviders,
      ]),
    ).slice(0, 5);

    if (!existing.exists()) {
      batch.set(ref, {
        uid: user.uid,
        displayName: cleanName,
        email,
        phone: cleanPhone,
        phoneVerified: true,
        emergencyContact: cleanEmergency,
        paymentHandle: cleanPayment,
        hasPassword: true,
        authProviders: providers,
        onboardingCompleted: true,
        tripIds: [],
        deletedTripIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(
        ref,
        {
          displayName: cleanName,
          ...(existing.data()?.email ? {} : { email }),
          phone: cleanPhone,
          phoneVerified: true,
          emergencyContact: cleanEmergency,
          paymentHandle: cleanPayment,
          hasPassword: true,
          authProviders: providers,
          onboardingCompleted: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }

    batch.set(
      doc(db, 'users', user.uid, 'activities', makeId('act')),
      buildUserActivityDoc(
        input.isProfileCompletion ? 'account_onboarding_completed' : 'account_registered',
        input.isProfileCompletion
          ? `Completed account profile setup with mobile ${cleanPhone} and payment details.`
          : `Registered new TripSplit account (${email ?? cleanPhone}) with mobile ${cleanPhone}.`,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function updateMyAccountProfile(
  user: User,
  input: {
    displayName: string;
    phone: string | null;
    phoneVerified: boolean;
    emergencyContact: string;
    paymentHandle: string;
  },
  userTripIds: string[],
): Promise<void> {
  const cleanName = input.displayName.trim().slice(0, 80) || getActorName(user);
  const email = user.email ? user.email.toLowerCase().slice(0, 160) : null;
  const cleanPhone = input.phone && isValidPhone10(input.phone) ? input.phone.trim() : null;
  const cleanEmergency = input.emergencyContact.trim()
    ? input.emergencyContact.trim().slice(0, 120)
    : null;
  const cleanPayment = input.paymentHandle.trim()
    ? input.paymentHandle.trim().slice(0, 80)
    : null;

  try {
    // 1. Update owner's private users/{uid} document + log user activity
    const userRef = doc(db, 'users', user.uid);
    const existingSnap = await getDoc(userRef);
    const batch = writeBatch(db);

    if (!existingSnap.exists()) {
      batch.set(userRef, {
        uid: user.uid,
        displayName: cleanName,
        email,
        phone: cleanPhone,
        phoneVerified: Boolean(cleanPhone && input.phoneVerified),
        emergencyContact: cleanEmergency,
        paymentHandle: cleanPayment,
        hasPassword: true,
        authProviders: ['password'],
        onboardingCompleted: Boolean(cleanPhone && input.phoneVerified),
        tripIds: userTripIds.slice(0, 50),
        deletedTripIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(
        userRef,
        {
          displayName: cleanName,
          ...(existingSnap.data()?.email ? {} : { email }),
          phone: cleanPhone,
          phoneVerified: Boolean(cleanPhone && input.phoneVerified),
          emergencyContact: cleanEmergency,
          paymentHandle: cleanPayment,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }

    batch.set(
      doc(db, 'users', user.uid, 'activities', makeId('act')),
      buildUserActivityDoc(
        'profile_updated',
        `Updated personal details in My Account (name: ${cleanName}${cleanPhone ? `, mobile: ${cleanPhone}` : ''}${cleanPayment ? `, payment: ${cleanPayment}` : ''}).`,
      ),
    );
    await batch.commit();

    // 2. Propagate updated personal details to the user's own TripMember record in every trip
    //    so all other trip members see the updated details immediately in the Members tab.
    const uniqueTripIds = Array.from(new Set(userTripIds));
    for (const tripId of uniqueTripIds) {
      try {
        const memRef = doc(db, 'trips', tripId, 'members', user.uid);
        const memSnap = await getDoc(memRef);
        if (!memSnap.exists()) continue;
        const memData = memSnap.data();
        const memEmail =
          typeof memData.email === 'string' && memData.email.length > 0
            ? memData.email
            : email;

        await setDoc(
          memRef,
          {
            displayName: cleanName,
            email: memEmail,
            phone: cleanPhone,
            emergencyContact: cleanEmergency,
            paymentHandle: cleanPayment,
          },
          { merge: true },
        );
      } catch (syncErr) {
        // Continue syncing remaining trips even if one trip was deleted/inaccessible
        console.warn(`Skipped member sync for trip ${tripId}:`, syncErr);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
  }
}

export function subscribeUserProfile(
  uid: string,
  onProfile: (profile: UserProfile | null) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onProfile(null);
        return;
      }
      onProfile(parseUserProfileDoc(uid, snap.data() as Record<string, unknown>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeUserActivities(
  uid: string,
  onActivities: (activities: UserActivity[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'users', uid, 'activities'),
    orderBy('createdAt', 'desc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: UserActivity[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          action: (data.action ?? 'profile_updated') as UserActivityAction,
          summary: String(data.summary ?? ''),
          tripId: typeof data.tripId === 'string' ? data.tripId : null,
          createdAt: toIsoString(data.createdAt),
        };
      });
      onActivities(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/activities`);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeUserTrips(
  uid: string,
  onTrips: (trips: Trip[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'trips'),
    where('memberUids', 'array-contains', uid),
    limit(25),
  );
  const confirmedTripIds = new Set<string>();

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const presentIds = new Set(snapshot.docs.map((d) => d.id));
      for (const id of Array.from(confirmedTripIds)) {
        if (!presentIds.has(id)) {
          confirmedTripIds.delete(id);
        }
      }
      for (const d of snapshot.docs) {
        if (!d.metadata.hasPendingWrites) {
          confirmedTripIds.add(d.id);
        }
      }

      const list: Trip[] = snapshot.docs
        .filter((d) => !d.metadata.hasPendingWrites || confirmedTripIds.has(d.id))
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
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
        });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onTrips(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'trips');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

function mapMemberDoc(d: QueryDocumentSnapshot<DocumentData>): TripMember {
  const data = d.data();
  return {
    id: d.id,
    uid: String(data.uid ?? d.id),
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

function mapStopDoc(d: QueryDocumentSnapshot<DocumentData>): RouteStop {
  const data = d.data();
  return {
    id: d.id,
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

function mapExpenseDoc(d: QueryDocumentSnapshot<DocumentData>): Expense {
  const data = d.data();
  return {
    id: d.id,
    title: String(data.title ?? ''),
    amountMinor: Number(data.amountMinor ?? 0),
    category: (data.category ?? 'other') as Expense['category'],
    occurredAt: String(data.occurredAt ?? ''),
    paidByMemberId: String(data.paidByMemberId ?? ''),
    splitType: (data.splitType ?? 'equal') as Expense['splitType'],
    shares: Array.isArray(data.shares) ? data.shares : [],
    isFixedAdvance: Boolean(data.isFixedAdvance),
    adminOverrideMemberIds: Array.isArray(data.adminOverrideMemberIds)
      ? data.adminOverrideMemberIds
      : [],
    createdByUid: String(data.createdByUid ?? ''),
    createdAt: toIsoString(data.createdAt),
    notes: typeof data.notes === 'string' ? data.notes : undefined,
  };
}

function mapSettlementDoc(d: QueryDocumentSnapshot<DocumentData>): SettlementRecord {
  const data = d.data();
  return {
    id: d.id,
    fromMemberId: String(data.fromMemberId ?? ''),
    toMemberId: String(data.toMemberId ?? ''),
    amountMinor: Number(data.amountMinor ?? 0),
    occurredAt: String(data.occurredAt ?? ''),
    notes: typeof data.notes === 'string' ? data.notes : null,
    createdByUid: String(data.createdByUid ?? ''),
    createdAt: toIsoString(data.createdAt),
  };
}

export async function fetchTripCollectionNow(
  tripId: string,
  scope: 'expenses' | 'stops' | 'settlements' | 'members' | 'trip' | 'all',
  callbacks: {
    onMembers?: (members: TripMember[]) => void;
    onStops?: (stops: RouteStop[]) => void;
    onExpenses?: (expenses: Expense[]) => void;
    onSettlements?: (settlements: SettlementRecord[]) => void;
  },
): Promise<void> {
  const tasks: Promise<void>[] = [];

  if ((scope === 'members' || scope === 'all' || scope === 'trip') && callbacks.onMembers) {
    tasks.push(
      getDocs(query(collection(db, 'trips', tripId, 'members'), limit(40))).then((snap) => {
        const members = snap.docs.map(mapMemberDoc);
        members.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
        callbacks.onMembers?.(members);
      }),
    );
  }

  if ((scope === 'stops' || scope === 'all' || scope === 'trip') && callbacks.onStops) {
    tasks.push(
      getDocs(query(collection(db, 'trips', tripId, 'stops'), limit(100))).then((snap) => {
        const stops = snap.docs.map(mapStopDoc);
        stops.sort((a, b) => a.order - b.order);
        callbacks.onStops?.(stops);
      }),
    );
  }

  if ((scope === 'expenses' || scope === 'all' || scope === 'trip') && callbacks.onExpenses) {
    tasks.push(
      getDocs(query(collection(db, 'trips', tripId, 'expenses'), limit(200))).then((snap) => {
        const expenses = snap.docs.map(mapExpenseDoc);
        expenses.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
        callbacks.onExpenses?.(expenses);
      }),
    );
  }

  if ((scope === 'settlements' || scope === 'all' || scope === 'trip') && callbacks.onSettlements) {
    tasks.push(
      getDocs(query(collection(db, 'trips', tripId, 'settlements'), limit(150))).then((snap) => {
        const settlements = snap.docs.map(mapSettlementDoc);
        settlements.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
        callbacks.onSettlements?.(settlements);
      }),
    );
  }

  await Promise.allSettled(tasks);
}

export function subscribeTripDetails(
  tripId: string,
  callbacks: {
    onMembers: (members: TripMember[]) => void;
    onStops: (stops: RouteStop[]) => void;
    onExpenses: (expenses: Expense[]) => void;
    onSettlements: (settlements: SettlementRecord[]) => void;
    onLogs?: (logs: TripLog[]) => void;
    onError: (err: Error) => void;
  },
): Unsubscribe {
  // Use index-free collection queries + client-side sort so Firestore Enterprise real-time streams never stall
  const membersQ = query(collection(db, 'trips', tripId, 'members'), limit(40));
  const stopsQ = query(collection(db, 'trips', tripId, 'stops'), limit(100));
  const expensesQ = query(collection(db, 'trips', tripId, 'expenses'), limit(200));
  const settlementsQ = query(collection(db, 'trips', tripId, 'settlements'), limit(150));
  const logsQ = query(collection(db, 'trips', tripId, 'logs'), orderBy('createdAt', 'desc'), limit(150));

  let disposed = false;
  const retryTimers = new Set<ReturnType<typeof setTimeout>>();

  function attachResilientListener(
    path: string,
    subscribeFn: (onErr: (error: unknown) => void) => Unsubscribe,
  ): () => void {
    let activeUnsub: Unsubscribe | null = null;
    let attempt = 0;

    function start() {
      if (disposed) return;
      activeUnsub = subscribeFn((error) => {
        activeUnsub = null;
        if (disposed) return;
        const msg = error instanceof Error ? error.message : String(error);
        const isPermDenied = msg.toLowerCase().includes('permission-denied') || msg.toLowerCase().includes('insufficient permissions');

        // Auto-recover from transient stream drops/timeouts so real-time updates never die until refresh
        if (!isPermDenied && attempt < 6) {
          const delayMs = Math.min(1000 * 2 ** attempt, 15000);
          attempt += 1;
          const timer = setTimeout(() => {
            retryTimers.delete(timer);
            start();
          }, delayMs);
          retryTimers.add(timer);
          return;
        }

        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (wrapped) {
          callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      });
    }

    start();
    return () => {
      activeUnsub?.();
      activeUnsub = null;
    };
  }

  const unsubMembers = attachResilientListener(`trips/${tripId}/members`, (onErr) =>
    onSnapshot(
      membersQ,
      (snap) => {
        const members = snap.docs.map(mapMemberDoc);
        members.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
        callbacks.onMembers(members);
      },
      onErr,
    ),
  );

  const unsubStops = attachResilientListener(`trips/${tripId}/stops`, (onErr) =>
    onSnapshot(
      stopsQ,
      (snap) => {
        const stops = snap.docs.map(mapStopDoc);
        stops.sort((a, b) => a.order - b.order);
        callbacks.onStops(stops);
      },
      onErr,
    ),
  );

  const unsubExpenses = attachResilientListener(`trips/${tripId}/expenses`, (onErr) =>
    onSnapshot(
      expensesQ,
      (snap) => {
        const expenses = snap.docs.map(mapExpenseDoc);
        expenses.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
        callbacks.onExpenses(expenses);
      },
      onErr,
    ),
  );

  const unsubSettlements = attachResilientListener(`trips/${tripId}/settlements`, (onErr) =>
    onSnapshot(
      settlementsQ,
      (snap) => {
        const settlements = snap.docs.map(mapSettlementDoc);
        settlements.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
        callbacks.onSettlements(settlements);
      },
      onErr,
    ),
  );

  const unsubLogs = callbacks.onLogs
    ? attachResilientListener(`trips/${tripId}/logs`, (onErr) =>
        onSnapshot(
          logsQ,
          (snap) => {
            const logs: TripLog[] = snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                action: (data.action ?? 'trip_created') as TripLogAction,
                actorUid: String(data.actorUid ?? ''),
                actorName: String(data.actorName ?? 'Traveler'),
                summary: String(data.summary ?? ''),
                targetMemberId: data.targetMemberId ? String(data.targetMemberId) : null,
                createdAt: toIsoString(data.createdAt),
              };
            });
            callbacks.onLogs?.(logs);
          },
          onErr,
        ),
      )
    : () => {};

  return () => {
    disposed = true;
    for (const timer of retryTimers) {
      clearTimeout(timer);
    }
    retryTimers.clear();
    unsubMembers();
    unsubStops();
    unsubExpenses();
    unsubSettlements();
    unsubLogs();
  };
}

export async function createCloudTrip(
  user: User,
  input: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
    initialTravelMode: RouteStop['travelModeFromPrev'];
  },
  profile?: UserProfile | null,
): Promise<string> {
  const tripId = makeId('trip');
  const joinCode = makeJoinCode();
  const displayName = getActorName(user, profile);
  const tripName = input.name.trim().slice(0, 120);
  const validPhone = profile?.phone && isValidPhone10(profile.phone) ? profile.phone : null;

  try {
    const batch1 = writeBatch(db);
    batch1.set(doc(db, 'trips', tripId), {
      name: tripName,
      origin: input.origin.trim().slice(0, 120),
      destination: input.destination.trim().slice(0, 120),
      startDate: input.startDate,
      endDate: input.endDate,
      baseCurrency: input.baseCurrency,
      status: 'active',
      joinCode,
      createdBy: user.uid,
      memberUids: [user.uid],
      leftUids: [],
      removedUids: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch1.set(doc(db, 'trips', tripId, 'members', user.uid), {
      uid: user.uid,
      displayName,
      email: user.email ? user.email.toLowerCase().slice(0, 160) : null,
      phone: validPhone,
      emergencyContact: profile?.emergencyContact ?? null,
      paymentHandle: profile?.paymentHandle ?? null,
      role: 'admin',
      status: 'active',
      joinedAt: new Date().toISOString(),
      leftAt: null,
      createdAt: serverTimestamp(),
    });
    batch1.set(doc(db, 'joinCodes', joinCode), {
      tripId,
      tripName,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    batch1.set(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        displayName,
        tripIds: arrayUnion(tripId),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    batch1.set(
      doc(db, 'users', user.uid, 'activities', makeId('act')),
      buildUserActivityDoc(
        'trip_created',
        `Created trip "${tripName}" (${input.origin.trim()} → ${input.destination.trim()}).`,
        tripId,
      ),
    );
    await batch1.commit();

    // Batch 2 writes initial stops and trip creation log once trip doc exists for rules
    const batch2 = writeBatch(db);
    batch2.set(doc(db, 'trips', tripId, 'stops', makeId('stop')), {
      name: input.origin.trim().slice(0, 120),
      type: 'origin',
      order: 0,
      arrivalAt: `${input.startDate}T08:00`,
      departureAt: `${input.startDate}T09:00`,
      durationLabel: 'Departure',
      travelModeFromPrev: null,
      notes: 'Trip starting point',
      lat: null,
      lng: null,
      updatedAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'trips', tripId, 'stops', makeId('stop')), {
      name: input.destination.trim().slice(0, 120),
      type: 'destination',
      order: 1,
      arrivalAt: `${input.endDate}T12:00`,
      departureAt: `${input.endDate}T18:00`,
      durationLabel: 'Final stop',
      travelModeFromPrev: input.initialTravelMode ?? 'car',
      notes: 'Trip destination',
      lat: null,
      lng: null,
      updatedAt: serverTimestamp(),
    });
    batch2.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        user,
        'trip_created',
        `${displayName} created "${tripName}" (${input.origin.trim()} → ${input.destination.trim()}).`,
        user.uid,
        profile,
      ),
    );
    await batch2.commit();

    return tripId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trips/${tripId}`);
  }
}

export async function joinCloudTripByCode(
  user: User,
  rawCode: string,
  profile?: UserProfile | null,
): Promise<string> {
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,16}$/.test(code)) {
    throw new Error('Please enter a valid alphanumeric join code (e.g. TRP4K9A2).');
  }

  let tripId: string;
  let tripName = code;
  try {
    const codeSnap = await getDoc(doc(db, 'joinCodes', code));
    if (!codeSnap.exists()) {
      throw new Error(`No active trip found for join code "${code}".`);
    }
    tripId = String(codeSnap.data().tripId);
    tripName = String(codeSnap.data().tripName ?? code);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('No active trip')) throw err;
    handleFirestoreError(err, OperationType.GET, `joinCodes/${code}`);
  }

  try {
    const userSnap = await getDoc(doc(db, 'users', user.uid));
    const userData = userSnap.data() as Record<string, unknown> | undefined;
    const deletedTripIds = Array.isArray(userData?.deletedTripIds)
      ? (userData.deletedTripIds as unknown[]).map(String)
      : [];
    if (deletedTripIds.includes(tripId)) {
      throw new Error('You permanently deleted this trip from your dashboard.');
    }

    const existingMember = await getDoc(doc(db, 'trips', tripId, 'members', user.uid));
    if (existingMember.exists()) {
      const existingStatus = existingMember.data()?.status;
      if (existingStatus === 'left' || existingStatus === 'removed') {
        await rejoinCloudTrip(tripId, user, profile);
      }
      return tripId;
    }

    const effectiveProfile =
      profile ?? (userData ? parseUserProfileDoc(user.uid, userData) : null);
    const displayName = getActorName(user, effectiveProfile);
    const validPhone =
      effectiveProfile?.phone && isValidPhone10(effectiveProfile.phone)
        ? effectiveProfile.phone
        : null;

    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      memberUids: arrayUnion(user.uid),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'trips', tripId, 'members', user.uid), {
      uid: user.uid,
      displayName,
      email: user.email ? user.email.toLowerCase().slice(0, 160) : null,
      phone: validPhone,
      emergencyContact: effectiveProfile?.emergencyContact ?? null,
      paymentHandle: effectiveProfile?.paymentHandle ?? null,
      role: 'member',
      status: 'active',
      joinedAt: new Date().toISOString(),
      leftAt: null,
      createdAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        displayName,
        tripIds: arrayUnion(tripId),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    batch.set(
      doc(db, 'users', user.uid, 'activities', makeId('act')),
      buildUserActivityDoc(
        'trip_joined',
        `Joined trip "${tripName}" using invite code ${code}.`,
        tripId,
      ),
    );
    await batch.commit();

    // Write the join log after membership is committed so isActiveTripMember passes in Firestore rules
    await setDoc(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        user,
        'member_joined',
        `${displayName} joined the trip using invite code ${code}.`,
        user.uid,
        effectiveProfile,
      ),
    );
    return tripId;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith('You were removed') ||
        err.message.startsWith('You permanently deleted'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `trips/${tripId}/members/${user.uid}`);
  }
}

export async function updateCloudMemberRole(
  tripId: string,
  actor: User,
  memberId: string,
  memberName: string,
  patch: Partial<Pick<TripMember, 'role' | 'joinedAt'>>,
  profile?: UserProfile | null,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId, 'members', memberId), patch);
    const changes: string[] = [];
    if (patch.role) changes.push(`role set to ${patch.role}`);
    if (patch.joinedAt) changes.push('join timestamp updated');
    const summary = `${getActorName(actor, profile)} updated ${memberName}: ${changes.join(', ') || 'role updated'}.`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'member_updated', summary, memberId, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('member_role_updated', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/members/${memberId}`);
  }
}

export async function leaveCloudTrip(
  tripId: string,
  actor: User,
  memberId: string,
  isTripCreator = false,
  profile?: UserProfile | null,
): Promise<void> {
  const leftAt = new Date().toISOString();
  const actorName = getActorName(actor, profile);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      leftUids: arrayUnion(actor.uid),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'trips', tripId, 'members', memberId), {
      status: 'left',
      leftAt,
      ...(isTripCreator ? {} : { role: 'member' }),
    });
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'member_updated',
        `${actorName} left the trip early (future expenses excluded).`,
        memberId,
        profile,
      ),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('trip_left', `Left trip early (view-only until rejoined or deleted).`, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/members/${memberId}`);
  }
}

export async function removeCloudMember(
  tripId: string,
  actor: User,
  member: TripMember,
  profile?: UserProfile | null,
): Promise<void> {
  const actorName = getActorName(actor, profile);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      removedUids: arrayUnion(member.uid),
      leftUids: arrayRemove(member.uid),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'trips', tripId, 'members', member.id), {
      status: 'removed',
      role: 'member',
      leftAt: member.leftAt ?? new Date().toISOString(),
    });
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'member_removed',
        `${actorName} removed ${member.displayName} from the active trip.`,
        member.id,
        profile,
      ),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc(
        'member_removed',
        `Removed ${member.displayName} from the active trip.`,
        tripId,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/members/${member.id}`);
  }
}

export async function rejoinCloudTrip(
  tripId: string,
  actor: User,
  profile?: UserProfile | null,
): Promise<void> {
  const actorName = getActorName(actor, profile);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      leftUids: arrayRemove(actor.uid),
      removedUids: arrayRemove(actor.uid),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'trips', tripId, 'members', actor.uid), {
      status: 'active',
      leftAt: null,
    });
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('trip_rejoined', `Rejoined the trip as an active member.`, tripId),
    );
    await batch.commit();

    await setDoc(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'member_joined',
        `${actorName} rejoined the trip.`,
        actor.uid,
        profile,
      ),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/members/${actor.uid}`);
  }
}

export async function deleteCloudTripFromDashboard(
  tripId: string,
  actor: User,
  profile?: UserProfile | null,
): Promise<void> {
  const displayName = getActorName(actor, profile);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      memberUids: arrayRemove(actor.uid),
      leftUids: arrayRemove(actor.uid),
      removedUids: arrayRemove(actor.uid),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'users', actor.uid),
      {
        uid: actor.uid,
        displayName,
        tripIds: arrayRemove(tripId),
        deletedTripIds: arrayUnion(tripId),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc(
        'trip_deleted_from_dashboard',
        `Permanently deleted trip from personal dashboard.`,
        tripId,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}`);
  }
}

export async function updateCloudStop(
  tripId: string,
  actor: User,
  stopId: string,
  stopName: string,
  patch: Partial<
    Pick<
      RouteStop,
      'name' | 'arrivalAt' | 'departureAt' | 'durationLabel' | 'travelModeFromPrev' | 'notes'
    >
  >,
  profile?: UserProfile | null,
): Promise<void> {
  try {
    const cleanPatch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.name !== undefined) cleanPatch.name = patch.name.trim().slice(0, 120);
    if (patch.arrivalAt !== undefined) cleanPatch.arrivalAt = patch.arrivalAt.slice(0, 40);
    if (patch.departureAt !== undefined) cleanPatch.departureAt = patch.departureAt.slice(0, 40);
    if (patch.durationLabel !== undefined) cleanPatch.durationLabel = patch.durationLabel.slice(0, 60);
    if (patch.travelModeFromPrev !== undefined) cleanPatch.travelModeFromPrev = patch.travelModeFromPrev ?? null;
    if (patch.notes !== undefined) cleanPatch.notes = patch.notes.slice(0, 500);

    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId, 'stops', stopId), cleanPatch);
    const detail =
      patch.travelModeFromPrev !== undefined && Object.keys(patch).length === 1
        ? `changed travel mode to ${patch.travelModeFromPrev ?? 'origin'} for ${stopName}`
        : `updated stop "${patch.name?.trim() || stopName}"`;
    const summary = `${getActorName(actor, profile)} ${detail}.`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'route_updated', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('route_updated', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/stops/${stopId}`);
  }
}

export async function syncCloudStops(
  tripId: string,
  actor: User,
  nextStops: RouteStop[],
  removedStopIds: string[] = [],
  profile?: UserProfile | null,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const stopId of removedStopIds) {
      batch.delete(doc(db, 'trips', tripId, 'stops', stopId));
    }
    for (const stop of nextStops) {
      batch.set(doc(db, 'trips', tripId, 'stops', stop.id), {
        name: stop.name.slice(0, 120),
        type: stop.type,
        order: stop.order,
        arrivalAt: stop.arrivalAt.slice(0, 40),
        departureAt: stop.departureAt.slice(0, 40),
        durationLabel: stop.durationLabel.slice(0, 60),
        travelModeFromPrev: stop.travelModeFromPrev ?? null,
        notes: stop.notes.slice(0, 500),
        lat: stop.lat ?? null,
        lng: stop.lng ?? null,
        updatedAt: serverTimestamp(),
      });
    }
    const routeChain = nextStops.map((s) => s.name).join(' → ');
    const summary = `${getActorName(actor, profile)} updated route (${nextStops.length} stops: ${routeChain}).`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'route_updated', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('route_updated', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `trips/${tripId}/stops`);
  }
}

export async function updateCloudExpense(
  tripId: string,
  actor: User,
  expenseId: string,
  expense: Omit<Expense, 'id' | 'createdByUid' | 'createdAt'>,
  formattedAmount: string,
  profile?: UserProfile | null,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId, 'expenses', expenseId), {
      title: expense.title.trim().slice(0, 160),
      amountMinor: Math.round(expense.amountMinor),
      category: expense.category,
      occurredAt: expense.occurredAt,
      paidByMemberId: expense.paidByMemberId,
      splitType: expense.splitType,
      shares: expense.shares,
      isFixedAdvance: expense.isFixedAdvance,
      adminOverrideMemberIds: expense.adminOverrideMemberIds,
      notes: expense.notes ? expense.notes.slice(0, 400) : null,
    });
    const summary = `${getActorName(actor, profile)} updated "${expense.title.trim()}" (${formattedAmount}, split among ${expense.shares.length}).`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'expense_updated', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('expense_updated', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/expenses/${expenseId}`);
  }
}

export async function createCloudExpense(
  tripId: string,
  actor: User,
  expense: Omit<Expense, 'id' | 'createdByUid' | 'createdAt'>,
  formattedAmount: string,
  profile?: UserProfile | null,
  providedExpenseId?: string,
): Promise<string> {
  const expenseId = providedExpenseId || makeId('exp');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', tripId, 'expenses', expenseId), {
      title: expense.title.trim().slice(0, 160),
      amountMinor: Math.round(expense.amountMinor),
      category: expense.category,
      occurredAt: expense.occurredAt,
      paidByMemberId: expense.paidByMemberId,
      splitType: expense.splitType,
      shares: expense.shares,
      isFixedAdvance: expense.isFixedAdvance,
      adminOverrideMemberIds: expense.adminOverrideMemberIds,
      notes: expense.notes ? expense.notes.slice(0, 400) : null,
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
    });
    const summary = `${getActorName(actor, profile)} logged "${expense.title.trim()}" (${formattedAmount}, split among ${expense.shares.length}).`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'expense_added', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('expense_added', summary, tripId),
    );
    await batch.commit();
    return expenseId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trips/${tripId}/expenses/${expenseId}`);
  }
}

export async function deleteCloudExpense(
  tripId: string,
  actor: User,
  expenseId: string,
  expenseTitle: string,
  profile?: UserProfile | null,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'trips', tripId, 'expenses', expenseId));
    const summary = `${getActorName(actor, profile)} deleted expense "${expenseTitle}".`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'expense_deleted', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('expense_deleted', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `trips/${tripId}/expenses/${expenseId}`);
  }
}

export async function recordCloudSettlement(
  tripId: string,
  actor: User,
  input: {
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
    occurredAt: string;
    notes?: string | null;
  },
  summaryLabel: string,
  profile?: UserProfile | null,
): Promise<void> {
  const settlementId = makeId('settle');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', tripId, 'settlements', settlementId), {
      fromMemberId: input.fromMemberId,
      toMemberId: input.toMemberId,
      amountMinor: Math.round(input.amountMinor),
      occurredAt: input.occurredAt.slice(0, 40),
      notes: input.notes && input.notes.trim() ? input.notes.trim().slice(0, 300) : null,
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
    });
    const summary = `${getActorName(actor, profile)} recorded en-route settlement: ${summaryLabel}.`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'settlement_recorded', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('settlement_recorded', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trips/${tripId}/settlements/${settlementId}`);
  }
}

export async function deleteCloudSettlement(
  tripId: string,
  actor: User,
  settlementId: string,
  summaryLabel: string,
  profile?: UserProfile | null,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'trips', tripId, 'settlements', settlementId));
    const summary = `${getActorName(actor, profile)} removed settlement entry (${summaryLabel}).`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'settlement_deleted', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('settlement_deleted', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `trips/${tripId}/settlements/${settlementId}`);
  }
}

export async function updateCloudTripSettings(
  tripId: string,
  actor: User,
  patch: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
  },
  profile?: UserProfile | null,
): Promise<void> {
  try {
    const cleanName = patch.name.trim().slice(0, 120);
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      name: cleanName,
      origin: patch.origin.trim().slice(0, 120),
      destination: patch.destination.trim().slice(0, 120),
      startDate: patch.startDate,
      endDate: patch.endDate,
      baseCurrency: patch.baseCurrency,
      updatedAt: serverTimestamp(),
    });
    const summary = `${getActorName(actor, profile)} updated trip settings ("${cleanName}", ${patch.startDate} to ${patch.endDate}, ${patch.baseCurrency}).`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'trip_updated', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('trip_updated', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}`);
  }
}

export async function updateCloudTripStatus(
  tripId: string,
  actor: User,
  status: TripStatus,
  profile?: UserProfile | null,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      status,
      closedAt: status === 'closed' ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
    const summary = `${getActorName(actor, profile)} ${status === 'closed' ? 'closed and locked the trip for settlement' : 'reopened the trip ledger'}.`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'trip_status_changed', summary, null, profile),
    );
    batch.set(
      doc(db, 'users', actor.uid, 'activities', makeId('act')),
      buildUserActivityDoc('trip_status_changed', summary, tripId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}`);
  }
}
