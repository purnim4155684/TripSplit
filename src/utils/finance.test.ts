import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTripAnalytics,
  calculateMemberBalances,
  computeEqualSplitShares,
  getAdminTargetMemberControls,
  getTripMembershipPermissions,
  getUserMembershipStatusForTrip,
  insertStopBetween,
  isMemberEligibleAt,
  reorderStops,
  resolveExactSplitShares,
  simplifyDebts,
  validateExactSplitShares,
} from './finance';
import type { Expense, RouteStop, SettlementRecord, TripMember } from '../types/trip';

const aman: TripMember = {
  id: 'aman',
  uid: 'u_aman',
  displayName: 'Aman',
  role: 'admin',
  status: 'active',
  joinedAt: '2026-12-01T08:00:00.000Z',
};

const riya: TripMember = {
  id: 'riya',
  uid: 'u_riya',
  displayName: 'Riya',
  role: 'member',
  status: 'active',
  joinedAt: '2026-12-01T08:00:00.000Z',
};

const karan: TripMember = {
  id: 'karan',
  uid: 'u_karan',
  displayName: 'Karan',
  role: 'member',
  status: 'left',
  joinedAt: '2026-12-01T08:00:00.000Z',
  leftAt: '2026-12-03T12:00:00.000Z',
};

const neha: TripMember = {
  id: 'neha',
  uid: 'u_neha',
  displayName: 'Neha',
  role: 'member',
  status: 'active',
  joinedAt: '2026-12-04T09:00:00.000Z',
};

test('late joiner is excluded before joinedAt and included on/after joinedAt', () => {
  assert.equal(isMemberEligibleAt(neha, '2026-12-02T20:00:00.000Z'), false);
  assert.equal(isMemberEligibleAt(neha, '2026-12-04T09:00:00.000Z'), true);
  assert.equal(isMemberEligibleAt(neha, '2026-12-05T14:00:00.000Z'), true);
});

test('early leaver is included before leftAt and excluded after leftAt', () => {
  assert.equal(isMemberEligibleAt(karan, '2026-12-02T20:00:00.000Z'), true);
  assert.equal(isMemberEligibleAt(karan, '2026-12-03T12:00:00.000Z'), true);
  assert.equal(isMemberEligibleAt(karan, '2026-12-03T12:01:00.000Z'), false);
});

test('uneven equal split handles remainder pennies deterministically without drift', () => {
  const shares = computeEqualSplitShares(10000, ['karan', 'aman', 'riya']); // 100.00 / 3
  assert.equal(shares.length, 3);
  const sum = shares.reduce((acc, s) => acc + s.amountMinor, 0);
  assert.equal(sum, 10000);
  assert.deepEqual(shares, [
    { memberId: 'aman', amountMinor: 3334 },
    { memberId: 'karan', amountMinor: 3333 },
    { memberId: 'riya', amountMinor: 3333 },
  ]);
});

test('exact split validation detects mismatch and confirms exact match', () => {
  const invalid = validateExactSplitShares(5000, [
    { memberId: 'aman', amountMinor: 2500 },
    { memberId: 'riya', amountMinor: 2499 },
  ]);
  assert.equal(invalid.valid, false);
  assert.equal(invalid.diffMinor, 1);

  const valid = validateExactSplitShares(5000, [
    { memberId: 'aman', amountMinor: 3000 },
    { memberId: 'riya', amountMinor: 2000 },
  ]);
  assert.equal(valid.valid, true);
  assert.equal(valid.diffMinor, 0);
});

