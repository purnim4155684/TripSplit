import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  CreditCard,
  Lock,
  LogOut,
  Mail,
  Phone,
  Save,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import type { UserActivity, UserProfile } from '../types/trip';
import {
  getProfileCompletionStatus,
  isValidPhone10,
  normalizePhone10,
} from '../utils/account';

interface MyAccountViewProps {
  profile: UserProfile;
  activities: UserActivity[];
  isDemoMode?: boolean;
  onSaveAccount: (input: {
    displayName: string;
    phone: string | null;
    phoneVerified: boolean;
    emergencyContact: string;
    paymentHandle: string;
  }) => Promise<void> | void;
  onSignOut: () => Promise<void> | void;
}

export function MyAccountView({
  profile,
  activities,
  isDemoMode = false,
  onSaveAccount,
  onSignOut,
}: MyAccountViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [emergencyContact, setEmergencyContact] = useState(profile.emergencyContact ?? '');
  const [paymentHandle, setPaymentHandle] = useState(profile.paymentHandle ?? '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setPhone(profile.phone ?? '');
    setEmergencyContact(profile.emergencyContact ?? '');
    setPaymentHandle(profile.paymentHandle ?? '');
  }, [profile.uid, profile.displayName, profile.phone, profile.emergencyContact, profile.paymentHandle]);

  const cleanPhone = normalizePhone10(phone);
  const completion = getProfileCompletionStatus(profile);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedNotice(null);

    if (!displayName.trim()) {
      setError('Display name cannot be empty.');
      return;
    }
    if (!isValidPhone10(cleanPhone)) {
      setError('Phone number must be exactly 10 digits.');
      return;
    }
    if (!emergencyContact.trim()) {
      setError('Emergency contact cannot be empty.');
      return;
    }
    if (!paymentHandle.trim()) {
      setError('Payment / UPI handle cannot be empty.');
      return;
    }

    setSaving(true);
    try {
      await onSaveAccount({
        displayName: displayName.trim(),
        phone: cleanPhone,
        phoneVerified: true,
        emergencyContact: emergencyContact.trim(),
        paymentHandle: paymentHandle.trim(),
      });
      setSavedNotice(
        'Personal details saved and synced to the Members tab across all your trips.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save personal details.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-6" aria-label="My Account personal settings">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#18181B]">My Account</h2>
          <p className="text-sm text-[#57534E]">
            Manage your personal contact and payment details here. Only you can edit these details — not even a trip admin — and updates automatically appear in the Members tab for your group.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#15803D] bg-white border border-[#15803D]/35 rounded-lg min-h-[36px]">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Owner-Only Editable</span>
          </div>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#B91C1C] bg-white border border-[#B91C1C]/35 rounded-lg hover:bg-[#B91C1C]/5 transition-colors whitespace-nowrap min-h-[36px]"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {completion.needsUpdate && (
        <div
          role="status"
          className="p-4 bg-[#FEF3C7]/60 border border-[#D97706]/40 rounded-xl text-xs sm:text-sm text-[#92400E]"
        >
          <strong>Complete your profile:</strong> Missing {completion.missingLabels.join(', ')}. Enter them below so other trip members can reach you and settle balances.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Personal Details Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-[#E5E2DC] rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="border-b border-[#E5E2DC] pb-3">
            <h3 className="text-base font-semibold text-[#18181B]">Personal Details</h3>
            <p className="text-xs text-[#57534E]">
              Your email ID is synced from login; edit your name, 10-digit mobile number, emergency contact, and payment handle below.
            </p>
          </div>

          {error && (
            <div role="alert" className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]">
              {error}
            </div>
          )}

          {savedNotice && (
            <div role="status" className="p-3 bg-[#15803D]/10 border border-[#15803D]/30 rounded-lg text-xs text-[#15803D]">
              {savedNotice}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acct-name" className="block text-xs font-medium text-[#57534E] mb-1">
                <span className="inline-flex items-center gap-1">
                  <UserIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  Full Name
                </span>
              </label>
              <input
                id="acct-name"
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="acct-email" className="block text-xs font-medium text-[#57534E] mb-1">
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                  Account Email ID (Fetched from Login)
                </span>
              </label>
              <input
                id="acct-email"
                type="email"
                readOnly
                value={profile.email ?? 'Not linked'}
                className="w-full px-3 py-2 text-sm font-mono bg-[#F4F2EE] text-[#57534E] border border-[#E5E2DC] rounded-lg cursor-not-allowed"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="acct-phone" className="block text-xs font-medium text-[#57534E] mb-1">
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                  10-Digit Mobile Number
                </span>
              </label>
              <input
                id="acct-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                required
                value={phone}
                onChange={(e) => setPhone(normalizePhone10(e.target.value).slice(0, 10))}
                placeholder="Enter exact 10-digit mobile number"
                className="w-full px-3 py-2 text-sm font-mono bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="acct-emergency" className="block text-xs font-medium text-[#57534E] mb-1">
                <span className="inline-flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#B45309]" aria-hidden="true" />
                  Emergency Contact
                </span>
              </label>
              <input
                id="acct-emergency"
                type="text"
                required
                maxLength={120}
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                placeholder="e.g. Father - 9811122233"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="acct-payment" className="block text-xs font-medium text-[#57534E] mb-1">
                <span className="inline-flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5 text-[#7C3AED]" aria-hidden="true" />
                  Payment / UPI Handle
                </span>
              </label>
              <input
                id="acct-payment"
                type="text"
                required
                maxLength={80}
                value={paymentHandle}
                onChange={(e) => setPaymentHandle(e.target.value)}
                placeholder="e.g. yourname@upi"
                className="w-full px-3 py-2 text-sm font-mono bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors disabled:opacity-50 min-h-[40px]"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving & Syncing...' : 'Save Personal Details'}</span>
            </button>
          </div>
        </form>

        {/* Right Column: Account Security + Recorded Activity */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-[#E5E2DC] rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#18181B]">Account Sign-In Security</h3>
            </div>
            <div className="space-y-2 text-xs text-[#57534E]">
              <div className="flex items-center justify-between py-1.5 border-b border-[#E5E2DC]">
                <span>Google Sign-In</span>
                <span className="font-medium text-[#18181B]">
                  {profile.authProviders.includes('google.com') ? 'Linked' : 'Not linked'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#E5E2DC]">
                <span>Email / Mobile + Password</span>
                <span className="font-medium text-[#15803D]">
                  {profile.hasPassword ? 'Enabled' : 'Not configured'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span>10-Digit Mobile Number</span>
                <span className={profile.phone && isValidPhone10(profile.phone) ? 'font-medium text-[#15803D]' : 'font-medium text-[#B45309]'}>
                  {profile.phone && isValidPhone10(profile.phone) ? profile.phone : 'Not set'}
                </span>
              </div>
            </div>
            {isDemoMode && (
              <p className="text-[11px] text-[#57534E] pt-1">
                Demo mode stores profile edits locally in this browser.
              </p>
            )}
          </div>

          {/* Persistent Account Activity Trail */}
          <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E5E2DC] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#18181B]">Recorded Account Activity</h3>
              </div>
              <span className="text-xs font-mono text-[#57534E]">{activities.length}</span>
            </div>

            {activities.length === 0 ? (
              <div className="p-5 text-xs text-[#57534E]">
                Every registration, profile edit, trip update, expense, and settlement you perform is stored here permanently against your account.
              </div>
            ) : (
              <div className="divide-y divide-[#E5E2DC] max-h-[340px] overflow-y-auto">
                {activities.slice(0, 25).map((act) => (
                  <div key={act.id} className="px-5 py-3 space-y-0.5">
                    <p className="text-xs text-[#18181B]">{act.summary}</p>
                    <p className="text-[11px] font-mono text-[#57534E]">
                      {new Date(act.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
