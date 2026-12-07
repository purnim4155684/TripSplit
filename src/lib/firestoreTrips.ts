import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import { computeEqualSplitShares } from '../utils/finance';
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

function getActorName(user: User): string {
  return (user.displayName || user.email?.split('@')[0] || 'Traveler').slice(0, 80);
}

function buildLogDoc(
  user: User,
  action: TripLogAction,
  summary: string,
  targetMemberId?: string | null,
) {
  return {
    action,
    actorUid: user.uid,
    actorName: getActorName(user),
    summary: summary.slice(0, 300),
    targetMemberId: targetMemberId ?? null,
    createdAt: serverTimestamp(),
  };
}

export async function ensureUserProfile(user: User): Promise<void> {
  const ref = doc(db, 'users', user.uid);
  try {
    const displayName = getActorName(user);
    const email = user.email ? user.email.slice(0, 160) : null;
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        tripIds: [],
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        ref,
        {
          displayName,
          email,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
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
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Trip[] = snapshot.docs.map((d) => {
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
  const membersQ = query(collection(db, 'trips', tripId, 'members'), limit(40));
  const stopsQ = query(collection(db, 'trips', tripId, 'stops'), orderBy('order', 'asc'), limit(100));
  const expensesQ = query(collection(db, 'trips', tripId, 'expenses'), orderBy('occurredAt', 'desc'), limit(200));
  const settlementsQ = query(collection(db, 'trips', tripId, 'settlements'), orderBy('occurredAt', 'desc'), limit(150));
  const logsQ = query(collection(db, 'trips', tripId, 'logs'), orderBy('createdAt', 'desc'), limit(150));

  const unsubMembers = onSnapshot(
    membersQ,
    (snap) => {
      const members: TripMember[] = snap.docs.map((d) => {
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
      });
      members.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
      callbacks.onMembers(members);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `trips/${tripId}/members`);
      } catch (wrapped) {
        callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  const unsubStops = onSnapshot(
    stopsQ,
    (snap) => {
      const stops: RouteStop[] = snap.docs.map((d) => {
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
      });
      stops.sort((a, b) => a.order - b.order);
      callbacks.onStops(stops);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `trips/${tripId}/stops`);
      } catch (wrapped) {
        callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  const unsubExpenses = onSnapshot(
    expensesQ,
    (snap) => {
      const expenses: Expense[] = snap.docs.map((d) => {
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
      });
      callbacks.onExpenses(expenses);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `trips/${tripId}/expenses`);
      } catch (wrapped) {
        callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  const unsubSettlements = onSnapshot(
    settlementsQ,
    (snap) => {
      const settlements: SettlementRecord[] = snap.docs.map((d) => {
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
      });
      callbacks.onSettlements(settlements);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `trips/${tripId}/settlements`);
      } catch (wrapped) {
        callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  const unsubLogs = callbacks.onLogs
    ? onSnapshot(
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
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, `trips/${tripId}/logs`);
          } catch (wrapped) {
            callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        },
      )
    : () => {};

  return () => {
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
): Promise<string> {
  const tripId = makeId('trip');
  const joinCode = makeJoinCode();
  const displayName = getActorName(user);
  const tripName = input.name.trim().slice(0, 120);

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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch1.set(doc(db, 'trips', tripId, 'members', user.uid), {
      uid: user.uid,
      displayName,
      email: user.email ? user.email.slice(0, 160) : null,
      phone: null,
      emergencyContact: null,
      paymentHandle: null,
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
        email: user.email ? user.email.slice(0, 160) : null,
        tripIds: arrayUnion(tripId),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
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
      ),
    );
    await batch2.commit();

    return tripId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trips/${tripId}`);
  }
}

/**
 * Explicitly seeds a personal copy of the "Rajasthan Winter Circuit" starter trip
 * into Firestore owned by the logged-in user, including members, stops, expenses, and logs.
 */
export async function seedStarterTripForUser(user: User): Promise<string> {
  const tripId = makeId('trip');
  const joinCode = makeJoinCode();
  const ownerName = getActorName(user);
  const tripName = 'Rajasthan Winter Circuit';

  try {
    const batch1 = writeBatch(db);
    batch1.set(doc(db, 'trips', tripId), {
      name: tripName,
      origin: 'New Delhi',
      destination: 'Udaipur',
      startDate: '2026-12-01',
      endDate: '2026-12-06',
      baseCurrency: 'INR',
      status: 'active',
      joinCode,
      createdBy: user.uid,
      memberUids: [user.uid],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch1.set(doc(db, 'trips', tripId, 'members', user.uid), {
      uid: user.uid,
      displayName: ownerName,
      email: user.email ? user.email.slice(0, 160) : null,
      phone: null,
      emergencyContact: null,
      paymentHandle: null,
      role: 'admin',
      status: 'active',
      joinedAt: '2026-12-01T08:00:00.000Z',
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
        displayName: ownerName,
        email: user.email ? user.email.slice(0, 160) : null,
        tripIds: arrayUnion(tripId),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await batch1.commit();

    const batch2 = writeBatch(db);

    const extraMembers: Array<{ id: string; displayName: string; joinedAt: string }> = [
      { id: 'riya', displayName: 'Riya Sharma', joinedAt: '2026-12-01T08:05:00.000Z' },
      { id: 'karan', displayName: 'Karan Mehta', joinedAt: '2026-12-01T08:10:00.000Z' },
      { id: 'neha', displayName: 'Neha Gupta', joinedAt: '2026-12-04T09:00:00.000Z' },
    ];
    for (const m of extraMembers) {
      batch2.set(doc(db, 'trips', tripId, 'members', m.id), {
        uid: m.id,
        displayName: m.displayName,
        role: 'member',
        status: 'active',
        joinedAt: m.joinedAt,
        leftAt: null,
        createdAt: serverTimestamp(),
      });
    }

    const stops: Omit<RouteStop, 'id'>[] = [
      {
        name: 'New Delhi',
        type: 'origin',
        order: 0,
        arrivalAt: '2026-12-01T06:00',
        departureAt: '2026-12-01T06:45',
        durationLabel: 'Departure hub',
        travelModeFromPrev: null,
        notes: 'Meet at New Delhi Railway Station, Ajmeri Gate side.',
        lat: 28.6139,
        lng: 77.209,
      },
      {
        name: 'Jaipur',
        type: 'stop',
        order: 1,
        arrivalAt: '2026-12-01T11:30',
        departureAt: '2026-12-03T09:00',
        durationLabel: '2 nights',
        travelModeFromPrev: 'train',
        notes: 'Amer Fort morning visit, Johari Bazaar & Chokhi Dhani dinner.',
        lat: 26.9124,
        lng: 75.7873,
      },
      {
        name: 'Ajmer',
        type: 'stop',
        order: 2,
        arrivalAt: '2026-12-03T11:30',
        departureAt: '2026-12-03T15:30',
        durationLabel: '4 hrs stopover',
        travelModeFromPrev: 'car',
        notes: 'Added mid-trip on Day 3 for Ana Sagar Lake & lunch stop.',
        lat: 26.4499,
        lng: 74.6399,
      },
      {
        name: 'Pushkar',
        type: 'stop',
        order: 3,
        arrivalAt: '2026-12-03T16:15',
        departureAt: '2026-12-05T08:00',
        durationLabel: '2 nights',
        travelModeFromPrev: 'car',
        notes: 'Neha joins on Day 4 morning. Sunset at Savitri Hill & scooter loop.',
        lat: 26.4897,
        lng: 74.5511,
      },
      {
        name: 'Udaipur',
        type: 'destination',
        order: 4,
        arrivalAt: '2026-12-05T15:00',
        departureAt: '2026-12-06T19:00',
        durationLabel: '1 night',
        travelModeFromPrev: 'bus',
        notes: 'City Palace, Lake Pichola boat ride, and end-of-trip settlement.',
        lat: 24.5854,
        lng: 73.7125,
      },
    ];
    for (const s of stops) {
      batch2.set(doc(db, 'trips', tripId, 'stops', makeId('stop')), {
        ...s,
        updatedAt: serverTimestamp(),
      });
    }

    const initialThree = [user.uid, 'riya', 'karan'];
    const allFour = [user.uid, 'riya', 'karan', 'neha'];
    const starterExpenses = [
      {
        title: 'Delhi to Jaipur Train Tickets (Fixed)',
        amountMinor: 360000,
        category: 'transport',
        occurredAt: '2026-12-01T06:30:00.000Z',
        paidByMemberId: 'karan',
        splitType: 'equal',
        shares: computeEqualSplitShares(360000, initialThree),
        isFixedAdvance: true,
        adminOverrideMemberIds: [],
        notes: 'Booked in advance for the initial three travelers.',
      },
      {
        title: 'Jaipur Heritage Haveli (Advance Booking)',
        amountMinor: 900000,
        category: 'stay',
        occurredAt: '2026-12-01T12:00:00.000Z',
        paidByMemberId: user.uid,
        splitType: 'equal',
        shares: computeEqualSplitShares(900000, initialThree),
        isFixedAdvance: true,
        adminOverrideMemberIds: [],
        notes: 'Pre-booked 2-night stay; excludes Day 4 late joiner Neha.',
      },
      {
        title: 'Chokhi Dhani Traditional Dinner',
        amountMinor: 240000,
        category: 'food',
        occurredAt: '2026-12-02T20:30:00.000Z',
        paidByMemberId: 'riya',
        splitType: 'equal',
        shares: computeEqualSplitShares(240000, initialThree),
        isFixedAdvance: false,
        adminOverrideMemberIds: [],
        notes: 'Day 2 dinner in Jaipur.',
      },
      {
        title: 'Pushkar Scooter Rental (4 Riders)',
        amountMinor: 120000,
        category: 'transport',
        occurredAt: '2026-12-04T11:30:00.000Z',
        paidByMemberId: 'karan',
        splitType: 'equal',
        shares: computeEqualSplitShares(120000, allFour),
        isFixedAdvance: false,
        adminOverrideMemberIds: [],
        notes: 'Neha joined Day 4 morning and is included in this split.',
      },
      {
        title: 'Lake Pichola Boat & Sunset Cafe',
        amountMinor: 200000,
        category: 'activities',
        occurredAt: '2026-12-05T17:15:00.000Z',
        paidByMemberId: 'neha',
        splitType: 'equal',
        shares: computeEqualSplitShares(200000, allFour),
        isFixedAdvance: false,
        adminOverrideMemberIds: [],
        notes: 'Shared evening across all four members.',
      },
    ];
    for (const exp of starterExpenses) {
      batch2.set(doc(db, 'trips', tripId, 'expenses', makeId('exp')), {
        ...exp,
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
      });
    }

    batch2.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        user,
        'trip_created',
        `${ownerName} created starter trip "${tripName}" with 4 members, 5 route stops, and 5 ledger entries.`,
        user.uid,
      ),
    );
    batch2.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        user,
        'member_added',
        `${ownerName} added Riya Sharma, Karan Mehta, and Day-4 late joiner Neha Gupta to the group roster.`,
        'neha',
      ),
    );

    await batch2.commit();
    return tripId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trips/${tripId}`);
  }
}

export async function joinCloudTripByCode(user: User, rawCode: string): Promise<string> {
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,16}$/.test(code)) {
    throw new Error('Please enter a valid alphanumeric join code (e.g. TRP4K9A2).');
  }

  let tripId: string;
  try {
    const codeSnap = await getDoc(doc(db, 'joinCodes', code));
    if (!codeSnap.exists()) {
      throw new Error(`No active trip found for join code "${code}".`);
    }
    tripId = String(codeSnap.data().tripId);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('No active trip')) throw err;
    handleFirestoreError(err, OperationType.GET, `joinCodes/${code}`);
  }

  try {
    const existingMember = await getDoc(doc(db, 'trips', tripId, 'members', user.uid));
    if (existingMember.exists()) {
      const existingStatus = existingMember.data()?.status;
      if (existingStatus === 'removed') {
        throw new Error('You were removed from this trip by a trip admin.');
      }
      return tripId;
    }

    const displayName = getActorName(user);
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      memberUids: arrayUnion(user.uid),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'trips', tripId, 'members', user.uid), {
      uid: user.uid,
      displayName,
      email: user.email ? user.email.slice(0, 160) : null,
      phone: null,
      emergencyContact: null,
      paymentHandle: null,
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
        email: user.email ? user.email.slice(0, 160) : null,
        tripIds: arrayUnion(tripId),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await batch.commit();

    // Write the join log after membership is committed so isTripMember(tripId) passes in Firestore rules
    await setDoc(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        user,
        'member_joined',
        `${displayName} joined the trip using invite code ${code}.`,
        user.uid,
      ),
    );
    return tripId;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('You were removed')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `trips/${tripId}/members/${user.uid}`);
  }
}

