import type { UserProfile } from '../types/trip';

export const PHONE_10_REGEX = /^\d{10}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Strips non-digit characters so users can type spaces or hyphens,
 * while strictly validating that the normalized phone number is exactly 10 digits.
 */
export function normalizePhone10(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function isValidPhone10(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return PHONE_10_REGEX.test(raw.trim());
}

export function isValidEmail(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  return trimmed.length <= 160 && EMAIL_REGEX.test(trimmed);
}

export interface PasswordValidationResult {
  valid: boolean;
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasDigit: boolean;
    hasSpecial: boolean;
  };
  error: string | null;
}

export function validateStrongPassword(password: string): PasswordValidationResult {
  const checks = {
    minLength: password.length >= 8 && password.length <= 128,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasDigit: /\d/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  if (password.length < 8) {
    return { valid: false, checks, error: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, checks, error: 'Password must be 128 characters or fewer.' };
  }
  if (!checks.hasUpper) {
    return { valid: false, checks, error: 'Password must include at least one uppercase letter.' };
  }
  if (!checks.hasLower) {
    return { valid: false, checks, error: 'Password must include at least one lowercase letter.' };
  }
  if (!checks.hasDigit) {
    return { valid: false, checks, error: 'Password must include at least one number.' };
  }
  if (!checks.hasSpecial) {
    return {
      valid: false,
      checks,
      error: 'Password must include at least one special character (e.g. !@#$%).',
    };
  }

  return { valid: true, checks, error: null };
}

/**
 * Classifies a login identifier as a 10-digit phone number, email address, or invalid.
 */
export function parseLoginIdentifier(raw: string):
  | { type: 'phone'; value: string }
  | { type: 'email'; value: string }
  | { type: 'invalid'; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { type: 'invalid', error: 'Enter your email address or 10-digit mobile number.' };
  }

  if (trimmed.includes('@')) {
    if (!isValidEmail(trimmed)) {
      return { type: 'invalid', error: 'Please enter a valid email address.' };
    }
    return { type: 'email', value: trimmed.toLowerCase() };
  }

  const digits = normalizePhone10(trimmed);
  if (PHONE_10_REGEX.test(digits) && /^[\d\s\-()+]+$/.test(trimmed)) {
    return { type: 'phone', value: digits };
  }

  return {
    type: 'invalid',
    error: 'Enter a valid email address or an exact 10-digit mobile number.',
  };
}

export interface ProfileCompletionStatus {
  hasValidPhone: boolean;
  hasEmergencyContact: boolean;
  hasPaymentDetails: boolean;
  missingContactDetails: boolean;
  missingPaymentDetails: boolean;
  needsUpdate: boolean;
  missingLabels: string[];
}

export function getProfileCompletionStatus(
  profile: Pick<UserProfile, 'phone' | 'phoneVerified' | 'emergencyContact' | 'paymentHandle'> | null | undefined,
): ProfileCompletionStatus {
  const hasValidPhone = Boolean(profile?.phone && isValidPhone10(profile.phone));
  const hasEmergencyContact = Boolean(profile?.emergencyContact && profile.emergencyContact.trim().length > 0);
  const hasPaymentDetails = Boolean(profile?.paymentHandle && profile.paymentHandle.trim().length > 0);

  const missingContactDetails = !hasValidPhone || !hasEmergencyContact;
  const missingPaymentDetails = !hasPaymentDetails;

  const missingLabels: string[] = [];
  if (!hasValidPhone) missingLabels.push('10-digit phone number');
  if (!hasEmergencyContact) missingLabels.push('emergency contact');
  if (!hasPaymentDetails) missingLabels.push('payment / UPI details');

  return {
    hasValidPhone,
    hasEmergencyContact,
    hasPaymentDetails,
    missingContactDetails,
    missingPaymentDetails,
    needsUpdate: missingContactDetails || missingPaymentDetails,
    missingLabels,
  };
}

/**
 * Determines whether a signed-in user must complete first-time registration / post-Google setup
 * (10-digit phone, emergency contact, payment/UPI handle, and account password)
 * before being redirected to the Dashboard.
 */
export function requiresAccountOnboarding(
  profile:
    | Pick<
        UserProfile,
        'onboardingCompleted' | 'phone' | 'emergencyContact' | 'paymentHandle' | 'hasPassword'
      >
    | null
    | undefined,
  firebaseProviderIds: string[] = [],
): boolean {
  if (!profile) return true;
  const hasPasswordProvider =
    Boolean(profile.hasPassword) || firebaseProviderIds.includes('password');
  const hasValidPhone = Boolean(profile.phone && isValidPhone10(profile.phone));
  const hasEmergency = Boolean(profile.emergencyContact && profile.emergencyContact.trim().length > 0);
  const hasPayment = Boolean(profile.paymentHandle && profile.paymentHandle.trim().length > 0);
  return !(
    profile.onboardingCompleted &&
    hasPasswordProvider &&
    hasValidPhone &&
    hasEmergency &&
    hasPayment
  );
}
