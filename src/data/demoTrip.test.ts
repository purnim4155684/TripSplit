import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialDemoWorkspace,
  DEMO_STORAGE_KEY,
  DEMO_USER_UID,
  loadDemoWorkspace,
  saveDemoWorkspace,
} from './demoTrip';
import { buildTripAnalytics } from '../utils/finance';

test('default demo workspace has valid referential integrity, sequential stops, and balanced splits', () => {
  const workspace = createInitialDemoWorkspace();
  assert.ok(workspace.bundles.length >= 1);
  assert.equal(workspace.selectedTripId, workspace.bundles[0].trip.id);

  for (const bundle of workspace.bundles) {
    const memberIds = new Set(bundle.members.map((m) => m.id));
    assert.ok(bundle.members.some((m) => m.uid === DEMO_USER_UID));

    // Verify stop sequence and endpoint types
    assert.ok(bundle.stops.length >= 2);
    assert.equal(bundle.stops[0].type, 'origin');
    assert.equal(bundle.stops[bundle.stops.length - 1].type, 'destination');
    bundle.stops.forEach((stop, idx) => {
      assert.equal(stop.order, idx);
    });

    // Verify every expense references valid members and sums exactly to amountMinor
    for (const exp of bundle.expenses) {
      assert.ok(memberIds.has(exp.paidByMemberId), `Unknown payer ${exp.paidByMemberId}`);
      const shareSum = exp.shares.reduce((acc, s) => acc + s.amountMinor, 0);
      assert.equal(shareSum, exp.amountMinor, `Shares mismatch for "${exp.title}"`);
      for (const share of exp.shares) {
        assert.ok(memberIds.has(share.memberId), `Unknown share member ${share.memberId}`);
      }
    }

    // Verify zero-sum financial conservation across all members
    const analytics = buildTripAnalytics(bundle.members, bundle.expenses, bundle.settlements);
    const totalNet = analytics.balances.reduce((acc, b) => acc + b.netMinor, 0);
    assert.equal(totalNet, 0);
  }
});

test('loadDemoWorkspace and saveDemoWorkspace roundtrip cleanly and recover from corrupted storage', () => {
  const store = new Map<string, string>();
  const origWindow = (globalThis as { window?: unknown }).window;

  (globalThis as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
  };

  try {
    // Empty storage returns default workspace
    const initial = loadDemoWorkspace();
    assert.equal(initial.bundles.length, 1);

    // Save & reload preserves edits
    const modified = {
      ...initial,
      bundles: [
        {
          ...initial.bundles[0],
          trip: { ...initial.bundles[0].trip, name: 'Custom Saved Trip' },
        },
      ],
    };
    saveDemoWorkspace(modified);
    const reloaded = loadDemoWorkspace();
    assert.equal(reloaded.bundles[0].trip.name, 'Custom Saved Trip');

    // Corrupted JSON falls back cleanly to default workspace
    store.set(DEMO_STORAGE_KEY, '{corrupted-json');
    const recovered = loadDemoWorkspace();
    assert.equal(recovered.bundles[0].trip.name, 'Rajasthan Winter Circuit');
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});
