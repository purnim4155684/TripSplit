import { useState } from 'react';
import {
  CreditCard,
  LogOut,
  Mail,
  Phone,
  Shield,
  ShieldAlert,
  Trash2,
  UserCog,
} from 'lucide-react';
import type {
  Expense,
  MemberRole,
  SettlementRecord,
  TripMember,
} from '../types/trip';
import { getAdminTargetMemberControls } from '../utils/finance';

interface MembersViewProps {
  members: TripMember[];
  expenses: Expense[];
  settlementRecords: SettlementRecord[];
  currentUid: string;
  currentUserEmail: string | null;
  isEditable: boolean;
  isCurrentUserAdmin: boolean;
  tripCreatorUid: string;
  onOpenMyAccount: () => void;
  onLeaveTrip: (memberId: string) => Promise<void> | void;
  onRemoveMember: (member: TripMember) => Promise<void> | void;
  onUpdateMemberRole: (
    memberId: string,
    nextRole: MemberRole,
  ) => Promise<void> | void;
}

export function MembersView({
  members,
  currentUid,
  currentUserEmail,
  isEditable,
  isCurrentUserAdmin,
  tripCreatorUid,
  onOpenMyAccount,
  onLeaveTrip,
  onRemoveMember,
  onUpdateMemberRole,
}: MembersViewProps) {
  const [confirmLeaveId, setConfirmLeaveId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function handleConfirmLeave(memberId: string) {
    setActionError(null);
    setLeaving(true);
    try {
      await onLeaveTrip(memberId);
      setConfirmLeaveId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to leave trip.');
    } finally {
      setLeaving(false);
    }
  }

  async function handleConfirmRemove(member: TripMember) {
    setActionError(null);
    setRemovingId(member.id);
    try {
      await onRemoveMember(member);
      setConfirmRemoveId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to remove member.');
    } finally {
      setRemovingId(null);
    }
  }

  const activeCount = members.filter((m) => m.status === 'active').length;

  return (
    <section className="space-y-6" aria-label="Trip members and contact directory">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#18181B]">
            Group Members &amp; Contact Details
          </h2>
          <p className="text-sm text-[#57534E]">
            {activeCount} active traveler{activeCount === 1 ? '' : 's'} · New members join exclusively via the trip invite code. Personal details can only be edited by each member in My Account.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenMyAccount}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] bg-white border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] transition-colors whitespace-nowrap min-h-[40px]"
        >
          <UserCog className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
          <span>Edit My Details in My Account</span>
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]"
        >
          {actionError}
        </div>
      )}

      {/* Member Directory Cards */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl divide-y divide-[#E5E2DC]">
        {members.map((member) => {
          const isSelf = member.uid === currentUid;
          const isCreator = member.uid === tripCreatorUid;
          const displayEmail = member.email || (isSelf ? currentUserEmail : null);
          const adminControls = getAdminTargetMemberControls({
            isActorActiveAdmin: isCurrentUserAdmin,
            isTripEditable: isEditable,
            actorUid: currentUid,
            tripCreatorUid,
            target: member,
          });

          return (
            <div key={member.id} className="p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-[#18181B]">
                      {member.displayName}
                    </h3>
                    {isSelf && (
                      <span className="text-xs font-medium text-[#1D4ED8]">
                        (You)
                      </span>
                    )}
                    <span className="text-xs text-[#57534E]">
                      · {member.role === 'admin' ? 'Admin' : 'Member'}
                      {isCreator ? ' · Creator' : ''}
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        member.status === 'active'
                          ? 'text-[#15803D]'
                          : 'text-[#B91C1C]'
                      }`}
                    >
                      ·{' '}
                      {member.status === 'active'
                        ? 'Active'
                        : member.status === 'removed'
                          ? 'Removed by admin'
                          : 'Left trip early'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 text-xs">
                    <div className="flex items-start gap-2 text-[#57534E] min-w-0">
                      <Mail className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#57534E]">Account Email</div>
                        <div className="font-mono text-[#18181B] truncate">
                          {displayEmail ?? 'Not linked'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 text-[#57534E] min-w-0">
                      <Phone className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#15803D]" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#57534E]">Phone</div>
                        <div className="font-mono text-[#18181B] truncate">
                          {member.phone || 'Not added'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 text-[#57534E] min-w-0">
                      <ShieldAlert className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#B45309]" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#57534E]">Emergency Contact</div>
                        <div className="text-[#18181B] truncate">
                          {member.emergencyContact || 'Not added'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 text-[#57534E] min-w-0">
                      <CreditCard className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#7C3AED]" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#57534E]">Payment / UPI Handle</div>
                        <div className="font-mono text-[#18181B] truncate">
                          {member.paymentHandle || 'Not added'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Member Self & Admin Controls (No Admin editing of personal details) */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isSelf && isEditable && member.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => setConfirmLeaveId(member.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B91C1C] border border-[#B91C1C]/35 rounded-lg hover:bg-[#B91C1C]/5 whitespace-nowrap min-h-[36px]"
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Leave Trip</span>
                    </button>
                  )}

                  {adminControls.canChangeRole && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMemberRole(
                          member.id,
                          member.role === 'admin' ? 'member' : 'admin',
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] whitespace-nowrap min-h-[36px]"
                    >
                      <Shield className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                      <span>{member.role === 'admin' ? 'Make Member' : 'Make Admin'}</span>
                    </button>
                  )}

                  {adminControls.canRemove && (
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveId(member.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] border border-[#B91C1C]/35 rounded-lg hover:bg-[#B91C1C]/5 whitespace-nowrap min-h-[36px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Leave Trip Inline Confirmation */}
              {confirmLeaveId === member.id && (
                <div className="p-3.5 bg-[#FAF9F6] border border-[#B91C1C]/30 rounded-lg flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[#18181B]">
                    Leave <strong>this trip</strong> before it ends? Future expenses will exclude you automatically, while existing shared splits stay intact for settlement.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmLeaveId(null)}
                      className="px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg"
                    >
                      Keep Active
                    </button>
                    <button
                      type="button"
                      disabled={leaving}
                      onClick={() => handleConfirmLeave(member.id)}
                      className="px-3.5 py-1.5 text-xs font-medium bg-[#B91C1C] text-white rounded-lg hover:bg-[#991B1B] disabled:opacity-60"
                    >
                      {leaving ? 'Leaving...' : 'Confirm Leave Trip'}
                    </button>
                  </div>
                </div>
              )}

              {/* Admin Remove Member Inline Confirmation */}
              {confirmRemoveId === member.id && (
                <div className="p-3.5 bg-[#FAF9F6] border border-[#B91C1C]/30 rounded-lg flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[#18181B]">
                    Remove <strong>{member.displayName}</strong> from the active trip? Their itinerary and expenses will become view-only, while they stay visible in the group ledger and can rejoin or delete the trip from their own dashboard.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveId(null)}
                      className="px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg"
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
    </section>
  );
}
