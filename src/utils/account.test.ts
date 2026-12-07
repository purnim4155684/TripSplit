import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getProfileCompletionStatus,
  isValidEmail,
  isValidPhone10,
  normalizePhone10,
  parseLoginIdentifier,
  requiresAccountOnboarding,
  validateStrongPassword,
} from './account';

test('strict 10-digit phone validation accepts exactly 10 digits and rejects shorter/longer/letters', () => {
  assert.equal(isValidPhone10('9876543210'), true);
  assert.equal(isValidPhone10('987654321'), false);
  assert.equal(isValidPhone10('98765432101'), false);
  assert.equal(isValidPhone10('98765abc10'), false);
  assert.equal(isValidPhone10('+919876543210'), false);
  assert.equal(normalizePhone10('98765-43210'), '9876543210');
});

test('strong password validation enforces length and character classes', () => {
  assert.equal(validateStrongPassword('Short1!').valid, false);
  assert.equal(validateStrongPassword('lowercase1!').valid, false);
  assert.equal(validateStrongPassword('UPPERCASE1!').valid, false);
  assert.equal(validateStrongPassword('NoNumber!').valid, false);
  assert.equal(validateStrongPassword('NoSpecial123').valid, false);
  assert.equal(validateStrongPassword('TripSplit@2026').valid, true);
});

test('login identifier parser distinguishes email vs 10-digit phone vs invalid', () => {
  assert.deepEqual(parseLoginIdentifier('USER@Example.com'), {
    type: 'email',
    value: 'user@example.com',
  });
  assert.deepEqual(parseLoginIdentifier('98765 43210'), {
    type: 'phone',
    value: '9876543210',
  });
  assert.equal(parseLoginIdentifier('12345').type, 'invalid');
  assert.equal(parseLoginIdentifier('bad-email@').type, 'invalid');
  assert.equal(isValidEmail('valid.user+1@tripsplit.app'), true);
});

test('profile completion status flags missing contact and payment details for Dashboard alert', () => {
  const empty = getProfileCompletionStatus({
    phone: null,
    phoneVerified: false,
    emergencyContact: null,
    paymentHandle: null,
  });
  assert.equal(empty.needsUpdate, true);
  assert.equal(empty.missingContactDetails, true);
  assert.equal(empty.missingPaymentDetails, true);
  assert.equal(empty.missingLabels.length, 3);

  const missingPaymentOnly = getProfileCompletionStatus({
    phone: '9876543210',
    phoneVerified: true,
    emergencyContact: 'Father - 9811122233',
    paymentHandle: '',
  });
  assert.equal(missingPaymentOnly.needsUpdate, true);
  assert.equal(missingPaymentOnly.missingContactDetails, false);
  assert.equal(missingPaymentOnly.missingPaymentDetails, true);

  const complete = getProfileCompletionStatus({
    phone: '9876543210',
    phoneVerified: true,
    emergencyContact: 'Father - 9811122233',
    paymentHandle: 'aman@upi',
  });
  assert.equal(complete.needsUpdate, false);
  assert.equal(complete.missingLabels.length, 0);
});

test('post-Google onboarding guard blocks Dashboard until all mandatory registration fields and password are set', () => {
  assert.equal(requiresAccountOnboarding(null, ['google.com']), true);
  assert.equal(
    requiresAccountOnboarding(
      {
        onboardingCompleted: false,
        phone: null,
        emergencyContact: null,
        paymentHandle: null,
        hasPassword: false,
      },
      ['google.com'],
    ),
    true,
  );
  assert.equal(
    requiresAccountOnboarding(
      {
        onboardingCompleted: true,
        phone: '9876543210',
        emergencyContact: 'Father - 9811122233',
        paymentHandle: 'aman@upi',
        hasPassword: false,
      },
      ['google.com'],
    ),
    true,
  );
  assert.equal(
    requiresAccountOnboarding(
      {
        onboardingCompleted: true,
        phone: '9876543210',
        emergencyContact: null,
        paymentHandle: 'aman@upi',
        hasPassword: true,
      },
      ['google.com', 'password'],
    ),
    true,
  );
  assert.equal(
    requiresAccountOnboarding(
      {
        onboardingCompleted: true,
        phone: '9876543210',
        emergencyContact: 'Father - 9811122233',
        paymentHandle: '',
        hasPassword: true,
      },
      ['google.com', 'password'],
    ),
    true,
  );
  assert.equal(
    requiresAccountOnboarding(
      {
        onboardingCompleted: true,
        phone: '9876543210',
        emergencyContact: 'Father - 9811122233',
        paymentHandle: 'aman@upi',
        hasPassword: true,
      },
      ['google.com', 'password'],
    ),
    false,
  );
});
