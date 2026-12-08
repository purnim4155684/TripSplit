import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeId,
  makeJoinCode,
  parseExpenseDoc,
  parseMemberDoc,
  parseSettlementDoc,
  parseStopDoc,
  parseTripDoc,
  parseTripLogDoc,
  parseUserActivityDoc,
  parseUserProfileDoc,
  sortExpensesNewestFirst,
  sortMembersByJoinedAt,
  sortSettlementsNewestFirst,
  sortStopsByOrder,
  sortTripsNewestFirst,
  toIsoString,
} from './firestoreMappers';

test('toIsoString normalizes Timestamp-like objects, Dates, ISO strings, and fallbacks', () => {
  const fixed = new Date('2026-12-01T10:30:00.000Z');
  assert.equal(toIsoString({ toDate: () => fixed }), '2026-12-01T10:30:00.000Z');
  assert.equal(toIsoString(fixed), '2026-12-01T10:30:00.000Z');
  assert.equal(toIsoString('2026-12-02T00:00:00Z'), '2026-12-02T00:00:00Z');
  assert.equal(toIsoString(null, '2026-01-01T00:00:00Z'), '2026-01-01T00:00:00Z');
});

test('makeId and makeJoinCode follow expected prefixes and character sets', () => {
  const id = makeId('exp');
  assert.match(id, /^exp_[a-zA-Z0-9]{6,20}$/);

  for (let i = 0; i < 10; i += 1) {
    const code = makeJoinCode();
    assert.match(code, /^TRP[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);
  }
});

test('parseUserProfileDoc validates 10-digit phone and applies safe defaults', () => {
  const valid = parseUserProfileDoc('u1', {
    displayName: 'Riya Sharma',
    email: 'riya@example.com',
    phone: '9876543210',
    phoneVerified: true,
    emergencyContact: '+91 9000011111',
    paymentHandle: 'riya@upi',
    hasPassword: true,
    authProviders: ['password'],
    onboardingCompleted: true,
    tripIds: ['t1', 't2'],
    deletedTripIds: ['t3'],
    updatedAt: '2026-12-05T10:00:00Z',
  });
  assert.equal(valid.uid, 'u1');
  assert.equal(valid.phone, '9876543210');
  assert.deepEqual(valid.tripIds, ['t1', 't2']);

  const malformed = parseUserProfileDoc('u2', {
    phone: '123-invalid',
    authProviders: 'not-an-array',
    tripIds: null,
  });
  assert.equal(malformed.displayName, 'Traveler');
  assert.equal(malformed.phone, null);
  assert.deepEqual(malformed.authProviders, []);
  assert.deepEqual(malformed.tripIds, []);
  assert.deepEqual(malformed.deletedTripIds, []);
});

test('parseTripDoc, parseMemberDoc, parseStopDoc, parseExpenseDoc, parseSettlementDoc, parseTripLogDoc, and parseUserActivityDoc map fields defensively', () => {
  const trip = parseTripDoc('trip_1', {
    name: 'Goa Weekend',
    origin: 'Mumbai',
    destination: 'Goa',
    startDate: '2026-12-10',
    endDate: '2026-12-14',
    baseCurrency: 'INR',
    status: 'active',
    joinCode: 'TRP99881',
    createdBy: 'u1',
    createdAt: '2026-12-01T00:00:00Z',
    leftUids: ['u3'],
    removedUids: ['u4'],
  });
  assert.equal(trip.id, 'trip_1');
  assert.deepEqual(trip.leftUids, ['u3']);
  assert.deepEqual(trip.removedUids, ['u4']);

  const member = parseMemberDoc('m1', { displayName: 'Aman', role: 'admin', joinedAt: '2026-12-01T00:00:00Z' });
  assert.equal(member.uid, 'm1');
  assert.equal(member.status, 'active');
  assert.equal(member.leftAt, null);

  const stop = parseStopDoc('s1', { name: 'Jaipur', order: '2', lat: 26.91, lng: 75.78 });
  assert.equal(stop.order, 2);
  assert.equal(stop.type, 'stop');
  assert.equal(stop.lat, 26.91);

  const expense = parseExpenseDoc('e1', {
    title: 'Dinner',
    amountMinor: 240000,
    category: 'food',
    occurredAt: '2026-12-02T20:00:00Z',
    paidByMemberId: 'm1',
    shares: [{ memberId: 'm1', amountMinor: 240000 }],
    adminOverrideMemberIds: ['m2'],
    createdAt: '2026-12-02T20:05:00Z',
  });
  assert.equal(expense.amountMinor, 240000);
  assert.equal(expense.splitType, 'equal');
  assert.deepEqual(expense.adminOverrideMemberIds, ['m2']);

  const settlement = parseSettlementDoc('st1', {
    fromMemberId: 'm2',
    toMemberId: 'm1',
    amountMinor: 50000,
    occurredAt: '2026-12-03T12:00:00Z',
    createdAt: '2026-12-03T12:01:00Z',
  });
  assert.equal(settlement.notes, null);
  assert.equal(settlement.amountMinor, 50000);

  const log = parseTripLogDoc('l1', { summary: 'Added stop', createdAt: '2026-12-03T12:00:00Z' });
  assert.equal(log.action, 'trip_created');
  assert.equal(log.actorName, 'Traveler');

  const act = parseUserActivityDoc('a1', { summary: 'Joined trip', tripId: 'trip_1', createdAt: '2026-12-03T12:00:00Z' });
  assert.equal(act.tripId, 'trip_1');
  assert.equal(act.action, 'profile_updated');
});

test('deterministic sorters return new sorted arrays without mutating inputs', () => {
  const stops = [
    parseStopDoc('s3', { name: 'Udaipur', order: 2 }),
    parseStopDoc('s1', { name: 'Delhi', order: 0 }),
    parseStopDoc('s2', { name: 'Jaipur', order: 1 }),
  ];
  const sortedStops = sortStopsByOrder(stops);
  assert.deepEqual(
    sortedStops.map((s) => s.name),
    ['Delhi', 'Jaipur', 'Udaipur'],
  );
  assert.equal(stops[0].name, 'Udaipur');

  const expenses = [
    parseExpenseDoc('e1', { occurredAt: '2026-12-01T08:00:00Z' }),
    parseExpenseDoc('e3', { occurredAt: '2026-12-05T18:00:00Z' }),
    parseExpenseDoc('e2', { occurredAt: '2026-12-03T12:00:00Z' }),
  ];
  assert.deepEqual(
    sortExpensesNewestFirst(expenses).map((e) => e.id),
    ['e3', 'e2', 'e1'],
  );

  const settlements = [
    parseSettlementDoc('st1', { occurredAt: '2026-12-01T08:00:00Z' }),
    parseSettlementDoc('st2', { occurredAt: '2026-12-06T09:00:00Z' }),
  ];
  assert.deepEqual(
    sortSettlementsNewestFirst(settlements).map((s) => s.id),
    ['st2', 'st1'],
  );

  const members = [
    parseMemberDoc('m2', { joinedAt: '2026-12-02T00:00:00Z' }),
    parseMemberDoc('m1', { joinedAt: '2026-12-01T00:00:00Z' }),
  ];
  assert.deepEqual(
    sortMembersByJoinedAt(members).map((m) => m.id),
    ['m1', 'm2'],
  );

  const trips = [
    parseTripDoc('t1', { createdAt: '2026-12-01T00:00:00Z' }),
    parseTripDoc('t2', { createdAt: '2026-12-05T00:00:00Z' }),
  ];
  assert.deepEqual(
    sortTripsNewestFirst(trips).map((t) => t.id),
    ['t2', 't1'],
  );
});
