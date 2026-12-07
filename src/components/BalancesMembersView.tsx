import { useState, type FormEvent } from 'react';
import { Shield, UserCheck, UserMinus, UserPlus } from 'lucide-react';
import type {
  CurrencyCode,
  MemberBalance,
  MemberRole,
  TripMember,
} from '../types/trip';
import { formatMoneyPrecise } from '../utils/finance';

interface BalancesMembersViewProps {
  currency: CurrencyCode;
  members: TripMember[];
  balances: MemberBalance[];
  isEditable: boolean;
  isCurrentUserAdmin: boolean;
  tripCreatorUid: string;
  onAddMember: (input: {
    displayName: string;
    role: MemberRole;
    joinedAt: string;
  }) => Promise<void> | void;
  onUpdateMember: (
    memberId: string,
    patch: Partial<Pick<TripMember, 'role' | 'status' | 'leftAt' | 'joinedAt'>>,
  ) => Promise<void> | void;
}

export function BalancesMembersView({
  currency,
  members,
  balances,
  isEditable,
  isCurrentUserAdmin,
  tripCreatorUid,
  onAddMember,
  onUpdateMember,
}: BalancesMembersViewProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<MemberRole>('member');
  const [newJoinedAtLocal, setNewJoinedAtLocal] = useState(
    new Date().toISOString().slice(0, 16),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markingLeftMemberId, setMarkingLeftMemberId] = useState<string | null>(null);
  const [exitAtLocal, setExitAtLocal] = useState(new Date().toISOString().slice(0, 16));
  const [savingExit, setSavingExit] = useState(false);

  const memberById: Record<string, TripMember> = {};
  for (const m of members) memberById[m.id] = m;

  async function handleCreateMember(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) {
      setError('Enter a member name.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const parsed = new Date(newJoinedAtLocal);
      const joinedAtIso = Number.isNaN(parsed.getTime())
        ? new Date().toISOString()
        : parsed.toISOString();
      await onAddMember({
        displayName: newName.trim(),
        role: newRole,
        joinedAt: joinedAtIso,
      });
      setNewName('');
      setNewRole('member');
      setShowAddForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add member.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleLeft(member: TripMember) {
    if (member.status === 'active') {
      setMarkingLeftMemberId(member.id);
      setExitAtLocal(new Date().toISOString().slice(0, 16));
    } else {
      setMarkingLeftMemberId(null);
      await onUpdateMember(member.id, {
        status: 'active',
        leftAt: null,
      });
    }
  }

  async function handleConfirmMarkLeft(e: FormEvent, memberId: string) {
    e.preventDefault();
    setSavingExit(true);
    try {
      const parsed = new Date(exitAtLocal);
      const leftAtIso = Number.isNaN(parsed.getTime())
        ? new Date().toISOString()
        : parsed.toISOString();
      await onUpdateMember(memberId, {
        status: 'left',
        leftAt: leftAtIso,
      });
      setMarkingLeftMemberId(null);
    } finally {
      setSavingExit(false);
    }
  }

  async function handleToggleRole(member: TripMember) {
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
            Live net position per traveler accounting for join timestamps, departures, and exact shares.
          </p>
        </div>

        {isEditable && isCurrentUserAdmin && (
          <button
            type="button"
            onClick={() => {
              setNewJoinedAtLocal(new Date().toISOString().slice(0, 16));
              setShowAddForm((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors whitespace-nowrap min-h-[40px]"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showAddForm ? 'Close Form' : 'Add Member'}</span>
          </button>
        )}
      </div>

      {/* Add Member Form (Admin only) */}
      {showAddForm && isEditable && isCurrentUserAdmin && (
        <form
          onSubmit={handleCreateMember}
          className="bg-white border border-[#1D4ED8]/40 rounded-xl p-5 space-y-4"
        >
          <div className="border-b border-[#E5E2DC] pb-3">
            <h3 className="text-base font-semibold text-[#18181B]">Add Trip Member</h3>
            <p className="text-xs text-[#57534E]">
              Expenses dated before this join timestamp will automatically exclude the new member.
            </p>
          </div>

          {error && (
            <p className="text-xs font-medium text-[#B91C1C]" role="alert">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="mem-name" className="block text-xs font-medium text-[#57534E] mb-1">
                Display Name
              </label>
              <input
                id="mem-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Kabir Joshi"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="mem-role" className="block text-xs font-medium text-[#57534E] mb-1">
                Trip Role
              </label>
              <select
                id="mem-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as MemberRole)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="member">Trip Member</option>
                <option value="admin">Trip Admin</option>
              </select>
            </div>

            <div>
              <label htmlFor="mem-joined" className="block text-xs font-medium text-[#57534E] mb-1">
                Joined Date &amp; Time
              </label>
              <input
                id="mem-joined"
                type="datetime-local"
                required
                value={newJoinedAtLocal}
                onChange={(e) => setNewJoinedAtLocal(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {submitting ? 'Adding...' : 'Save Member'}
            </button>
          </div>
        </form>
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
                  {isEditable && isCurrentUserAdmin && !isCreator ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleToggleRole(member)}
                        title={member.role === 'admin' ? 'Demote to Member' : 'Promote to Admin'}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] whitespace-nowrap min-h-[34px]"
                      >
                        <Shield className="w-3 h-3 text-[#1D4ED8]" aria-hidden="true" />
                        <span>{member.role === 'admin' ? 'Make Member' : 'Make Admin'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleLeft(member)}
                        title={member.status === 'active' ? 'Mark member as exited from a specific date' : 'Reactivate member'}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] whitespace-nowrap min-h-[34px]"
                      >
                        {member.status === 'active' ? (
                          <>
                            <UserMinus className="w-3 h-3" aria-hidden="true" />
                            <span>Mark Left</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3 h-3 text-[#15803D]" aria-hidden="true" />
                            <span>Rejoin</span>
                          </>
                        )}
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-[#57534E]">
                      {isCreator ? 'Trip Creator' : 'View only'}
                    </span>
                  )}
                </div>

                {markingLeftMemberId === member.id && (
                  <form
                    onSubmit={(e) => handleConfirmMarkLeft(e, member.id)}
                    className="md:col-span-12 mt-2 p-3.5 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg flex flex-col sm:flex-row sm:items-end justify-between gap-3"
                  >
                    <div className="flex-1 space-y-1">
                      <label
                        htmlFor={`exit-time-${member.id}`}
                        className="block text-xs font-medium text-[#18181B]"
                      >
                        Mark {member.displayName} as left / inactive starting from:
                      </label>
                      <input
                        id={`exit-time-${member.id}`}
                        type="datetime-local"
                        required
                        value={exitAtLocal}
                        onChange={(e) => setExitAtLocal(e.target.value)}
                        className="w-full sm:w-64 px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMarkingLeftMemberId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg bg-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingExit}
                        className="px-3.5 py-1.5 text-xs font-medium bg-[#B91C1C] text-white rounded-lg hover:bg-[#991B1B] disabled:opacity-60"
                      >
                        {savingExit ? 'Saving...' : 'Confirm Exit Date'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
