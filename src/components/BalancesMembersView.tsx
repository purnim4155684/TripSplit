import { useState } from 'react';
import { Shield, Trash2 } from 'lucide-react';
import type {
  CurrencyCode,
  MemberBalance,
  MemberRole,
  TripMember,
} from '../types/trip';
import { formatMoneyPrecise, getAdminTargetMemberControls } from '../utils/finance';

interface BalancesMembersViewProps {
  currency: CurrencyCode;
  members: TripMember[];
  balances: MemberBalance[];
  currentUid: string;
  isEditable: boolean;
  isCurrentUserAdmin: boolean;
  tripCreatorUid: string;
  onUpdateMember: (
    memberId: string,
    patch: Partial<Pick<TripMember, 'role' | 'joinedAt'>>,
  ) => Promise<void> | void;
  onRemoveMember: (member: TripMember) => Promise<void> | void;
}

export function BalancesMembersView({
  currency,
  members,
  balances,
  currentUid,
  isEditable,
  isCurrentUserAdmin,
  tripCreatorUid,
  onUpdateMember,
  onRemoveMember,
}: BalancesMembersViewProps) {
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const memberById: Record<string, TripMember> = {};
  for (const m of members) memberById[m.id] = m;

  async function handleConfirmRemove(member: TripMember) {
    setError(null);
    setRemovingId(member.id);
    try {
      await onRemoveMember(member);
      setConfirmRemoveId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    } finally {
      setRemovingId(null);
    }
  }

  async function handleToggleRole(member: TripMember) {
    if (member.status !== 'active') return;
    const nextRole: MemberRole = member.role === 'admin' ? 'member' : 'admin';
    await onUpdateMember(member.id, { role: nextRole });
  }

  return (
    <section className="space-y-6" aria-label="Member balances and trip roster">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#18181B]">
            Running Balances &amp; Group Roster
          </h2>
          <p className="text-sm text-[#57534E]">
            Live net position per traveler accounting for join timestamps, departures, and exact shares. New members join exclusively via the trip invite code.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]"
        >
          {error}
        </div>
      )}

      {/* Running Balance Ledger Table */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
        <div className="hidden md:grid md:grid-cols-12 gap-3 px-5 py-3 bg-[#FAF9F6] border-b border-[#E5E2DC] text-xs font-medium text-[#57534E]">
          <div className="col-span-3">Traveler &amp; Window</div>
          <div className="col-span-2 text-right">Paid Upfront</div>
          <div className="col-span-2 text-right">Actual Share</div>
          <div className="col-span-2 text-right">Net Position</div>
          <div className="col-span-3 text-right">Controls</div>
        </div>

        <div className="divide-y divide-[#E5E2DC]">
          {balances.map((bal) => {
            const member = memberById[bal.memberId];
            if (!member) return null;
            const isCreator = member.uid === tripCreatorUid;
            const controls = getAdminTargetMemberControls({
              isActorActiveAdmin: isCurrentUserAdmin,
              isTripEditable: isEditable,
              actorUid: currentUid,
              tripCreatorUid,
              target: member,
            });
            const statusLabel =
              bal.netMinor > 0
                ? 'Is owed'
                : bal.netMinor < 0
                  ? 'Owes'
                  : 'Settled';
            const statusColor =
              bal.netMinor > 0
                ? 'text-[#15803D]'
                : bal.netMinor < 0
                  ? 'text-[#B91C1C]'
                  : 'text-[#57534E]';

            return (
              <div
                key={member.id}
                className="p-4 sm:px-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
              >
                <div className="md:col-span-3 space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-[#18181B]">
                      {member.displayName}
                    </span>
                    <span className="text-xs text-[#57534E]">
                      · {member.role === 'admin' ? 'Admin' : 'Member'}
                    </span>
                    {member.status === 'left' && (
                      <span className="text-xs text-[#B91C1C] font-medium">
                        · Left early
                      </span>
                    )}
                    {member.status === 'removed' && (
                      <span className="text-xs text-[#B91C1C] font-medium">
                        · Removed
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#57534E] font-mono tabular-nums">
                    Joined {member.joinedAt.slice(0, 10)}
                    {member.leftAt ? ` · Exited ${member.leftAt.slice(0, 10)}` : ''}
                  </p>
                  {(bal.settledPaidMinor > 0 || bal.settledReceivedMinor > 0) && (
                    <p className="text-[11px] font-mono tabular-nums text-[#1D4ED8]">
                      En-route:{' '}
                      {bal.settledPaidMinor > 0
                        ? `+${formatMoneyPrecise(bal.settledPaidMinor, currency)} paid`
                        : ''}
                      {bal.settledPaidMinor > 0 && bal.settledReceivedMinor > 0 ? ' · ' : ''}
                      {bal.settledReceivedMinor > 0
                        ? `-${formatMoneyPrecise(bal.settledReceivedMinor, currency)} received`
                        : ''}
                    </p>
                  )}
                </div>

                <div className="md:col-span-2 flex md:block justify-between items-center md:text-right">
                  <span className="text-xs text-[#57534E] md:hidden">Paid Upfront</span>
                  <span className="text-sm font-mono tabular-nums text-[#18181B]">
                    {formatMoneyPrecise(bal.paidMinor, currency)}
                  </span>
                </div>

                <div className="md:col-span-2 flex md:block justify-between items-center md:text-right">
                  <span className="text-xs text-[#57534E] md:hidden">Actual Share</span>
                  <span className="text-sm font-mono tabular-nums text-[#18181B]">
                    {formatMoneyPrecise(bal.consumedMinor, currency)}
                  </span>
                </div>

                <div className="md:col-span-2 flex md:block justify-between items-center md:text-right">
                  <span className="text-xs text-[#57534E] md:hidden">Net Position</span>
                  <div>
                    <div className={`text-sm font-mono tabular-nums font-semibold ${statusColor}`}>
                      {bal.netMinor > 0 ? '+' : ''}
                      {formatMoneyPrecise(bal.netMinor, currency)}
                    </div>
                    <div className={`text-[11px] font-medium ${statusColor}`}>
                      {statusLabel}
                    </div>
                  </div>
                </div>

                <div className="md:col-span-3 flex flex-wrap md:justify-end items-center gap-1.5">
                  {controls.canChangeRole || controls.canRemove ? (
                    <>
                      {controls.canChangeRole && (
                        <button
                          type="button"
                          onClick={() => handleToggleRole(member)}
                          title={member.role === 'admin' ? 'Demote to Member' : 'Promote to Admin'}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] whitespace-nowrap min-h-[34px]"
                        >
                          <Shield className="w-3 h-3 text-[#1D4ED8]" aria-hidden="true" />
                          <span>{member.role === 'admin' ? 'Make Member' : 'Make Admin'}</span>
                        </button>
                      )}

                      {controls.canRemove && (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(member.id)}
                          title="Remove active member from trip"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] border border-[#B91C1C]/35 rounded-lg hover:bg-[#B91C1C]/5 whitespace-nowrap min-h-[34px]"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-[#57534E]">
                      {isCreator
                        ? 'Trip Creator'
                        : member.status === 'left'
                          ? 'Left trip'
                          : member.status === 'removed'
                            ? 'Removed by admin'
                            : 'View only'}
                    </span>
                  )}
                </div>

                {confirmRemoveId === member.id && (
                  <div className="md:col-span-12 mt-2 p-3.5 bg-[#FAF9F6] border border-[#B91C1C]/30 rounded-lg flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-[#18181B]">
                      Remove <strong>{member.displayName}</strong> from the active trip? Their itinerary and expenses will become view-only while they remain visible in the trip ledger.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg bg-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={removingId === member.id}
                        onClick={() => handleConfirmRemove(member)}
                        className="px-3.5 py-1.5 text-xs font-medium bg-[#B91C1C] text-white rounded-lg hover:bg-[#991B1B] disabled:opacity-60"
                      >
                        {removingId === member.id ? 'Removing...' : 'Confirm Remove'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