test('payer included in split does not owe themselves and balances net out', () => {
  const expenses: Expense[] = [
    {
      id: 'e1',
      title: 'Hotel',
      amountMinor: 900000,
      category: 'stay',
      occurredAt: '2026-12-01T10:00:00.000Z',
      paidByMemberId: 'aman',
      splitType: 'equal',
      shares: computeEqualSplitShares(900000, ['aman', 'riya', 'karan']),
      isFixedAdvance: true,
      adminOverrideMemberIds: [],
      createdByUid: 'u_aman',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
  ];
  const balances = calculateMemberBalances([aman, riya, karan], expenses);
  const amanBal = balances.find((b) => b.memberId === 'aman')!;
  assert.equal(amanBal.paidMinor, 900000);
  assert.equal(amanBal.consumedMinor, 300000);
  assert.equal(amanBal.netMinor, 600000);
});

test('circular debts A->B->C->A simplify to zero transfers when equal', () => {
  const mA: TripMember = { ...aman, id: 'a', displayName: 'A' };
  const mB: TripMember = { ...riya, id: 'b', displayName: 'B' };
  const mC: TripMember = { ...karan, id: 'c', displayName: 'C', status: 'active', leftAt: null };
  const expenses: Expense[] = [
    {
      id: 'c1',
      title: 'A paid for B',
      amountMinor: 10000,
      category: 'food',
      occurredAt: '2026-12-01T12:00:00.000Z',
      paidByMemberId: 'a',
      splitType: 'exact',
      shares: [{ memberId: 'b', amountMinor: 10000 }],
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'u',
      createdAt: '2026-12-01T12:00:00.000Z',
    },
    {
      id: 'c2',
      title: 'B paid for C',
      amountMinor: 10000,
      category: 'food',
      occurredAt: '2026-12-01T14:00:00.000Z',
      paidByMemberId: 'b',
      splitType: 'exact',
      shares: [{ memberId: 'c', amountMinor: 10000 }],
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'u',
      createdAt: '2026-12-01T14:00:00.000Z',
    },
    {
      id: 'c3',
      title: 'C paid for A',
      amountMinor: 10000,
      category: 'food',
      occurredAt: '2026-12-01T16:00:00.000Z',
      paidByMemberId: 'c',
      splitType: 'exact',
      shares: [{ memberId: 'a', amountMinor: 10000 }],
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'u',
      createdAt: '2026-12-01T16:00:00.000Z',
    },
  ];
  const balances = calculateMemberBalances([mA, mB, mC], expenses);
  const transfers = simplifyDebts(balances);
  assert.equal(transfers.length, 0);
});

test('partial-participation Rajasthan scenario analytics and settlement balance exactly', () => {
  const members: TripMember[] = [
    aman,
    riya,
    { ...karan, status: 'active', leftAt: null },
    neha,
  ];
  const expenses: Expense[] = [
    {
      id: 'e1',
      title: 'Jaipur Hotel',
      amountMinor: 900000,
      category: 'stay',
      occurredAt: '2026-12-01T10:00:00.000Z',
      paidByMemberId: 'aman',
      splitType: 'equal',
      shares: computeEqualSplitShares(900000, ['aman', 'riya', 'karan']),
      isFixedAdvance: true,
      adminOverrideMemberIds: [],
      createdByUid: 'u_aman',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'e2',
      title: 'Jaipur Dinner',
      amountMinor: 240000,
      category: 'food',
      occurredAt: '2026-12-02T20:00:00.000Z',
      paidByMemberId: 'riya',
      splitType: 'equal',
      shares: computeEqualSplitShares(240000, ['aman', 'riya', 'karan']),
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'u_riya',
      createdAt: '2026-12-02T20:00:00.000Z',
    },
    {
      id: 'e3',
      title: 'Scooter Rental',
      amountMinor: 120000,
      category: 'transport',
      occurredAt: '2026-12-04T11:00:00.000Z',
      paidByMemberId: 'karan',
      splitType: 'equal',
      shares: computeEqualSplitShares(120000, ['aman', 'riya', 'karan', 'neha']),
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'u_karan',
      createdAt: '2026-12-04T11:00:00.000Z',
    },
  ];
  const analytics = buildTripAnalytics(members, expenses);
  assert.equal(analytics.totalMinor, 1260000);
  // Neha only consumed 300.00 (30000 paise) from Scooter Rental
  const nehaBal = analytics.balances.find((b) => b.memberId === 'neha')!;
  assert.equal(nehaBal.consumedMinor, 30000);
  assert.equal(nehaBal.netMinor, -30000);
  // Sum of net balances must always be 0
  const netSum = analytics.balances.reduce((acc, b) => acc + b.netMinor, 0);
  assert.equal(netSum, 0);
  // Total transferred equals sum of positive net balances (Aman +4900)
  const settledSum = analytics.settlements.reduce((acc, t) => acc + t.amountMinor, 0);
  assert.equal(settledSum, 490000);
});

test('inserting a stop between two existing stops and reordering updates types and order', () => {
  const initial: RouteStop[] = [
    {
      id: 's1',
      name: 'Delhi',
      type: 'origin',
      order: 0,
      arrivalAt: '2026-12-01T07:00',
      departureAt: '2026-12-01T07:30',
      durationLabel: '30m',
      travelModeFromPrev: null,
      notes: '',
    },
    {
      id: 's2',
      name: 'Jaipur',
      type: 'stop',
      order: 1,
      arrivalAt: '2026-12-01T12:30',
      departureAt: '2026-12-03T09:00',
      durationLabel: '2 nights',
      travelModeFromPrev: 'train',
      notes: '',
    },
    {
      id: 's3',
      name: 'Pushkar',
      type: 'destination',
      order: 2,
      arrivalAt: '2026-12-03T15:00',
      departureAt: '2026-12-05T10:00',
      durationLabel: '2 nights',
      travelModeFromPrev: 'car',
      notes: '',
    },
  ];

  const withAjmer = insertStopBetween(
    initial,
    {
      id: 's_ajmer',
      name: 'Ajmer',
      arrivalAt: '2026-12-03T11:30',
      departureAt: '2026-12-03T14:00',
      durationLabel: '2.5 hrs',
      travelModeFromPrev: 'car',
      notes: 'Stopover',
    },
    's2',
  );

  assert.deepEqual(
    withAjmer.map((s) => `${s.order}:${s.name}:${s.type}`),
    ['0:Delhi:origin', '1:Jaipur:stop', '2:Ajmer:stop', '3:Pushkar:destination'],
  );

  const reordered = reorderStops(withAjmer, 2, 1);
  assert.deepEqual(
    reordered.map((s) => `${s.order}:${s.name}:${s.type}`),
    ['0:Delhi:origin', '1:Ajmer:stop', '2:Jaipur:stop', '3:Pushkar:destination'],
  );
});

test('en-route settlement adjusts net balances and remaining transfers without inflating trip total', () => {
  const members: TripMember[] = [
    aman,
    riya,
    { ...karan, status: 'active', leftAt: null },
  ];
  const expenses: Expense[] = [
    {
      id: 'e1',
      title: 'Shared Villa',
      amountMinor: 300000, // ₹3,000 split ₹1,000 each
      category: 'stay',
      occurredAt: '2026-12-01T12:00:00.000Z',
      paidByMemberId: 'aman',
      splitType: 'equal',
      shares: computeEqualSplitShares(300000, ['aman', 'riya', 'karan']),
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'u_aman',
      createdAt: '2026-12-01T12:00:00.000Z',
    },
  ];
  const settlements: SettlementRecord[] = [
    {
      id: 'set_1',
      fromMemberId: 'riya',
      toMemberId: 'aman',
      amountMinor: 60000, // Riya pays Aman ₹600 en-route
      occurredAt: '2026-12-02T14:00:00.000Z',
      notes: 'UPI mid-trip',
      createdByUid: 'u_riya',
      createdAt: '2026-12-02T14:00:00.000Z',
    },
    {
      id: 'set_2',
      fromMemberId: 'karan',
      toMemberId: 'aman',
      amountMinor: 100000, // Karan settles full ₹1,000 en-route
      occurredAt: '2026-12-03T10:00:00.000Z',
      createdByUid: 'u_karan',
      createdAt: '2026-12-03T10:00:00.000Z',
    },
  ];

  const analytics = buildTripAnalytics(members, expenses, settlements);
  // Total trip cost & per-person average stay based solely on expenses
  assert.equal(analytics.totalMinor, 300000);
  assert.equal(analytics.perPersonAverageMinor, 100000);

  const amanBal = analytics.balances.find((b) => b.memberId === 'aman')!;
  const riyaBal = analytics.balances.find((b) => b.memberId === 'riya')!;
  const karanBal = analytics.balances.find((b) => b.memberId === 'karan')!;

  assert.equal(amanBal.netMinor, 40000);
  assert.equal(amanBal.settledReceivedMinor, 160000);
  assert.equal(riyaBal.netMinor, -40000);
  assert.equal(riyaBal.settledPaidMinor, 60000);
  assert.equal(karanBal.netMinor, 0);
  assert.equal(
    analytics.balances.reduce((sum, b) => sum + b.netMinor, 0),
    0,
  );
  assert.deepEqual(analytics.settlements, [
    {
      fromMemberId: 'riya',
      fromName: 'Riya',
      toMemberId: 'aman',
      toName: 'Aman',
      amountMinor: 40000,
    },
  ]);
});

test('removed member is excluded from expenses after removal timestamp', () => {
  const removedMember: TripMember = {
    ...karan,
    status: 'removed',
    leftAt: '2026-12-02T10:00:00.000Z',
  };
  assert.equal(isMemberEligibleAt(removedMember, '2026-12-01T12:00:00.000Z'), true);
  assert.equal(isMemberEligibleAt(removedMember, '2026-12-02T11:00:00.000Z'), false);

  const removedNoLeftAt: TripMember = {
    ...karan,
    status: 'removed',
    leftAt: null,
  };
  assert.equal(isMemberEligibleAt(removedNoLeftAt, '2026-12-02T11:00:00.000Z'), false);
});

test('resolveExactSplitShares preserves displayed equal fallbacks when exact inputs are untouched', () => {
  const equalFallback = computeEqualSplitShares(10000, ['aman', 'riya', 'karan']);
  const untouched = resolveExactSplitShares(
    ['aman', 'riya', 'karan'],
    {},
    equalFallback,
    'INR',
  );
  assert.equal(
    untouched.reduce((acc, s) => acc + s.amountMinor, 0),
    10000,
  );
  assert.deepEqual(untouched, [
    { memberId: 'aman', amountMinor: 3334 },
    { memberId: 'riya', amountMinor: 3333 },
    { memberId: 'karan', amountMinor: 3333 },
  ]);

  const edited = resolveExactSplitShares(
    ['aman', 'riya'],
    { aman: '60', riya: '40' },
    computeEqualSplitShares(10000, ['aman', 'riya']),
    'INR',
  );
  assert.deepEqual(edited, [
    { memberId: 'aman', amountMinor: 6000 },
    { memberId: 'riya', amountMinor: 4000 },
  ]);
});

test('simplifyDebts cancels exact offsetting pairs first to minimize transfer count', () => {
  // Creditors: A (+100), B (+50); Debtors: C (-100), D (-50)
  // Exact-pair cancellation yields 2 transfers (C->A 100, D->B 50)
  // Even with asymmetric ordering: A (+70), B (+30), C (-50), D (-30), E (-20)
  // Exact match D (-30) -> B (+30) yields 3 transfers instead of 4.
  const transfers = simplifyDebts([
    { memberId: 'a', displayName: 'A', role: 'admin', status: 'active', paidMinor: 7000, consumedMinor: 0, settledPaidMinor: 0, settledReceivedMinor: 0, netMinor: 7000 },
    { memberId: 'b', displayName: 'B', role: 'member', status: 'active', paidMinor: 3000, consumedMinor: 0, settledPaidMinor: 0, settledReceivedMinor: 0, netMinor: 3000 },
    { memberId: 'c', displayName: 'C', role: 'member', status: 'active', paidMinor: 0, consumedMinor: 5000, settledPaidMinor: 0, settledReceivedMinor: 0, netMinor: -5000 },
    { memberId: 'd', displayName: 'D', role: 'member', status: 'active', paidMinor: 0, consumedMinor: 3000, settledPaidMinor: 0, settledReceivedMinor: 0, netMinor: -3000 },
    { memberId: 'e', displayName: 'E', role: 'member', status: 'active', paidMinor: 0, consumedMinor: 2000, settledPaidMinor: 0, settledReceivedMinor: 0, netMinor: -2000 },
  ]);
  assert.equal(transfers.length, 3);
  assert.ok(transfers.some((t) => t.fromMemberId === 'd' && t.toMemberId === 'b' && t.amountMinor === 3000));
  assert.equal(transfers.reduce((acc, t) => acc + t.amountMinor, 0), 10000);
});

test('retrospective admin edit of earlier expense updates late-joiner balance cleanly', () => {
  const members: TripMember[] = [
    aman,
    riya,
    { ...karan, status: 'active', leftAt: null },
    neha,
  ];
  // Initially Day-2 dinner (2400 INR) split only among Day-1 members (800 each)
  const beforeEdit: Expense = {
    id: 'e2',
    title: 'Jaipur Dinner',
    amountMinor: 240000,
    category: 'food',
    occurredAt: '2026-12-02T20:00:00.000Z',
    paidByMemberId: 'riya',
    splitType: 'equal',
    shares: computeEqualSplitShares(240000, ['aman', 'riya', 'karan']),
    isFixedAdvance: false,
    adminOverrideMemberIds: [],
    createdByUid: 'u_riya',
    createdAt: '2026-12-02T20:00:00.000Z',
  };
  // Admin edits expense retrospectively to include late joiner Neha via override
  const afterEdit: Expense = {
    ...beforeEdit,
    shares: computeEqualSplitShares(240000, ['aman', 'riya', 'karan', 'neha']),
    adminOverrideMemberIds: ['neha'],
  };
  const beforeAnalytics = buildTripAnalytics(members, [beforeEdit]);
  const afterAnalytics = buildTripAnalytics(members, [afterEdit]);

  assert.equal(beforeAnalytics.balances.find((b) => b.memberId === 'neha')!.consumedMinor, 0);
  assert.equal(afterAnalytics.balances.find((b) => b.memberId === 'neha')!.consumedMinor, 60000);
  assert.equal(afterAnalytics.balances.find((b) => b.memberId === 'neha')!.netMinor, -60000);
  assert.equal(
    afterAnalytics.balances.reduce((acc, b) => acc + b.netMinor, 0),
    0,
  );
});

test('left and removed members are strictly view-only in trip tabs and get Rejoin + Delete on dashboard', () => {
  const leftPerms = getTripMembershipPermissions({
    tripStatus: 'active',
    memberStatus: 'left',
    memberRole: 'admin',
    isCreator: false,
  });
  assert.equal(leftPerms.isActiveInTrip, false);
  assert.equal(leftPerms.isViewOnlyMember, true);
  assert.equal(leftPerms.canEditTripContent, false);
  assert.equal(leftPerms.isActiveAdmin, false);
  assert.equal(leftPerms.canRejoinOwnTrip, true);
  assert.equal(leftPerms.canDeleteOwnTripFromDashboard, true);

  const removedPerms = getTripMembershipPermissions({
    tripStatus: 'active',
    memberStatus: 'removed',
    memberRole: 'member',
    isCreator: false,
  });
  assert.equal(removedPerms.isActiveInTrip, false);
  assert.equal(removedPerms.isViewOnlyMember, true);
  assert.equal(removedPerms.canEditTripContent, false);
  assert.equal(removedPerms.isActiveAdmin, false);
  assert.equal(removedPerms.canRejoinOwnTrip, true);
  assert.equal(removedPerms.canDeleteOwnTripFromDashboard, true);

  const closedLeftPerms = getTripMembershipPermissions({
    tripStatus: 'closed',
    memberStatus: 'left',
    memberRole: 'member',
    isCreator: false,
  });
  assert.equal(closedLeftPerms.canRejoinOwnTrip, false);
  assert.equal(closedLeftPerms.canDeleteOwnTripFromDashboard, true);
});

test('admin can promote and remove active members, cannot make left/removed members admin, and can never rejoin them', () => {
  const activeControls = getAdminTargetMemberControls({
    isActorActiveAdmin: true,
    isTripEditable: true,
    actorUid: 'u_aman',
    tripCreatorUid: 'u_aman',
    target: { uid: 'u_riya', status: 'active' },
  });
  assert.equal(activeControls.canChangeRole, true);
  assert.equal(activeControls.canRemove, true);
  assert.equal(activeControls.canAdminRejoin, false);

  const leftControls = getAdminTargetMemberControls({
    isActorActiveAdmin: true,
    isTripEditable: true,
    actorUid: 'u_aman',
    tripCreatorUid: 'u_aman',
    target: { uid: 'u_karan', status: 'left' },
  });
  assert.equal(leftControls.canChangeRole, false);
  assert.equal(leftControls.canRemove, false);
  assert.equal(leftControls.canAdminRejoin, false);

  const removedControls = getAdminTargetMemberControls({
    isActorActiveAdmin: true,
    isTripEditable: true,
    actorUid: 'u_aman',
    tripCreatorUid: 'u_aman',
    target: { uid: 'u_karan', status: 'removed' },
  });
  assert.equal(removedControls.canChangeRole, false);
  assert.equal(removedControls.canRemove, false);
  assert.equal(removedControls.canAdminRejoin, false);

  const creatorControls = getAdminTargetMemberControls({
    isActorActiveAdmin: true,
    isTripEditable: true,
    actorUid: 'u_riya',
    tripCreatorUid: 'u_aman',
    target: { uid: 'u_aman', status: 'active' },
  });
  assert.equal(creatorControls.canChangeRole, false);
  assert.equal(creatorControls.canRemove, false);
});

test('getUserMembershipStatusForTrip resolves left/removed status from trip arrays and live member doc', () => {
  assert.equal(
    getUserMembershipStatusForTrip({ leftUids: ['u1'], removedUids: [] }, 'u1'),
    'left',
  );
  assert.equal(
    getUserMembershipStatusForTrip({ leftUids: [], removedUids: ['u2'] }, 'u2'),
    'removed',
  );
  assert.equal(
    getUserMembershipStatusForTrip({ leftUids: [], removedUids: [] }, 'u3'),
    'active',
  );
  assert.equal(
    getUserMembershipStatusForTrip({ leftUids: [], removedUids: [] }, 'u3', { status: 'left' }),
    'left',
  );
});