export async function addCloudMember(
  tripId: string,
  actor: User,
  displayName: string,
  role: MemberRole,
  joinedAt: string,
  contact?: {
    email?: string | null;
    phone?: string | null;
    emergencyContact?: string | null;
    paymentHandle?: string | null;
  },
): Promise<void> {
  const memberId = makeId('mem');
  const cleanName = displayName.trim().slice(0, 80);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', tripId, 'members', memberId), {
      uid: memberId,
      displayName: cleanName,
      email: contact?.email ? contact.email.trim().slice(0, 160) : null,
      phone: contact?.phone ? contact.phone.trim().slice(0, 30) : null,
      emergencyContact: contact?.emergencyContact
        ? contact.emergencyContact.trim().slice(0, 120)
        : null,
      paymentHandle: contact?.paymentHandle ? contact.paymentHandle.trim().slice(0, 80) : null,
      role,
      status: 'active',
      joinedAt,
      leftAt: null,
      createdAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'member_added',
        `${getActorName(actor)} added ${cleanName} (${role}) effective ${joinedAt.slice(0, 10)}.`,
        memberId,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trips/${tripId}/members/${memberId}`);
  }
}

export async function updateCloudMember(
  tripId: string,
  actor: User,
  memberId: string,
  memberName: string,
  patch: Partial<
    Pick<
      TripMember,
      'displayName' | 'email' | 'phone' | 'emergencyContact' | 'paymentHandle' | 'role' | 'status' | 'leftAt' | 'joinedAt'
    >
  >,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId, 'members', memberId), patch);
    const changes: string[] = [];
    if (patch.role) changes.push(`role set to ${patch.role}`);
    if (patch.status === 'left') changes.push('marked as left');
    if (patch.status === 'active') changes.push('reactivated in trip');
    if (patch.phone !== undefined || patch.emergencyContact !== undefined || patch.paymentHandle !== undefined) {
      changes.push('updated contact details');
    }
    const summary = `${getActorName(actor)} updated ${memberName}: ${changes.join(', ') || 'profile updated'}.`;
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'member_updated', summary, memberId),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}/members/${memberId}`);
  }
}

