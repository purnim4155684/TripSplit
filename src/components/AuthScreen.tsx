import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithPopup,
  signInWithEmailAndPassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import {
  loginWithPhoneOtp,
  registerServerCredentials,
  resolvePhonePasswordLogin,
  sendPhoneOtp,
  verifyPhoneOtp,
  type VerifiedOtpAccountSummary,
} from '../lib/authApi';
import { completeUserRegistrationProfile } from '../lib/firestoreTrips';
import {
  isValidEmail,
  isValidPhone10,
  normalizePhone10,
  parseLoginIdentifier,
  validateStrongPassword,
} from '../utils/account';

interface AuthScreenProps {
  mode: 'auth' | 'google-onboarding';
  onboardingUser?: User | null;
  initialJoinCode?: string;
  authError: string | null;
  signingInGoogle: boolean;
  onGoogleSignIn: () => Promise<void>;
  onOnboardingComplete: () => void;
  onOtpSessionSuccess: (account: VerifiedOtpAccountSummary) => void;
  onSignOutOnboarding?: () => Promise<void>;
}

type AuthTab = 'login' | 'register';
type LoginMethod = 'password' | 'otp';

function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in your Firebase Console. Open Firebase Console -> Authentication -> Sign-in method -> Email/Password -> Enable, then try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email/mobile or password. Please check your credentials and try again.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes before retrying.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with uppercase, lowercase, number, and symbol.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to authentication service. Check your connection.';
    case 'auth/provider-already-linked':
      return 'Password login is already linked to this account.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export function AuthScreen({
  mode,
  onboardingUser,
  initialJoinCode,
  authError,
  signingInGoogle,
  onGoogleSignIn,
  onOnboardingComplete,
  onOtpSessionSuccess,
  onSignOutOnboarding,
}: AuthScreenProps) {
  const [activeTab, setActiveTab] = useState<AuthTab>('login');
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');

  // Login (Email/Phone + Password)
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPwd, setShowLoginPwd] = useState(false);

  // Login (Mobile + OTP)
  const [otpLoginPhone, setOtpLoginPhone] = useState('');
  const [otpLoginChallengeId, setOtpLoginChallengeId] = useState<string | null>(null);
  const [otpLoginCode, setOtpLoginCode] = useState('');
  const [otpLoginPreview, setOtpLoginPreview] = useState<string | null>(null);

  // Register OR Post-Google Onboarding
  const [fullName, setFullName] = useState(onboardingUser?.displayName ?? '');
  const [regEmail, setRegEmail] = useState(onboardingUser?.email ?? '');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPwd, setShowRegPwd] = useState(false);

  const [regPhone, setRegPhone] = useState('');
  const [regOtpChallengeId, setRegOtpChallengeId] = useState<string | null>(null);
  const [regOtpInput, setRegOtpInput] = useState('');
  const [regOtpPreview, setRegOtpPreview] = useState<string | null>(null);
  const [regPhoneProofToken, setRegPhoneProofToken] = useState<string | null>(null);
  const [verifiedPhoneNumber, setVerifiedPhoneNumber] = useState<string | null>(null);

  // UI feedback
  const [submitting, setSubmitting] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const passwordCheck = validateStrongPassword(regPassword);

  function resetMessages() {
    setLocalError(null);
    setLocalNotice(null);
  }

  // Send OTP for Registration or Post-Google Onboarding
  async function handleSendRegOtp() {
    resetMessages();
    const digits = normalizePhone10(regPhone);
    if (!isValidPhone10(digits)) {
      setLocalError('Phone number must be exactly 10 digits.');
      return;
    }
    setRegPhone(digits);
    setSendingOtp(true);
    try {
      const purpose = mode === 'google-onboarding' ? 'onboarding' : 'register';
      const resp = await sendPhoneOtp(digits, purpose);
      setRegOtpChallengeId(resp.challengeId);
      setRegPhoneProofToken(null);
      setVerifiedPhoneNumber(null);
      setRegOtpPreview(resp.previewCode ?? null);
      setLocalNotice(
        resp.deliveryChannel === 'sms'
          ? `A 6-digit OTP has been sent via SMS to ${digits}.`
          : `Verification OTP generated for ${digits} (valid for 5 minutes).`,
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setSendingOtp(false);
    }
  }

  // Verify OTP for Registration or Post-Google Onboarding
  async function handleVerifyRegOtp() {
    resetMessages();
    if (!regOtpChallengeId) {
      setLocalError('Please request an OTP first.');
      return;
    }
    const digits = normalizePhone10(regPhone);
    const code = regOtpInput.replace(/\D/g, '');
    if (code.length !== 6) {
      setLocalError('Enter the 6-digit numeric OTP.');
      return;
    }
    setVerifyingOtp(true);
    try {
      const purpose = mode === 'google-onboarding' ? 'onboarding' : 'register';
      const resp = await verifyPhoneOtp({
        challengeId: regOtpChallengeId,
        phone: digits,
        purpose,
        otp: code,
      });
      setRegPhoneProofToken(resp.phoneProofToken);
      setVerifiedPhoneNumber(digits);
      setRegOtpPreview(null);
      setLocalNotice(`Mobile number ${digits} verified via OTP.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setVerifyingOtp(false);
    }
  }

  // Submit Registration (Non-Google)
  async function handleRegisterSubmit(e: FormEvent) {
    e.preventDefault();
    resetMessages();

    const cleanName = fullName.trim();
    const cleanEmail = regEmail.trim().toLowerCase();
    const digits = normalizePhone10(regPhone);

    if (!cleanName) {
      setLocalError('Please enter your full name.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setLocalError('Please enter a valid email ID.');
      return;
    }
    if (!passwordCheck.valid) {
      setLocalError(passwordCheck.error ?? 'Please choose a stronger password.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    if (!isValidPhone10(digits)) {
      setLocalError('Phone number must be exactly 10 digits.');
      return;
    }
    if (!regPhoneProofToken || verifiedPhoneNumber !== digits) {
      setLocalError('Please verify your 10-digit mobile number with OTP before registering.');
      return;
    }

    setSubmitting(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, regPassword);
      await updateProfile(cred.user, { displayName: cleanName });
      const idToken = await cred.user.getIdToken(true);

      await registerServerCredentials(idToken, {
        displayName: cleanName,
        phone: digits,
        phoneProofToken: regPhoneProofToken,
        password: regPassword,
        authProviders: ['password', 'phone-otp'],
      });

      await completeUserRegistrationProfile(cred.user, {
        displayName: cleanName,
        phone: digits,
        authProviders: ['password', 'phone-otp'],
        isPostGoogleOnboarding: false,
      });

      onOnboardingComplete();
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  // Submit Post-Google Onboarding (Mandatory 10-digit Mobile OTP + Password Creation)
  async function handleGoogleOnboardingSubmit(e: FormEvent) {
    e.preventDefault();
    resetMessages();

    const currentUser = onboardingUser ?? auth.currentUser;
    if (!currentUser || !currentUser.email) {
      setLocalError('Google session expired. Please sign in again.');
      return;
    }

    const cleanName = fullName.trim() || currentUser.displayName || currentUser.email.split('@')[0];
    const digits = normalizePhone10(regPhone);

    if (!isValidPhone10(digits)) {
      setLocalError('Phone number must be exactly 10 digits.');
      return;
    }
    if (!regPhoneProofToken || verifiedPhoneNumber !== digits) {
      setLocalError('Please verify your 10-digit mobile number with OTP before continuing.');
      return;
    }
    if (!passwordCheck.valid) {
      setLocalError(passwordCheck.error ?? 'Please create a strong password.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      // Link Email/Password credential to this Google Firebase account so user can later sign in
      // using (Email + Password) or (Phone + Password) and land on the exact same account & trips.
      const hasPasswordAlready = currentUser.providerData.some((p) => p.providerId === 'password');
      if (!hasPasswordAlready) {
        const emailCred = EmailAuthProvider.credential(currentUser.email, regPassword);
        try {
          await linkWithCredential(currentUser, emailCred);
        } catch (linkErr) {
          const code =
            typeof linkErr === 'object' && linkErr !== null && 'code' in linkErr
              ? String((linkErr as { code?: unknown }).code ?? '')
              : '';
          if (code === 'auth/requires-recent-login') {
            await reauthenticateWithPopup(currentUser, googleProvider);
            await linkWithCredential(currentUser, emailCred);
          } else if (code !== 'auth/provider-already-linked') {
            throw linkErr;
          }
        }
      }

      if (cleanName !== currentUser.displayName) {
        await updateProfile(currentUser, { displayName: cleanName });
      }

      const idToken = await currentUser.getIdToken(true);
      await registerServerCredentials(idToken, {
        displayName: cleanName,
        phone: digits,
        phoneProofToken: regPhoneProofToken,
        password: regPassword,
        authProviders: ['google.com', 'password', 'phone-otp'],
      });

      await completeUserRegistrationProfile(currentUser, {
        displayName: cleanName,
        phone: digits,
        authProviders: ['google.com', 'password', 'phone-otp'],
        isPostGoogleOnboarding: true,
      });

      onOnboardingComplete();
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  // Submit Login (Email OR 10-digit Mobile + Password)
  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    resetMessages();

    const parsed = parseLoginIdentifier(loginIdentifier);
    if (parsed.type === 'invalid') {
      setLocalError(parsed.error);
      return;
    }
    if (!loginPassword) {
      setLocalError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      let emailToSignIn: string;
      if (parsed.type === 'phone') {
        const resolved = await resolvePhonePasswordLogin(parsed.value, loginPassword);
        emailToSignIn = resolved.email;
      } else {
        emailToSignIn = parsed.value;
      }

      await signInWithEmailAndPassword(auth, emailToSignIn, loginPassword);
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  // Send OTP for Mobile + OTP Login
  async function handleSendLoginOtp() {
    resetMessages();
    const digits = normalizePhone10(otpLoginPhone);
    if (!isValidPhone10(digits)) {
      setLocalError('Phone number must be exactly 10 digits.');
      return;
    }
    setOtpLoginPhone(digits);
    setSendingOtp(true);
    try {
      const resp = await sendPhoneOtp(digits, 'login');
      setOtpLoginChallengeId(resp.challengeId);
      setOtpLoginPreview(resp.previewCode ?? null);
      setLocalNotice(
        resp.deliveryChannel === 'sms'
          ? `Login OTP sent via SMS to ${digits}.`
          : `Login OTP generated for ${digits} (valid for 5 minutes).`,
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send login OTP.');
    } finally {
      setSendingOtp(false);
    }
  }

  // Verify OTP for Mobile + OTP Login
  async function handleOtpLoginSubmit(e: FormEvent) {
    e.preventDefault();
    resetMessages();
    const digits = normalizePhone10(otpLoginPhone);
    if (!isValidPhone10(digits)) {
      setLocalError('Phone number must be exactly 10 digits.');
      return;
    }
    if (!otpLoginChallengeId) {
      setLocalError('Click Send OTP first to receive your 6-digit login code.');
      return;
    }
    const code = otpLoginCode.replace(/\D/g, '');
    if (code.length !== 6) {
      setLocalError('Enter the 6-digit OTP.');
      return;
    }

    setSubmitting(true);
    try {
      const resp = await loginWithPhoneOtp({
        challengeId: otpLoginChallengeId,
        phone: digits,
        otp: code,
      });
      setOtpLoginPreview(null);
      onOtpSessionSuccess(resp.account);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Mobile OTP sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const displayError = localError || authError;

  // POST-GOOGLE ONBOARDING GATE (Blocks Dashboard until Phone OTP + Password are set)
  if (mode === 'google-onboarding' && onboardingUser) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col">
        <header className="border-b border-[#E5E2DC] bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#18181B]">
                TripSplit
              </span>
              <span className="hidden sm:inline text-xs text-[#57534E]">Complete Account Setup</span>
            </div>
            {onSignOutOnboarding && (
              <button
                type="button"
                onClick={onSignOutOnboarding}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B]"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-10">
          <form
            onSubmit={handleGoogleOnboardingSubmit}
            className="max-w-xl w-full bg-white border border-[#E5E2DC] rounded-xl p-6 sm:p-8 space-y-5"
          >
            <div className="space-y-1.5 border-b border-[#E5E2DC] pb-4">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8]">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>One-Time Registration Security Step</span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#18181B]">
                Verify mobile &amp; create your password
              </h1>
              <p className="text-xs sm:text-sm text-[#57534E]">
                Before opening your dashboard, verify your 10-digit mobile number with OTP and set a password so you can also sign in later using Email + Password or Mobile + OTP.
              </p>
            </div>

            {displayError && (
              <div role="alert" className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]">
                {displayError}
              </div>
            )}

            {localNotice && (
              <div role="status" className="p-3 bg-[#15803D]/10 border border-[#15803D]/30 rounded-lg text-xs text-[#15803D]">
                {localNotice}
              </div>
            )}

            {regOtpPreview && (
              <div className="p-3 bg-[#FAF9F6] border border-[#1D4ED8]/35 rounded-lg text-xs text-[#18181B]">
                <strong>Preview SMS Code (Dev Mode):</strong>{' '}
                <span className="font-mono font-semibold text-[#1D4ED8] tracking-widest">
                  {regOtpPreview}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ob-name" className="block text-xs font-medium text-[#57534E] mb-1">
                  Full Name
                </label>
                <input
                  id="ob-name"
                  type="text"
                  required
                  maxLength={80}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div>
                <label htmlFor="ob-email" className="block text-xs font-medium text-[#57534E] mb-1">
                  Google Email (Synced)
                </label>
                <input
                  id="ob-email"
                  type="email"
                  readOnly
                  value={onboardingUser.email ?? ''}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#F4F2EE] text-[#57534E] border border-[#E5E2DC] rounded-lg cursor-not-allowed"
                />
              </div>
            </div>

            {/* 10-Digit Phone + OTP Verification */}
            <div className="p-4 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="ob-phone" className="text-xs font-semibold text-[#18181B]">
                  Step 1 · 10-Digit Mobile Number &amp; OTP Verification
                </label>
                {verifiedPhoneNumber && verifiedPhoneNumber === regPhone && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D]">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Verified
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="ob-phone"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  value={regPhone}
                  onChange={(e) => {
                    const digits = normalizePhone10(e.target.value).slice(0, 10);
                    setRegPhone(digits);
                    if (digits !== verifiedPhoneNumber) {
                      setRegPhoneProofToken(null);
                      setVerifiedPhoneNumber(null);
                    }
                  }}
                  placeholder="Enter 10-digit mobile number"
                  className="flex-1 px-3 py-2 text-sm font-mono bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
                <button
                  type="button"
                  onClick={handleSendRegOtp}
                  disabled={sendingOtp || !isValidPhone10(regPhone)}
                  className="px-4 py-2 text-xs font-medium bg-[#18181B] text-white rounded-lg hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap min-h-[38px]"
                >
                  {sendingOtp ? 'Sending...' : regOtpChallengeId ? 'Resend OTP' : 'Send OTP'}
                </button>
              </div>

              {regOtpChallengeId && verifiedPhoneNumber !== regPhone && (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    id="ob-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={regOtpInput}
                    onChange={(e) => setRegOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    className="flex-1 px-3 py-2 text-sm font-mono tracking-widest bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={handleVerifyRegOtp}
                    disabled={verifyingOtp || regOtpInput.length !== 6}
                    className="px-4 py-2 text-xs font-medium bg-[#15803D] text-white rounded-lg hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap min-h-[38px]"
                  >
                    {verifyingOtp ? 'Verifying...' : 'Verify OTP'}
                  </button>
                </div>
              )}
            </div>

            {/* Password Setup */}
            <div className="space-y-3">
              <div className="text-xs font-semibold text-[#18181B]">
                Step 2 · Create Account Password
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ob-password" className="block text-xs font-medium text-[#57534E] mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      id="ob-password"
                      type={showRegPwd ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Min 8 chars, A-z, 0-9, !@#"
                      className="w-full px-3 py-2 pr-9 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPwd((p) => !p)}
                      aria-label={showRegPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#57534E] hover:text-[#18181B]"
                    >
                      {showRegPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="ob-confirm-password" className="block text-xs font-medium text-[#57534E] mb-1">
                    Confirm Password
                  </label>
                  <input
                    id="ob-confirm-password"
                    type={showRegPwd ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#57534E]">
                <span className={passwordCheck.checks.minLength ? 'text-[#15803D] font-medium' : ''}>
                  {passwordCheck.checks.minLength ? '✓' : '○'} 8+ chars
                </span>
                <span className={passwordCheck.checks.hasUpper ? 'text-[#15803D] font-medium' : ''}>
                  {passwordCheck.checks.hasUpper ? '✓' : '○'} Uppercase
                </span>
                <span className={passwordCheck.checks.hasLower ? 'text-[#15803D] font-medium' : ''}>
                  {passwordCheck.checks.hasLower ? '✓' : '○'} Lowercase
                </span>
                <span className={passwordCheck.checks.hasDigit ? 'text-[#15803D] font-medium' : ''}>
                  {passwordCheck.checks.hasDigit ? '✓' : '○'} Number
                </span>
                <span className={passwordCheck.checks.hasSpecial ? 'text-[#15803D] font-medium' : ''}>
                  {passwordCheck.checks.hasSpecial ? '✓' : '○'} Special char
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !regPhoneProofToken || !passwordCheck.valid}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors disabled:opacity-50 min-h-[44px]"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>{submitting ? 'Completing Setup...' : 'Complete Registration & Go to Dashboard'}</span>
            </button>
          </form>
        </main>
      </div>
    );
  }

  // STANDARD SIGN IN / REGISTER SCREEN
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col">
      <header className="border-b border-[#E5E2DC] bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5 shrink-0">
            <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#18181B]">
              TripSplit
            </span>
            <span className="hidden sm:inline text-xs text-[#57534E]">Collaborative Travel Ledger</span>
          </div>
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={signingInGoogle}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors whitespace-nowrap min-h-[40px] disabled:opacity-60"
          >
            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{signingInGoogle ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Editorial Value Overview */}
          <div className="lg:col-span-5 space-y-5 pt-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8]">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Secured Multi-User Cloud Sync</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#18181B] leading-tight">
              Plan multi-stop trips and settle group expenses fairly.
            </h1>
            <p className="text-sm text-[#57534E] leading-relaxed">
              Sign in with Google, Email or 10-digit Mobile + Password, or Mobile OTP. Every trip, expense split, and account update is recorded securely against your account.
            </p>

            {initialJoinCode && (
              <div className="p-3.5 bg-white border border-[#1D4ED8]/35 rounded-lg text-xs text-[#18181B]">
                Invite code <span className="font-mono font-semibold text-[#1D4ED8]">{initialJoinCode}</span> detected. Sign in or register to join the trip ledger.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-3 pt-4 border-t border-[#E5E2DC] text-xs text-[#57534E]">
              <div>
                <div className="font-semibold text-[#18181B] mb-0.5">Dynamic Routes</div>
                <div>Mid-route stops, 6 travel modes &amp; interactive journey diagram</div>
              </div>
              <div>
                <div className="font-semibold text-[#18181B] mb-0.5">Date-Aware Splits</div>
                <div>Late joiners &amp; early leavers handled automatically</div>
              </div>
              <div>
                <div className="font-semibold text-[#18181B] mb-0.5">Verified Member Accounts</div>
                <div>10-digit OTP mobile verification &amp; owner-only profile controls</div>
              </div>
            </div>
          </div>

          {/* Authentication Card */}
          <div className="lg:col-span-7 bg-white border border-[#E5E2DC] rounded-xl p-6 sm:p-8 space-y-5">
            {/* Primary Sign In / Register Switch */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('login');
                  resetMessages();
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-md transition-colors ${
                  activeTab === 'login'
                    ? 'bg-[#18181B] text-white'
                    : 'text-[#57534E] hover:text-[#18181B]'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('register');
                  resetMessages();
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-md transition-colors ${
                  activeTab === 'register'
                    ? 'bg-[#18181B] text-white'
                    : 'text-[#57534E] hover:text-[#18181B]'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Create Account</span>
              </button>
            </div>

            {displayError && (
              <div role="alert" className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]">
                {displayError}
              </div>
            )}

            {localNotice && (
              <div role="status" className="p-3 bg-[#15803D]/10 border border-[#15803D]/30 rounded-lg text-xs text-[#15803D]">
                {localNotice}
              </div>
            )}

            {/* LOGIN VIEW */}
            {activeTab === 'login' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 border-b border-[#E5E2DC] pb-3">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('password');
                      resetMessages();
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      loginMethod === 'password'
                        ? 'border-[#1D4ED8] text-[#1D4ED8] bg-[#1D4ED8]/5'
                        : 'border-[#E5E2DC] text-[#57534E] hover:text-[#18181B]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Email / Mobile + Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('otp');
                      resetMessages();
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      loginMethod === 'otp'
                        ? 'border-[#1D4ED8] text-[#1D4ED8] bg-[#1D4ED8]/5'
                        : 'border-[#E5E2DC] text-[#57534E] hover:text-[#18181B]'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Mobile + OTP</span>
                  </button>
                </div>

                {loginMethod === 'password' ? (
                  <form onSubmit={handlePasswordLogin} className="space-y-4">
                    <div>
                      <label htmlFor="login-id" className="block text-xs font-medium text-[#57534E] mb-1">
                        Email ID or 10-Digit Mobile Number
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[#57534E] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                        <input
                          id="login-id"
                          type="text"
                          required
                          autoComplete="username"
                          value={loginIdentifier}
                          onChange={(e) => setLoginIdentifier(e.target.value)}
                          placeholder="you@example.com or 9876543210"
                          className="w-full pl-9 pr-3 py-2.5 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="login-password" className="block text-xs font-medium text-[#57534E] mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#57534E] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                        <input
                          id="login-password"
                          type={showLoginPwd ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full pl-9 pr-9 py-2.5 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowLoginPwd((p) => !p)}
                          aria-label={showLoginPwd ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#57534E] hover:text-[#18181B]"
                        >
                          {showLoginPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 text-sm font-medium bg-[#18181B] text-white rounded-lg hover:bg-[#27272A] transition-colors disabled:opacity-50 min-h-[42px]"
                    >
                      {submitting ? 'Signing In...' : 'Sign In'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleOtpLoginSubmit} className="space-y-4">
                    {otpLoginPreview && (
                      <div className="p-3 bg-[#FAF9F6] border border-[#1D4ED8]/35 rounded-lg text-xs text-[#18181B]">
                        <strong>Preview SMS Code (Dev Mode):</strong>{' '}
                        <span className="font-mono font-semibold text-[#1D4ED8] tracking-widest">
                          {otpLoginPreview}
                        </span>
                      </div>
                    )}

                    <div>
                      <label htmlFor="otp-login-phone" className="block text-xs font-medium text-[#57534E] mb-1">
                        Registered 10-Digit Mobile Number
                      </label>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <Phone className="w-4 h-4 text-[#57534E] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                          <input
                            id="otp-login-phone"
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            required
                            value={otpLoginPhone}
                            onChange={(e) => setOtpLoginPhone(normalizePhone10(e.target.value).slice(0, 10))}
                            placeholder="10-digit mobile number"
                            className="w-full pl-9 pr-3 py-2.5 text-sm font-mono bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleSendLoginOtp}
                          disabled={sendingOtp || !isValidPhone10(otpLoginPhone)}
                          className="px-4 py-2 text-xs font-medium bg-[#18181B] text-white rounded-lg hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
                        >
                          {sendingOtp ? 'Sending...' : otpLoginChallengeId ? 'Resend OTP' : 'Send OTP'}
                        </button>
                      </div>
                    </div>

                    {otpLoginChallengeId && (
                      <div>
                        <label htmlFor="otp-login-code" className="block text-xs font-medium text-[#57534E] mb-1">
                          6-Digit OTP Code
                        </label>
                        <input
                          id="otp-login-code"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          required
                          value={otpLoginCode}
                          onChange={(e) => setOtpLoginCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="Enter 6-digit OTP"
                          className="w-full px-3 py-2.5 text-sm font-mono tracking-widest bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting || !otpLoginChallengeId || otpLoginCode.length !== 6}
                      className="w-full py-2.5 text-sm font-medium bg-[#18181B] text-white rounded-lg hover:bg-[#27272A] transition-colors disabled:opacity-50 min-h-[42px]"
                    >
                      {submitting ? 'Verifying OTP...' : 'Verify OTP & Sign In'}
                    </button>
                  </form>
                )}

                <div className="relative py-2">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-[#E5E2DC]" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="px-3 bg-white text-[#57534E]">or continue with</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  disabled={signingInGoogle}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors disabled:opacity-60 min-h-[42px]"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  <span>{signingInGoogle ? 'Opening Google Sign-In...' : 'Continue with Google'}</span>
                </button>
              </div>
            )}

            {/* REGISTRATION VIEW */}
            {activeTab === 'register' && (
              <form onSubmit={handleRegisterSubmit} className="space-y-4">
                {regOtpPreview && (
                  <div className="p-3 bg-[#FAF9F6] border border-[#1D4ED8]/35 rounded-lg text-xs text-[#18181B]">
                    <strong>Preview SMS Code (Dev Mode):</strong>{' '}
                    <span className="font-mono font-semibold text-[#1D4ED8] tracking-widest">
                      {regOtpPreview}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-medium text-[#57534E] mb-1">
                      Full Name
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      maxLength={80}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Riya Sharma"
                      className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-medium text-[#57534E] mb-1">
                      Email ID
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      maxLength={160}
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="riya@example.com"
                      className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-password" className="block text-xs font-medium text-[#57534E] mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="reg-password"
                        type={showRegPwd ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Min 8 chars, A-z, 0-9, !@#"
                        className="w-full px-3 py-2 pr-9 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPwd((p) => !p)}
                        aria-label={showRegPwd ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#57534E] hover:text-[#18181B]"
                      >
                        {showRegPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-confirm" className="block text-xs font-medium text-[#57534E] mb-1">
                      Confirm Password
                    </label>
                    <input
                      id="reg-confirm"
                      type={showRegPwd ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#57534E]">
                  <span className={passwordCheck.checks.minLength ? 'text-[#15803D] font-medium' : ''}>
                    {passwordCheck.checks.minLength ? '✓' : '○'} 8+ chars
                  </span>
                  <span className={passwordCheck.checks.hasUpper ? 'text-[#15803D] font-medium' : ''}>
                    {passwordCheck.checks.hasUpper ? '✓' : '○'} Uppercase
                  </span>
                  <span className={passwordCheck.checks.hasLower ? 'text-[#15803D] font-medium' : ''}>
                    {passwordCheck.checks.hasLower ? '✓' : '○'} Lowercase
                  </span>
                  <span className={passwordCheck.checks.hasDigit ? 'text-[#15803D] font-medium' : ''}>
                    {passwordCheck.checks.hasDigit ? '✓' : '○'} Number
                  </span>
                  <span className={passwordCheck.checks.hasSpecial ? 'text-[#15803D] font-medium' : ''}>
                    {passwordCheck.checks.hasSpecial ? '✓' : '○'} Special char
                  </span>
                </div>

                {/* 10-digit Phone + OTP */}
                <div className="p-3.5 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="reg-phone" className="text-xs font-medium text-[#18181B]">
                      10-Digit Mobile Number (OTP Verification Required)
                    </label>
                    {verifiedPhoneNumber && verifiedPhoneNumber === regPhone && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D]">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Verified
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="reg-phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      required
                      value={regPhone}
                      onChange={(e) => {
                        const digits = normalizePhone10(e.target.value).slice(0, 10);
                        setRegPhone(digits);
                        if (digits !== verifiedPhoneNumber) {
                          setRegPhoneProofToken(null);
                          setVerifiedPhoneNumber(null);
                        }
                      }}
                      placeholder="10-digit mobile number"
                      className="flex-1 px-3 py-2 text-sm font-mono bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <button
                      type="button"
                      onClick={handleSendRegOtp}
                      disabled={sendingOtp || !isValidPhone10(regPhone)}
                      className="px-4 py-2 text-xs font-medium bg-[#18181B] text-white rounded-lg hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
                    >
                      {sendingOtp ? 'Sending...' : regOtpChallengeId ? 'Resend OTP' : 'Send OTP'}
                    </button>
                  </div>

                  {regOtpChallengeId && verifiedPhoneNumber !== regPhone && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="reg-otp"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={regOtpInput}
                        onChange={(e) => setRegOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit OTP"
                        className="flex-1 px-3 py-2 text-sm font-mono tracking-widest bg-white border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyRegOtp}
                        disabled={verifyingOtp || regOtpInput.length !== 6}
                        className="px-4 py-2 text-xs font-medium bg-[#15803D] text-white rounded-lg hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                      >
                        {verifyingOtp ? 'Verifying...' : 'Verify OTP'}
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting || !regPhoneProofToken || !passwordCheck.valid}
                  className="w-full py-2.5 text-sm font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors disabled:opacity-50 min-h-[42px]"
                >
                  {submitting ? 'Creating Account...' : 'Create Account'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
