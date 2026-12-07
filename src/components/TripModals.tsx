import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { CurrencyCode, TravelMode, Trip } from '../types/trip';

interface CreateTripModalProps {
  isOpen: boolean;
  isSignedIn: boolean;
  onClose: () => void;
  onSignIn: () => void | Promise<void>;
  onCreateTrip: (input: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
    initialTravelMode: TravelMode;
  }) => Promise<void>;
}

export function CreateTripModal({
  isOpen,
  isSignedIn,
  onClose,
  onSignIn,
  onCreateTrip,
}: CreateTripModalProps) {
  const today = new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);

  const [name, setName] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(nextWeek);
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>('INR');
  const [initialTravelMode, setInitialTravelMode] = useState<TravelMode>('train');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !origin.trim() || !destination.trim()) {
      setError('Trip name, origin, and destination are required.');
      return;
    }
    if (endDate < startDate) {
      setError('End date must be on or after the start date.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateTrip({
        name: name.trim(),
        origin: origin.trim(),
        destination: destination.trim(),
        startDate,
        endDate,
        baseCurrency,
        initialTravelMode,
      });
      setName('');
      setOrigin('');
      setDestination('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create trip.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-trip-title"
    >
      <div className="bg-white w-full md:max-w-lg rounded-t-2xl md:rounded-xl border border-[#E5E2DC] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
          <div>
            <h2 id="create-trip-title" className="text-lg font-semibold text-[#18181B]">
              Create Collaborative Trip
            </h2>
            <p className="text-xs text-[#57534E]">
              Synced to Firestore with an invite join code for your group
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-[#57534E] hover:text-[#18181B] rounded-lg"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {!isSignedIn ? (
          <div className="p-6 space-y-4">
            <p className="text-sm text-[#57534E] leading-relaxed">
              Sign in with your email account to create a persistent trip ledger, generate a shareable invite link, and sync expenses with friends in real time.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A]"
              >
                Sign in with Email
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {error && (
              <p className="text-xs text-[#B91C1C]" role="alert">
                {error}
              </p>
            )}

            <div>
              <label htmlFor="new-trip-name" className="block text-xs font-medium text-[#57534E] mb-1">
                Trip Name
              </label>
              <input
                id="new-trip-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Himachal Monsoon Loop"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="new-trip-origin" className="block text-xs font-medium text-[#57534E] mb-1">
                  Origin City
                </label>
                <input
                  id="new-trip-origin"
                  type="text"
                  required
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                  placeholder="e.g. Chandigarh"
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div>
                <label htmlFor="new-trip-dest" className="block text-xs font-medium text-[#57534E] mb-1">
                  Destination City
                </label>
                <input
                  id="new-trip-dest"
                  type="text"
                  required
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="e.g. Manali"
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div>
                <label htmlFor="new-trip-start" className="block text-xs font-medium text-[#57534E] mb-1">
                  Start Date
                </label>
                <input
                  id="new-trip-start"
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div>
                <label htmlFor="new-trip-end" className="block text-xs font-medium text-[#57534E] mb-1">
                  End Date
                </label>
                <input
                  id="new-trip-end"
                  type="date"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div>
                <label htmlFor="new-trip-currency" className="block text-xs font-medium text-[#57534E] mb-1">
                  Base Currency
                </label>
                <select
                  id="new-trip-currency"
                  value={baseCurrency}
                  onChange={(e) => setBaseCurrency(e.target.value as CurrencyCode)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="JPY">JPY (¥)</option>
                </select>
              </div>

              <div>
                <label htmlFor="new-trip-mode" className="block text-xs font-medium text-[#57534E] mb-1">
                  Primary Travel Mode
                </label>
                <select
                  id="new-trip-mode"
                  value={initialTravelMode}
                  onChange={(e) => setInitialTravelMode(e.target.value as TravelMode)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                >
                  <option value="car">Car / Cab</option>
                  <option value="train">Train</option>
                  <option value="bus">Bus</option>
                  <option value="flight">Flight</option>
                  <option value="bike">Bike / Two-wheeler</option>
                  <option value="walk">Walking</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-[#E5E2DC] flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
              >
                {submitting ? 'Creating...' : 'Create Trip'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface JoinTripModalProps {
  isOpen: boolean;
  initialCode?: string;
  isSignedIn: boolean;
  onClose: () => void;
  onSignIn: () => void | Promise<void>;
  onJoinTrip: (code: string) => Promise<void>;
}

export function JoinTripModal({
  isOpen,
  initialCode = '',
  isSignedIn,
  onClose,
  onSignIn,
  onJoinTrip,
}: JoinTripModalProps) {
  const [code, setCode] = useState(initialCode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && initialCode) {
      setCode(initialCode);
    }
  }, [isOpen, initialCode]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!code.trim()) {
      setError('Enter the trip invite code.');
      return;
    }
    setSubmitting(true);
    try {
      await onJoinTrip(code.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join trip.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-trip-title"
    >
      <div className="bg-white w-full md:max-w-md rounded-t-2xl md:rounded-xl border border-[#E5E2DC] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
          <div>
            <h2 id="join-trip-title" className="text-lg font-semibold text-[#18181B]">
              Join Existing Trip
            </h2>
            <p className="text-xs text-[#57534E]">
              Enter a trip code to sync expenses from today forward
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-[#57534E] hover:text-[#18181B] rounded-lg"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {!isSignedIn ? (
          <div className="p-6 space-y-4">
            <p className="text-sm text-[#57534E] leading-relaxed">
              Sign in with your email account first to join a shared trip ledger using an invite code.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A]"
              >
                Sign in with Email
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {error && (
              <p className="text-xs text-[#B91C1C]" role="alert">
                {error}
              </p>
            )}

            <div>
              <label htmlFor="join-code-input" className="block text-xs font-medium text-[#57534E] mb-1">
                Trip Join Code
              </label>
              <input
                id="join-code-input"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. TRP4K9A2"
                className="w-full px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="pt-2 border-t border-[#E5E2DC] flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
              >
                {submitting ? 'Joining...' : 'Join Trip'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface TripSettingsModalProps {
  isOpen: boolean;
  trip: Trip;
  onClose: () => void;
  onSaveSettings: (patch: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
  }) => Promise<void> | void;
}

export function TripSettingsModal({
  isOpen,
  trip,
  onClose,
  onSaveSettings,
}: TripSettingsModalProps) {
  const [name, setName] = useState(trip.name);
  const [origin, setOrigin] = useState(trip.origin);
  const [destination, setDestination] = useState(trip.destination);
  const [startDate, setStartDate] = useState(trip.startDate);
  const [endDate, setEndDate] = useState(trip.endDate);
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>(trip.baseCurrency);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName(trip.name);
    setOrigin(trip.origin);
    setDestination(trip.destination);
    setStartDate(trip.startDate);
    setEndDate(trip.endDate);
    setBaseCurrency(trip.baseCurrency);
    setError(null);
  }, [isOpen, trip]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !origin.trim() || !destination.trim()) {
      setError('Trip name, origin, and destination are required.');
      return;
    }
    if (endDate < startDate) {
      setError('End date must be on or after the start date.');
      return;
    }
    setSubmitting(true);
    try {
      await onSaveSettings({
        name: name.trim(),
        origin: origin.trim(),
        destination: destination.trim(),
        startDate,
        endDate,
        baseCurrency,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update trip settings.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-settings-title"
    >
      <div className="bg-white w-full md:max-w-lg rounded-t-2xl md:rounded-xl border border-[#E5E2DC] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
          <div>
            <h2 id="trip-settings-title" className="text-lg font-semibold text-[#18181B]">
              Trip Settings (Admin)
            </h2>
            <p className="text-xs text-[#57534E]">
              Update trip metadata, dates, and display currency for all members
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trip settings"
            className="p-2 text-[#57534E] hover:text-[#18181B] rounded-lg"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <p className="text-xs text-[#B91C1C]" role="alert">
              {error}
            </p>
          )}

          <div>
            <label htmlFor="edit-trip-name" className="block text-xs font-medium text-[#57534E] mb-1">
              Trip Name
            </label>
            <input
              id="edit-trip-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-trip-origin" className="block text-xs font-medium text-[#57534E] mb-1">
                Origin City
              </label>
              <input
                id="edit-trip-origin"
                type="text"
                required
                maxLength={120}
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="edit-trip-dest" className="block text-xs font-medium text-[#57534E] mb-1">
                Destination City
              </label>
              <input
                id="edit-trip-dest"
                type="text"
                required
                maxLength={120}
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="edit-trip-start" className="block text-xs font-medium text-[#57534E] mb-1">
                Start Date
              </label>
              <input
                id="edit-trip-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="edit-trip-end" className="block text-xs font-medium text-[#57534E] mb-1">
                End Date
              </label>
              <input
                id="edit-trip-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="edit-trip-currency" className="block text-xs font-medium text-[#57534E] mb-1">
              Base Currency
            </label>
            <select
              id="edit-trip-currency"
              value={baseCurrency}
              onChange={(e) => setBaseCurrency(e.target.value as CurrencyCode)}
              className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="JPY">JPY (¥)</option>
            </select>
          </div>

          <div className="pt-2 border-t border-[#E5E2DC] flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

