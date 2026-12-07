import { useState } from 'react';
import {
  ArrowRight,
  Compass,
  Copy,
  Check,
  KeyRound,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { Trip } from '../types/trip';

interface DashboardUser {
  uid: string;
  displayName: string | null;
  email: string | null;
}

interface UserDashboardViewProps {
  user: DashboardUser;
  trips: Trip[];
  selectedTripId: string | null;
  isDemoMode?: boolean;
  onSelectTrip: (tripId: string, openItinerary?: boolean) => void;
  onOpenCreateTrip: () => void;
  onOpenJoinTrip: () => void;
  onSeedStarterTrip: () => Promise<void>;
  onResetDemo?: () => void;
}

export function UserDashboardView({
  user,
  trips,
  selectedTripId,
  isDemoMode = false,
  onSelectTrip,
  onOpenCreateTrip,
  onOpenJoinTrip,
  onSeedStarterTrip,
  onResetDemo,
}: UserDashboardViewProps) {
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeCount = trips.filter((t) => t.status === 'active').length;
  const closedCount = trips.filter((t) => t.status === 'closed').length;
  const ownedCount = trips.filter((t) => t.createdBy === user.uid).length;

  async function handleSeed() {
    setSeeding(true);
    setSeedError(null);
    try {
      await onSeedStarterTrip();
    } catch (err) {
      setSeedError(err instanceof Error ? err.message : 'Unable to create starter trip.');
    } finally {
      setSeeding(false);
    }
  }

  function handleCopyLink(trip: Trip) {
    const url = `${window.location.origin}/?join=${trip.joinCode}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedId(trip.id);
      setTimeout(() => setCopiedId(null), 2000);
    });
  }

  return (
    <section className="space-y-6" aria-label="Personal trip dashboard">
      {/* Personal Welcome & Actions */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#57534E]">
            {isDemoMode
              ? 'Interactive Demo Workspace · Pre-filled Rajasthan Trip (local persistence)'
              : `Personal Workspace · ${user.email ?? user.uid}`}
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#18181B]">
            Welcome{isDemoMode ? '' : ' back'}, {user.displayName?.split(' ')[0] ?? 'Traveler'}
          </h2>
          <p className="text-sm text-[#57534E]">
            {isDemoMode
              ? 'Explore multi-stop route editing, late-joiner expense splits, live balances, and settlement analytics. Sign in with Google anytime for real-time multi-user cloud sync.'
              : 'Every trip below is synced privately to your account and your invited group members.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCreateTrip}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors whitespace-nowrap min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Create New Trip</span>
          </button>
          <button
            type="button"
            onClick={onOpenJoinTrip}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] transition-colors whitespace-nowrap min-h-[40px]"
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Join via Code</span>
          </button>
          {isDemoMode && onResetDemo ? (
            <button
              type="button"
              onClick={onResetDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] transition-colors whitespace-nowrap min-h-[40px]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Demo Data</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSeed}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1D4ED8] border border-[#1D4ED8]/40 rounded-lg hover:bg-[#1D4ED8]/5 transition-colors whitespace-nowrap min-h-[40px] disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{seeding ? 'Saving to Database...' : 'Save Sample Trip to My Account'}</span>
            </button>
          )}
        </div>
      </div>

      {seedError && (
        <div role="alert" className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]">
          {seedError}
        </div>
      )}

      {/* Personal Account KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <div className="text-xs text-[#57534E]">Your Trips</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-[#18181B]">
            {trips.length}
          </div>
        </div>
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <div className="text-xs text-[#57534E]">Active Ledgers</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-[#15803D]">
            {activeCount}
          </div>
        </div>
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <div className="text-xs text-[#57534E]">Settled &amp; Closed</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-[#57534E]">
            {closedCount}
          </div>
        </div>
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <div className="text-xs text-[#57534E]">Created by You</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-[#1D4ED8]">
            {ownedCount}
          </div>
        </div>
      </div>

      {/* User's Trips List */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#18181B]">Your Collaborative Trips</h3>
            <p className="text-xs text-[#57534E]">
              Select any trip to manage its itinerary, expenses, balances, and settlement
            </p>
          </div>
        </div>

          {trips.length === 0 ? (
            <div className="p-10 text-center space-y-4">
              <Compass className="w-8 h-8 text-[#1D4ED8] mx-auto" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#18181B]">
                  No trips in your account yet
                </p>
                <p className="text-xs text-[#57534E] max-w-md mx-auto">
                  Create a brand-new trip, join an existing group using an invite code, or save a pre-populated Rajasthan starter trip directly into your Firestore database.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={onOpenCreateTrip}
                  className="px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A]"
                >
                  Create New Trip
                </button>
                <button
                  type="button"
                  onClick={handleSeed}
                  disabled={seeding}
                  className="px-4 py-2 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6]"
                >
                  {seeding ? 'Saving...' : 'Save Sample Trip to My Account'}
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E2DC]">
              {trips.map((t) => {
                const isSelected = t.id === selectedTripId;
                return (
                  <div
                    key={t.id}
                    className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                      isSelected ? 'bg-[#FAF9F6]' : 'bg-white'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
                        <span className={t.status === 'active' ? 'text-[#15803D] font-medium' : 'text-[#57534E] font-medium'}>
                          {t.status === 'active' ? 'Active' : 'Closed'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {t.startDate} to {t.endDate}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{t.baseCurrency}</span>
                        {t.createdBy === user.uid && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#1D4ED8] font-medium">Admin</span>
                          </>
                        )}
                      </div>

                      <h4 className="text-base font-semibold text-[#18181B] truncate">
                        {t.name}
                      </h4>

                      <p className="text-xs text-[#57534E]">
                        {t.origin} → {t.destination}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyLink(t)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] min-h-[36px]"
                      >
                        {copiedId === t.id ? (
                          <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{t.joinCode}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectTrip(t.id, true)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg min-h-[36px] transition-colors ${
                          isSelected
                            ? 'bg-[#18181B] text-white'
                            : 'bg-[#1D4ED8] text-white hover:bg-[#1E3A8A]'
                        }`}
                      >
                        <span>{isSelected ? 'Open Workspace' : 'Select & Open'}</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
      </div>
    </section>
  );
}
