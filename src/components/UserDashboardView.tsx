import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Copy,
  Check,
  Eye,
  KeyRound,
  Plus,
  RotateCcw,
  Trash2,
  UserCog,
} from 'lucide-react';
import type { MemberStatus, Trip, UserProfile } from '../types/trip';
import { getUserMembershipStatusForTrip } from '../utils/finance';
import { getProfileCompletionStatus } from '../utils/account';

interface DashboardUser {
  uid: string;
  displayName: string | null;
  email: string | null;
}

interface UserDashboardViewProps {
  user: DashboardUser;
  userProfile?: UserProfile | null;
  trips: Trip[];
  selectedTripId: string | null;
  memberStatusByTripId: Record<string, MemberStatus>;
  isDemoMode?: boolean;
  onSelectTrip: (tripId: string, openItinerary?: boolean) => void;
  onOpenCreateTrip: () => void;
  onOpenJoinTrip: () => void;
  onOpenMyAccount: () => void;
  onRejoinTrip: (tripId: string) => Promise<void> | void;
  onDeleteTripFromDashboard: (tripId: string) => Promise<void> | void;
}

export function UserDashboardView({
  user,
  userProfile,
  trips,
  selectedTripId,
  memberStatusByTripId,
  isDemoMode = false,
  onSelectTrip,
  onOpenCreateTrip,
  onOpenJoinTrip,
  onOpenMyAccount,
  onRejoinTrip,
  onDeleteTripFromDashboard,
}: UserDashboardViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rejoiningTripId, setRejoiningTripId] = useState<string | null>(null);
  const [confirmDeleteTripId, setConfirmDeleteTripId] = useState<string | null>(null);
  const [deletingTripId, setDeletingTripId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const activeCount = trips.filter((t) => t.status === 'active').length;
  const closedCount = trips.filter((t) => t.status === 'closed').length;
  const ownedCount = trips.filter((t) => t.createdBy === user.uid).length;
  const completion = getProfileCompletionStatus(userProfile);

  async function handleRejoin(tripId: string) {
    setRowError(null);
    setRejoiningTripId(tripId);
    try {
      await onRejoinTrip(tripId);
      setConfirmDeleteTripId(null);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Unable to rejoin trip.');
    } finally {
      setRejoiningTripId(null);
    }
  }

  async function handleConfirmDelete(tripId: string) {
    setRowError(null);
    setDeletingTripId(tripId);
    try {
      await onDeleteTripFromDashboard(tripId);
      setConfirmDeleteTripId(null);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Unable to delete trip from dashboard.');
    } finally {
      setDeletingTripId(null);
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
      {/* Missing Contact / Payment Details Reminder Banner */}
      {completion.needsUpdate && (
        <div
          role="status"
          className="p-4 sm:p-5 bg-[#FEF3C7]/70 border border-[#D97706]/45 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-[#92400E]">
                Update your contact &amp; payment details
              </h3>
              <p className="text-xs text-[#92400E]/90">
                Your {completion.missingLabels.join(' and ')} {completion.missingLabels.length === 1 ? 'is' : 'are'} not updated yet. Update them in <strong>My Account</strong> so your trip group can reach you and settle balances smoothly.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenMyAccount}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#18181B] text-white rounded-lg hover:bg-[#27272A] transition-colors whitespace-nowrap min-h-[38px] shrink-0"
          >
            <UserCog className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Update in My Account</span>
          </button>
        </div>
      )}

      {/* Personal Welcome & Actions */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#57534E]">
            {isDemoMode
              ? 'Interactive Workspace · Local Preview'
              : `Personal Workspace · ${user.email ?? user.uid}`}
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#18181B]">
            Welcome{isDemoMode ? '' : ' back'}, {user.displayName?.split(' ')[0] ?? 'Traveler'}
          </h2>
          <p className="text-sm text-[#57534E]">
            Every trip below is synced privately to your account and your invited group members.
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
        </div>
      </div>

      {rowError && (
        <div role="alert" className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]">
          {rowError}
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
                Create a brand-new trip or join an existing travel group using their invite code.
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
                onClick={onOpenJoinTrip}
                className="px-4 py-2 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6]"
              >
                Join via Code
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[#E5E2DC]">
            {trips.map((t) => {
              const isSelected = t.id === selectedTripId;
              const myStatus =
                memberStatusByTripId[t.id] ?? getUserMembershipStatusForTrip(t, user.uid);
              const isLeftOrRemoved = myStatus === 'left' || myStatus === 'removed';
              const isConfirmingDelete = confirmDeleteTripId === t.id;
              const isRejoining = rejoiningTripId === t.id;
              const isDeleting = deletingTripId === t.id;

              return (
                <div
                  key={t.id}
                  className={`p-5 space-y-3 transition-colors ${
                    isSelected ? 'bg-[#FAF9F6]' : 'bg-white'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
                        <span
                          className={
                            t.status === 'active'
                              ? 'text-[#15803D] font-medium'
                              : 'text-[#57534E] font-medium'
                          }
                        >
                          {t.status === 'active' ? 'Active' : 'Closed'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {t.startDate} to {t.endDate}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{t.baseCurrency}</span>
                        {t.createdBy === user.uid && !isLeftOrRemoved && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#1D4ED8] font-medium">Admin</span>
                          </>
                        )}
                        {myStatus === 'left' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#B91C1C] font-medium">Left trip · View only</span>
                          </>
                        )}
                        {myStatus === 'removed' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#B91C1C] font-medium">Removed by admin · View only</span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <h4 className="text-base font-semibold text-[#18181B] truncate">
                          {t.name}
                        </h4>

                        {isLeftOrRemoved && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={t.status !== 'active' || isRejoining || isDeleting}
                              onClick={() => handleRejoin(t.id)}
                              title={
                                t.status !== 'active'
                                  ? 'Cannot rejoin a closed trip'
                                  : 'Rejoin this trip as an active member'
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#15803D] border border-[#15803D]/40 bg-white rounded-lg hover:bg-[#15803D]/5 whitespace-nowrap min-h-[32px] disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{isRejoining ? 'Rejoining...' : 'Rejoin Trip'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={isRejoining || isDeleting}
                              onClick={() =>
                                setConfirmDeleteTripId(isConfirmingDelete ? null : t.id)
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#B91C1C] border border-[#B91C1C]/35 bg-white rounded-lg hover:bg-[#B91C1C]/5 whitespace-nowrap min-h-[32px] disabled:opacity-45"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Delete Trip</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <p className="text-xs text-[#57534E]">
                        {t.origin} → {t.destination}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isLeftOrRemoved && (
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
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectTrip(t.id, true)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg min-h-[36px] transition-colors ${
                          isLeftOrRemoved
                            ? 'text-[#18181B] bg-white border border-[#E5E2DC] hover:border-[#18181B]'
                            : isSelected
                              ? 'bg-[#18181B] text-white'
                              : 'bg-[#1D4ED8] text-white hover:bg-[#1E3A8A]'
                        }`}
                      >
                        {isLeftOrRemoved ? (
                          <>
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>View Only</span>
                          </>
                        ) : (
                          <>
                            <span>{isSelected ? 'Open Workspace' : 'Select & Open'}</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {isConfirmingDelete && (
                    <div className="p-3.5 bg-[#FAF9F6] border border-[#B91C1C]/30 rounded-lg flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-[#18181B]">
                        Permanently delete <strong>{t.name}</strong> from your dashboard? You will still remain visible in other members&apos; trip records and balances.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTripId(null)}
                          className="px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg bg-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => handleConfirmDelete(t.id)}
                          className="px-3.5 py-1.5 text-xs font-medium bg-[#B91C1C] text-white rounded-lg hover:bg-[#991B1B] disabled:opacity-60"
                        >
                          {isDeleting ? 'Deleting...' : 'Confirm Delete Forever'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
