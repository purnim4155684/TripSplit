import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialDemoWorkspace, DEMO_USER_UID } from '../data/demoTrip';
import type { Expense, RouteStop, SettlementRecord, Trip, UserProfile } from '../types/trip';
import {
  applyDemoBundleMutation,
  applyDemoProfileUpdate,
  applyOptimisticExpenseCreate,
  applyOptimisticExpenseDelete,
  applyOptimisticExpenseUpdate,
  applyOptimisticSettlementDelete,
  applyOptimisticStopPatch,
  buildFallbackUserProfile,
  buildMemberStatusMap,
  buildNewDemoTripBundle,
  resolveSelectedTripId,
} from './workspaceState';

const sampleProfile: UserProfile = {
  uid: DEMO_USER_UID,
  displayName: 'Aman Verma',
  email: 'aman@tripsplit.demo',
  phone: '9876543210',
  phoneVerified: true,
  emergencyContact: null,
  paymentHandle: 'aman@upi',
  hasPassword: true,
  authProviders: ['password'],
  onboardingCompleted: true,
  tripIds: ['t1'],
  deletedTripIds: [],
  updatedAt: '2026-12-01T00:00:00Z',
};

test('resolveSelectedTripId preserves valid selection and falls back cleanly', () => {
  const trips = [{ id: 't1' }, { id: 't2' }] as Trip[];
  assert.equal(resolveSelectedTripId('t2', trips), 't2');
  assert.equal(resolveSelectedTripId('deleted_id', trips), 't1');
  assert.equal(resolveSelectedTripId(null, trips), 't1');
  assert.equal(resolveSelectedTripId('t1', []), null);
});