export async function updateOwnMemberContact(
  tripId: string,
  actor: User,
  memberId: string,
  input: {
    displayName: string;
    phone: string;
    emergencyContact: string;
    paymentHandle: string;
  },
): Promise<void> {
  const cleanName = input.displayName.trim().slice(0, 80) || getActorName(actor);
  const email = actor.email ? actor.email.slice(0, 160) : null;
  const phone = input.phone.trim() ? input.phone.trim().slice(0, 30) : null;
  const emergencyContact = input.emergencyContact.trim()
    ? input.emergencyContact.trim().slice(0, 120)
    : null;
  const paymentHandle = input.paymentHandle.trim()
    ? input.paymentHandle.trim().slice(0, 80)
    : null;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId, 'members', memberId), {
      displayName: cleanName,
      email,
      phone,
      emergencyContact,
      paymentHandle,
    });
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'member_updated',
        `${cleanName} updated their trip contact details.`,
        memberId,
      ),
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
): Promise<void> {
  const leftAt = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId, 'members', memberId), {
      status: 'left',
      leftAt,
    });
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'member_updated',
        `${getActorName(actor)} left the trip early (future expenses excluded).`,
        memberId,
      ),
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
  hasFinancialHistory: boolean,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      memberUids: arrayRemove(member.uid),
      updatedAt: serverTimestamp(),
    });
    if (hasFinancialHistory) {
      batch.update(doc(db, 'trips', tripId, 'members', member.id), {
        status: 'removed',
        leftAt: member.leftAt ?? new Date().toISOString(),
      });
    } else {
      batch.delete(doc(db, 'trips', tripId, 'members', member.id));
    }
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'member_removed',
        hasFinancialHistory
          ? `${getActorName(actor)} removed ${member.displayName} from the active trip (historical splits preserved).`
          : `${getActorName(actor)} removed ${member.displayName} from the trip.`,
        member.id,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `trips/${tripId}/members/${member.id}`);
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
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(actor, 'route_updated', `${getActorName(actor)} ${detail}.`),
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
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'route_updated',
        `${getActorName(actor)} updated route (${nextStops.length} stops: ${routeChain}).`,
      ),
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
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'expense_updated',
        `${getActorName(actor)} updated "${expense.title.trim()}" (${formattedAmount}, split among ${expense.shares.length}).`,
      ),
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
): Promise<void> {
  const expenseId = makeId('exp');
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
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'expense_added',
        `${getActorName(actor)} logged "${expense.title.trim()}" (${formattedAmount}, split among ${expense.shares.length}).`,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trips/${tripId}/expenses/${expenseId}`);
  }
}

export async function deleteCloudExpense(
  tripId: string,
  actor: User,
  expenseId: string,
  expenseTitle: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'trips', tripId, 'expenses', expenseId));
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'expense_deleted',
        `${getActorName(actor)} deleted expense "${expenseTitle}".`,
      ),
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
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'settlement_recorded',
        `${getActorName(actor)} recorded en-route settlement: ${summaryLabel}.`,
      ),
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
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'trips', tripId, 'settlements', settlementId));
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'settlement_deleted',
        `${getActorName(actor)} removed settlement entry (${summaryLabel}).`,
      ),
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
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'trip_updated',
        `${getActorName(actor)} updated trip settings ("${cleanName}", ${patch.startDate} to ${patch.endDate}, ${patch.baseCurrency}).`,
      ),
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
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId), {
      status,
      closedAt: status === 'closed' ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'trips', tripId, 'logs', makeId('log')),
      buildLogDoc(
        actor,
        'trip_status_changed',
        `${getActorName(actor)} ${status === 'closed' ? 'closed and locked the trip for settlement' : 'reopened the trip ledger'}.`,
      ),
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trips/${tripId}`);
  }
}
