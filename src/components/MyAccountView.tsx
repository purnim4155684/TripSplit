import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  CreditCard,
  Lock,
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
import { sendPhoneOtp, verifyPhoneOtp } from '../lib/authApi';

interface MyAccountViewProps {
  profile: UserProfile;
  activities: UserActivity[];
  isDemoMode?: boolean;
  onSaveAccount: (input: {
    displayName: string;
    phone: string | null;
    phoneVerified: boolean;
    phoneProofToken: string | null;
    emergencyContact: string;
    paymentHandle: string;
  }) => Promise<void> | void;
}

export function MyAccountView({
  profile,
  activities,
  isDemoMode = false,
  onSaveAccount,
}: MyAccountViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [emergencyContact, setEmergencyContact] = useState(profile.emergencyContact ?? '');
  const [paymentHandle, setPaymentHandle] = useState(profile.paymentHandle ?? '');

  // OTP state when adding or changing the 10-digit mobile number
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [phoneProofToken, setPhoneProofToken] = useState<string | null>(null);
  const [verifiedNewPhone, setVerifiedNewPhone] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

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
  const isPhoneChanged = cleanPhone !== (profile.phone ?? '');
  const isCurrentPhoneAlreadyVerified =
    !isPhoneChanged && Boolean(profile.phoneVerified && profile.phone && isValidPhone10(profile.phone));
  const isNewPhoneVerified =
    isPhoneChanged && Boolean(phoneProofToken && verifiedNewPhone === cleanPhone);
  const needsPhoneOtpVerification =
    cleanPhone.length > 0 && !isCurrentPhoneAlreadyVerified && !isNewPhoneVerified;

  const completion = getProfileCompletionStatus(profile);

  async function handleSendOtp() {
    setError(null);
    setSavedNotice(null);
    if (!isValidPhone10(cleanPhone)) {
      setError('Phone number must be exactly 10 digits.');
      return;
    }
    setSendingOtp(true);
    try {
      const resp = await sendPhoneOtp(cleanPhone, 'update-phone');
      setOtpChallengeId(resp.challengeId);
      setPhoneProofToken(null);
      setVerifiedNewPhone(null);
      setOtpPreview(resp.previewCode ?? null);
      setSavedNotice(
        resp.deliveryChannel === 'sms'
          ? `Verification OTP sent via SMS to ${cleanPhone}.`
          : `Verification OTP generated for ${cleanPhone} (valid for 5 minutes).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleVerifyOtp() {
    setError(null);
    setSavedNotice(null);
    if (!otpChallengeId) {
      setError('Request an OTP first.');
      return;
    }
    const code = otpInput.replace(/\D/g, '');
    if (code.length !== 6) {
      setError('Enter the 6-digit OTP.');
      return;
    }
    setVerifyingOtp(true);
    try {
      const resp = await verifyPhoneOtp({
        challengeId: otpChallengeId,
        phone: cleanPhone,
        purpose: 'update-phone',
        otp: code,
      });
      setPhoneProofToken(resp.phoneProofToken);
      setVerifiedNewPhone(cleanPhone);
      setOtpPreview(null);
      setOtpInput('');
      setSavedNotice(`Mobile number ${cleanPhone} verified via OTP. Click Save Details to update your account.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setVerifyingOtp(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedNotice(null);

    if (!displayName.trim()) {
      setError('Display name cannot be empty.');
      return;
    }
    if (cleanPhone.length > 0 && !isValidPhone10(cleanPhone)) {
      setError('Phone number must be exactly 10 digits.');
      return;
    }
    if (needsPhoneOtpVerification) {
      setError('Please verify your 10-digit mobile number with OTP before saving.');
      return;
    }

    setSaving(true);
    try {
      await onSaveAccount({
        displayName: displayName.trim(),
        phone: cleanPhone.length === 10 ? cleanPhone : null,
        phoneVerified: Boolean(
          cleanPhone.length === 10 && (isCurrentPhoneAlreadyVerified || isNewPhoneVerified),
        ),
        phoneProofToken: isNewPhoneVerified ? phoneProofToken : null,
        emergencyContact: emergencyContact.trim(),
        paymentHandle: paymentHandle.trim(),
      });
      setOtpChallengeId(null);
      setPhoneProofToken(null);
      setVerifiedNewPhone(null);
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
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#15803D] bg-white border border-[#15803D]/35 rounded-lg">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Owner-Only Editable</span>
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
              Your email ID is synced from login; enter or update your name, 10-digit mobile number, emergency contact, and payment handle below.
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

          {otpPreview && (
            <div className="p-3 bg-[#FAF9F6] border border-[#1D4ED8]/35 rounded-lg text-xs text-[#18181B]">
              <strong>Preview SMS Code (Dev Mode):</strong>{' '}
              <span className="font-mono font-semibold text-[#1D4ED8] tracking-widest">
                {otpPreview}
              </span>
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
          </div>

          {/* 10-Digit Mobile + OTP Verification */}
          <div className="p-4 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="acct-phone" className="text-xs font-medium text-[#18181B] inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                <span>10-Digit Mobile Number</span>
              </label>
              {isCurrentPhoneAlreadyVerified || isNewPhoneVerified ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D]">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  OTP Verified
                </span>
              ) : (
                <span className="text-xs text-[#B45309] font-medium">
                  OTP verification required
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="acct-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={phone}
                onChange={(e) => {
                  const digits = normalizePhone10(e.target.value).slice(0, 10);
                  setPhone(digits);
                  if (digits !== verifiedNewPhone) {
                    setPhoneProofToken(null);
                    setVerifiedNewPhone(null);
                  }
                }}
                placeholder="Enter exact 10-digit mobile number"
                className="flex-1 px-3 py-2 text-sm font-mono bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
              {needsPhoneOtpVerification && (
                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={sendingOtp || !isValidPhone10(cleanPhone)}
                  className="px-4 py-2 text-xs font-medium bg-[#18181B] text-white rounded-lg hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
                >
                  {sendingOtp ? 'Sending...' : otpChallengeId ? 'Resend OTP' : 'Send OTP'}
                </button>
              )}
            </div>

            {needsPhoneOtpVerification && otpChallengeId && (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="acct-phone-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP"
                  className="flex-1 px-3 py-2 text-sm font-mono tracking-widest bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
                <button
                  type="button"
                  onClick={handleVerifyOtp}
                  disabled={verifyingOtp || otpInput.length !== 6}
                  className="px-4 py-2 text-xs font-medium bg-[#15803D] text-white rounded-lg hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                >
                  {verifyingOtp ? 'Verifying...' : 'Verify OTP'}
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
              disabled={saving || needsPhoneOtpVerification}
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
                <span>10-Digit Mobile OTP</span>
                <span className={profile.phoneVerified ? 'font-medium text-[#15803D]' : 'font-medium text-[#B45309]'}>
                  {profile.phoneVerified && profile.phone ? `Verified (${profile.phone})` : 'Pending'}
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
