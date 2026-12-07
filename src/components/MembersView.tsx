import { useState, type FormEvent } from 'react';
import {
  CreditCard,
  LogOut,
  Mail,
  Pencil,
  Phone,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  Expense,
  MemberRole,
  SettlementRecord,
  TripMember,
} from '../types/trip';

interface MembersViewProps {
  members: TripMember[];
  expenses: Expense[];
  settlementRecords: SettlementRecord[];
  currentUid: string;
  currentUserEmail: string | null;
  isEditable: boolean;
  isCurrentUserAdmin: boolean;
  tripCreatorUid: string;
  onAddMember: (input: {
    displayName: string;
    role: MemberRole;
    joinedAt: string;
    phone?: string;
    emergencyContact?: string;
    paymentHandle?: string;
  }) => Promise<void> | void;
  onUpdateOwnContact: (
    memberId: string,
    input: {
      displayName: string;
      phone: string;
      emergencyContact: string;
      paymentHandle: string;
    },
  ) => Promise<void> | void;
  onLeaveTrip: (memberId: string) => Promise<void> | void;
  onRemoveMember: (
    member: TripMember,
    hasFinancialHistory: boolean,
  ) => Promise<void> | void;
  onUpdateMemberRole: (
    memberId: string,
    nextRole: MemberRole,
  ) => Promise<void> | void;
}