test('optimistic expense, stop, and settlement reducers update immutably and preserve sort order', () => {
  const baseExpenses: Expense[] = [
    {
      id: 'e1',
      title: 'Old Coffee',
      amountMinor: 10000,
      category: 'food',
      occurredAt: '2026-12-01T10:00:00Z',
      paidByMemberId: 'm1',
      splitType: 'equal',
      shares: [{ memberId: 'm1', amountMinor: 10000 }],
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'u1',
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];

  const created: Expense = {
    ...baseExpenses[0],
    id: 'e2',
    title: 'New Dinner',
    amountMinor: 50000,
    occurredAt: '2026-12-05T20:00:00Z',
  };

  const afterCreate = applyOptimisticExpenseCreate(baseExpenses, created);
  assert.deepEqual(
    afterCreate.map((e) => e.id),
    ['e2', 'e1'],
  );

  // Deduplicates when the same optimistic ID is inserted again
  assert.equal(applyOptimisticExpenseCreate(afterCreate, created).length, 2);

  const afterUpdate = applyOptimisticExpenseUpdate(afterCreate, 'e1', {
    title: 'Updated Coffee',
    amountMinor: 12000,
    category: 'food',
    occurredAt: '2026-12-06T09:00:00Z',
    paidByMemberId: 'm1',
    splitType: 'equal',
    shares: [{ memberId: 'm1', amountMinor: 12000 }],
    isFixedAdvance: false,
    adminOverrideMemberIds: [],
  });
  assert.deepEqual(
    afterUpdate.map((e) => e.id),
    ['e1', 'e2'],
  );
  assert.equal(afterUpdate[0].title, 'Updated Coffee');

  const afterDelete = applyOptimisticExpenseDelete(afterUpdate, 'e1');
  assert.deepEqual(
    afterDelete.map((e) => e.id),
    ['e2'],
  );

  const stops: RouteStop[] = [
    {
      id: 's1',
      name: 'Delhi',
      type: 'origin',
      order: 0,
      arrivalAt: '',
      departureAt: '',
      durationLabel: '',
      travelModeFromPrev: null,
      notes: '',
    },
    {
      id: 's2',
      name: 'Jaipur',
      type: 'destination',
      order: 1,
      arrivalAt: '',
      departureAt: '',
      durationLabel: '',
      travelModeFromPrev: 'train',
      notes: '',
    },
  ];
  const patchedStops = applyOptimisticStopPatch(stops, 's2', { travelModeFromPrev: 'car' });
  assert.equal(patchedStops[1].travelModeFromPrev, 'car');
  assert.equal(stops[1].travelModeFromPrev, 'train');

  const settlements: SettlementRecord[] = [
    {
      id: 'st1',
      fromMemberId: 'm2',
      toMemberId: 'm1',
      amountMinor: 25000,
      occurredAt: '2026-12-03T12:00:00Z',
      notes: null,
      createdByUid: 'u1',
      createdAt: '2026-12-03T12:00:00Z',
    },
  ];
  assert.deepEqual(applyOptimisticSettlementDelete(settlements, 'st1'), []);
});

test('demo bundle creation, mutation, profile sync, and member status map work deterministically', () => {
  const workspace = createInitialDemoWorkspace();

  // Mutate active bundle with activity log
  const mutated = applyDemoBundleMutation(
    workspace,
    { uid: DEMO_USER_UID, displayName: 'Aman Verma' },
    (b) => ({ ...b, trip: { ...b.trip, name: 'Updated Circuit' } }),
    { action: 'trip_updated', summary: 'Renamed trip' },
  );
  assert.equal(mutated.bundles[0].trip.name, 'Updated Circuit');
  assert.equal(mutated.bundles[0].logs[0].summary, 'Renamed trip');

  // Propagate profile update across bundles
  const updatedProfile: UserProfile = {
    ...sampleProfile,
    displayName: 'Aman V.',
    paymentHandle: 'amanv@okaxis',
  };
  const synced = applyDemoProfileUpdate(mutated, DEMO_USER_UID, updatedProfile);
  const selfMember = synced.bundles[0].members.find((m) => m.uid === DEMO_USER_UID);
  assert.equal(selfMember?.displayName, 'Aman V.');
  assert.equal(selfMember?.paymentHandle, 'amanv@okaxis');

  // Build new demo trip bundle
  const createdBundle = buildNewDemoTripBundle(
    {
      name: '  Kerala Backwaters  ',
      origin: 'Kochi',
      destination: 'Alleppey',
      startDate: '2026-12-20',
      endDate: '2026-12-24',
      baseCurrency: 'INR',
      initialTravelMode: 'car',
    },
    DEMO_USER_UID,
    updatedProfile,
    '2026-12-08T00:00:00Z',
  );
  assert.equal(createdBundle.trip.name, 'Kerala Backwaters');
  assert.equal(createdBundle.stops.length, 2);
  assert.equal(createdBundle.stops[0].type, 'origin');
  assert.equal(createdBundle.stops[1].type, 'destination');
  assert.equal(createdBundle.stops[1].travelModeFromPrev, 'car');
  assert.equal(createdBundle.members[0].role, 'admin');

  // Build member status map across active & left trips
  const trips: Trip[] = [
    createdBundle.trip,
    { ...synced.bundles[0].trip, leftUids: [DEMO_USER_UID] },
  ];
  const statusMap = buildMemberStatusMap(
    trips,
    DEMO_USER_UID,
    createdBundle.trip.id,
    createdBundle.members[0],
  );
  assert.equal(statusMap[createdBundle.trip.id], 'active');
  assert.equal(statusMap[synced.bundles[0].trip.id], 'left');
});

test('buildFallbackUserProfile derives displayName and hasPassword from auth info', () => {
  const prof = buildFallbackUserProfile(
    { uid: 'u9', displayName: null, email: 'kiran@example.com' },
    ['password'],
    '2026-12-08T00:00:00Z',
  );
  assert.equal(prof.uid, 'u9');
  assert.equal(prof.displayName, 'kiran');
  assert.equal(prof.hasPassword, true);
  assert.equal(prof.onboardingCompleted, false);
});