export function MembersView({
  members,
  expenses,
  settlementRecords,
  currentUid,
  currentUserEmail,
  isEditable,
  isCurrentUserAdmin,
  tripCreatorUid,
  onAddMember,
  onUpdateOwnContact,
  onLeaveTrip,
  onRemoveMember,
  onUpdateMemberRole,
}: MembersViewProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<MemberRole>('member');
  const [newJoinedAtLocal, setNewJoinedAtLocal] = useState(
    new Date().toISOString().slice(0, 16),
  );
  const [newPhone, setNewPhone] = useState('');
  const [newEmergency, setNewEmergency] = useState('');
  const [newPaymentHandle, setNewPaymentHandle] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Own contact editor state
  const [editingSelfId, setEditingSelfId] = useState<string | null>(null);
  const [selfName, setSelfName] = useState('');
  const [selfPhone, setSelfPhone] = useState('');
  const [selfEmergency, setSelfEmergency] = useState('');
  const [selfPaymentHandle, setSelfPaymentHandle] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  // Confirmations
  const [confirmLeaveId, setConfirmLeaveId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  function memberHasHistory(memberId: string): boolean {
    const inExpense = expenses.some(
      (exp) =>
        exp.paidByMemberId === memberId ||
        exp.shares.some((s) => s.memberId === memberId),
    );
    if (inExpense) return true;
    return settlementRecords.some(
      (rec) => rec.fromMemberId === memberId || rec.toMemberId === memberId,
    );
  }

  function startEditingContact(member: TripMember) {
    setEditingSelfId(member.id);
    setSelfName(member.displayName);
    setSelfPhone(member.phone ?? '');
    setSelfEmergency(member.emergencyContact ?? '');
    setSelfPaymentHandle(member.paymentHandle ?? '');
    setContactError(null);
  }

  async function handleSaveContact(e: FormEvent, memberId: string) {
    e.preventDefault();
    if (!selfName.trim()) {
      setContactError('Display name is required.');
      return;
    }
    setContactError(null);
    setSavingContact(true);
    try {
      await onUpdateOwnContact(memberId, {
        displayName: selfName.trim(),
        phone: selfPhone.trim(),
        emergencyContact: selfEmergency.trim(),
        paymentHandle: selfPaymentHandle.trim(),
      });
      setEditingSelfId(null);
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Unable to save contact details.');
    } finally {
      setSavingContact(false);
    }
  }

  async function handleCreateMember(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) {
      setAddError('Enter a member name.');
      return;
    }
    setAddError(null);
    setAdding(true);
    try {
      const parsed = new Date(newJoinedAtLocal);
      const joinedAtIso = Number.isNaN(parsed.getTime())
        ? new Date().toISOString()
        : parsed.toISOString();
      await onAddMember({
        displayName: newName.trim(),
        role: newRole,
        joinedAt: joinedAtIso,
        phone: newPhone.trim() || undefined,
        emergencyContact: newEmergency.trim() || undefined,
        paymentHandle: newPaymentHandle.trim() || undefined,
      });
      setNewName('');
      setNewRole('member');
      setNewPhone('');
      setNewEmergency('');
      setNewPaymentHandle('');
      setShowAddForm(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add member.');
    } finally {
      setAdding(false);
    }
  }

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
      await onRemoveMember(member, memberHasHistory(member.id));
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
            {activeCount} active traveler{activeCount === 1 ? '' : 's'} · Account email is synced from login; every member can add contact info or leave before the trip ends.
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

      {actionError && (
        <div
          role="alert"
          className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]"
        >
          {actionError}
        </div>
      )}

      {/* Admin Add Member Form */}
      {showAddForm && isEditable && isCurrentUserAdmin && (
        <form
          onSubmit={handleCreateMember}
          className="bg-white border border-[#1D4ED8]/40 rounded-xl p-5 space-y-4"
        >
          <div className="border-b border-[#E5E2DC] pb-3">
            <h3 className="text-base font-semibold text-[#18181B]">Add Trip Member</h3>
            <p className="text-xs text-[#57534E]">
              Add a companion manually or invite signed-in friends using your trip join code.
            </p>
          </div>

          {addError && (
            <p className="text-xs font-medium text-[#B91C1C]" role="alert">
              {addError}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="dir-mem-name" className="block text-xs font-medium text-[#57534E] mb-1">
                Display Name
              </label>
              <input
                id="dir-mem-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Kabir Joshi"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="dir-mem-role" className="block text-xs font-medium text-[#57534E] mb-1">
                Trip Role
              </label>
              <select
                id="dir-mem-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as MemberRole)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="member">Trip Member</option>
                <option value="admin">Trip Admin</option>
              </select>
            </div>

            <div>
              <label htmlFor="dir-mem-joined" className="block text-xs font-medium text-[#57534E] mb-1">
                Joined Date &amp; Time
              </label>
              <input
                id="dir-mem-joined"
                type="datetime-local"
                required
                value={newJoinedAtLocal}
                onChange={(e) => setNewJoinedAtLocal(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="dir-mem-phone" className="block text-xs font-medium text-[#57534E] mb-1">
                Phone Number (optional)
              </label>
              <input
                id="dir-mem-phone"
                type="tel"
                maxLength={30}
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="e.g. +91 98765 43210"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="dir-mem-emerg" className="block text-xs font-medium text-[#57534E] mb-1">
                Emergency Contact (optional)
              </label>
              <input
                id="dir-mem-emerg"
                type="text"
                maxLength={120}
                value={newEmergency}
                onChange={(e) => setNewEmergency(e.target.value)}
                placeholder="e.g. Father (+91 98111 22233)"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="dir-mem-upi" className="block text-xs font-medium text-[#57534E] mb-1">
                Payment / UPI Handle (optional)
              </label>
              <input
                id="dir-mem-upi"
                type="text"
                maxLength={80}
                value={newPaymentHandle}
                onChange={(e) => setNewPaymentHandle(e.target.value)}
                placeholder="e.g. kabir@upi"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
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
              disabled={adding}
              className="px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {adding ? 'Adding...' : 'Save Member'}
            </button>
          </div>
        </form>
      )}

      {/* Member Directory Cards */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl divide-y divide-[#E5E2DC]">
        {members.map((member) => {
          const isSelf = member.uid === currentUid;
          const isCreator = member.uid === tripCreatorUid;
          const displayEmail = member.email || (isSelf ? currentUserEmail : null);
          const isEditingThis = editingSelfId === member.id;
          const hasHistory = memberHasHistory(member.id);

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

                {/* Member Self & Admin Controls */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isSelf && isEditable && member.status !== 'removed' && (
                    <button
                      type="button"
                      onClick={() =>
                        isEditingThis ? setEditingSelfId(null) : startEditingContact(member)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D4ED8] border border-[#1D4ED8]/40 rounded-lg hover:bg-[#1D4ED8]/5 whitespace-nowrap min-h-[36px]"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {isEditingThis
                          ? 'Cancel Edit'
                          : member.phone || member.emergencyContact || member.paymentHandle
                            ? 'Edit Contact'
                            : 'Add Contact Details'}
                      </span>
                    </button>
                  )}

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

                  {isCurrentUserAdmin && isEditable && !isCreator && member.status !== 'removed' && (
                    <>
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

                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(member.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] border border-[#B91C1C]/35 rounded-lg hover:bg-[#B91C1C]/5 whitespace-nowrap min-h-[36px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </>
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
                    {hasHistory
                      ? `Remove ${member.displayName} from the active trip? Their access will be revoked while existing expense splits remain balanced.`
                      : `Permanently remove ${member.displayName} from this trip?`}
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

              {/* Self Contact Details Editor */}
              {isEditingThis && (
                <form
                  onSubmit={(e) => handleSaveContact(e, member.id)}
                  className="p-4 bg-[#FAF9F6] border border-[#1D4ED8]/30 rounded-lg space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-[#18181B]">
                      Update Your Contact Details
                    </h4>
                    <span className="text-[11px] text-[#57534E]">
                      Email is locked to your signed-in account
                    </span>
                  </div>

                  {contactError && (
                    <p className="text-xs text-[#B91C1C]" role="alert">
                      {contactError}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor={`self-name-${member.id}`}
                        className="block text-xs font-medium text-[#57534E] mb-1"
                      >
                        Display Name
                      </label>
                      <input
                        id={`self-name-${member.id}`}
                        type="text"
                        required
                        maxLength={80}
                        value={selfName}
                        onChange={(e) => setSelfName(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`self-email-${member.id}`}
                        className="block text-xs font-medium text-[#57534E] mb-1"
                      >
                        Email (from Login Account)
                      </label>
                      <input
                        id={`self-email-${member.id}`}
                        type="email"
                        readOnly
                        value={currentUserEmail ?? member.email ?? ''}
                        className="w-full px-3 py-2 text-xs font-mono bg-[#F2F0EB] text-[#57534E] border border-[#E5E2DC] rounded-lg cursor-not-allowed"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`self-phone-${member.id}`}
                        className="block text-xs font-medium text-[#57534E] mb-1"
                      >
                        Phone Number
                      </label>
                      <input
                        id={`self-phone-${member.id}`}
                        type="tel"
                        maxLength={30}
                        value={selfPhone}
                        onChange={(e) => setSelfPhone(e.target.value)}
                        placeholder="e.g. +91 98765 43210"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`self-emerg-${member.id}`}
                        className="block text-xs font-medium text-[#57534E] mb-1"
                      >
                        Emergency Contact
                      </label>
                      <input
                        id={`self-emerg-${member.id}`}
                        type="text"
                        maxLength={120}
                        value={selfEmergency}
                        onChange={(e) => setSelfEmergency(e.target.value)}
                        placeholder="e.g. Mom (+91 98111 22233)"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`self-upi-${member.id}`}
                        className="block text-xs font-medium text-[#57534E] mb-1"
                      >
                        Payment / UPI Handle
                      </label>
                      <input
                        id={`self-upi-${member.id}`}
                        type="text"
                        maxLength={80}
                        value={selfPaymentHandle}
                        onChange={(e) => setSelfPaymentHandle(e.target.value)}
                        placeholder="e.g. yourname@okicici"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSelfId(null)}
                      className="px-3.5 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg bg-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingContact}
                      className="px-4 py-1.5 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
                    >
                      {savingContact ? 'Saving...' : 'Save Contact Details'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
