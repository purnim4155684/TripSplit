import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { CurrencyCode, SettlementTransfer, TripMember } from '../types/trip';
import { formatMoneyPrecise, fromMinorUnits, toMinorUnits } from '../utils/finance';

interface SettlementModalProps {
  isOpen: boolean;
  currency: CurrencyCode;
  members: TripMember[];
  pendingTransfers: SettlementTransfer[];
  prefill?: {
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
  } | null;
  onClose: () => void;
  onSubmitSettlement: (input: {
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
    occurredAt: string;
    notes?: string;
  }) => Promise<void>;
}

export function SettlementModal({
  isOpen,
  currency,
  members,
  pendingTransfers,
  prefill,
  onClose,
  onSubmitSettlement,
}: SettlementModalProps) {
  const defaultFrom =
    prefill?.fromMemberId ||
    pendingTransfers[0]?.fromMemberId ||
    members[0]?.id ||
    '';
  const defaultTo =
    prefill?.toMemberId ||
    pendingTransfers[0]?.toMemberId ||
    members.find((m) => m.id !== defaultFrom)?.id ||
    '';

  const [fromMemberId, setFromMemberId] = useState(defaultFrom);
  const [toMemberId, setToMemberId] = useState(defaultTo);
  const [amountInput, setAmountInput] = useState('');
  const [occurredAtLocal, setOccurredAtLocal] = useState(
    new Date().toISOString().slice(0, 16),
  );
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const nextFrom =
      prefill?.fromMemberId ||
      pendingTransfers[0]?.fromMemberId ||
      members[0]?.id ||
      '';
    const nextTo =
      prefill?.toMemberId ||
      pendingTransfers.find((t) => t.fromMemberId === nextFrom)?.toMemberId ||
      members.find((m) => m.id !== nextFrom)?.id ||
      '';
    setFromMemberId(nextFrom);
    setToMemberId(nextTo);
    setAmountInput(
      prefill && prefill.amountMinor > 0
        ? String(fromMinorUnits(prefill.amountMinor, currency))
        : '',
    );
    setOccurredAtLocal(new Date().toISOString().slice(0, 16));
    setNotes('');
    setError(null);
  }, [isOpen, prefill, members, pendingTransfers, currency]);

  const matchingSuggested = useMemo(
    () =>
      pendingTransfers.find(
        (t) => t.fromMemberId === fromMemberId && t.toMemberId === toMemberId,
      ) ?? null,
    [pendingTransfers, fromMemberId, toMemberId],
  );

  if (!isOpen) return null;

  const recipientOptions = members.filter((m) => m.id !== fromMemberId);

  function handleFromChange(nextFromId: string) {
    setFromMemberId(nextFromId);
    if (toMemberId === nextFromId) {
      const fallback = members.find((m) => m.id !== nextFromId)?.id ?? '';
      setToMemberId(fallback);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!fromMemberId || !toMemberId) {
      setError('Select both who paid and who received the payment.');
      return;
    }
    if (fromMemberId === toMemberId) {
      setError('Payer and recipient must be different members.');
      return;
    }

    const amountMajor = Number(amountInput);
    const amountMinor = toMinorUnits(amountMajor, currency);
    if (!Number.isFinite(amountMajor) || amountMinor <= 0) {
      setError('Enter a valid settlement amount greater than 0.');
      return;
    }

    const parsed = new Date(occurredAtLocal);
    const occurredAtIso = Number.isNaN(parsed.getTime())
      ? new Date().toISOString()
      : parsed.toISOString();

    setSubmitting(true);
    try {
      await onSubmitSettlement({
        fromMemberId,
        toMemberId,
        amountMinor,
        occurredAt: occurredAtIso,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record settlement.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settlement-modal-title"
    >
      <div className="bg-white w-full md:max-w-lg rounded-t-2xl md:rounded-xl border border-[#E5E2DC] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center justify-between gap-2">
          <div>
            <h2 id="settlement-modal-title" className="text-lg font-semibold text-[#18181B]">
              Record En-Route Settlement
            </h2>
            <p className="text-xs text-[#57534E]">
              Log a member-to-member payment before the trip ends to adjust split balances immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settlement modal"
            className="p-2 text-[#57534E] hover:text-[#18181B] rounded-lg"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          {pendingTransfers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#57534E]">
                Quick-fill from pending balances
              </div>
              <div className="flex flex-wrap gap-1.5">
                {pendingTransfers.map((t) => (
                  <button
                    key={`${t.fromMemberId}-${t.toMemberId}`}
                    type="button"
                    onClick={() => {
                      setFromMemberId(t.fromMemberId);
                      setToMemberId(t.toMemberId);
                      setAmountInput(String(fromMinorUnits(t.amountMinor, currency)));
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[#FAF9F6] border border-[#E5E2DC] rounded-md hover:border-[#1D4ED8] text-[#18181B]"
                  >
                    <span>{t.fromName}</span>
                    <ArrowRight className="w-3 h-3 text-[#57534E]" aria-hidden="true" />
                    <span>{t.toName}:</span>
                    <span className="font-mono font-semibold">
                      {formatMoneyPrecise(t.amountMinor, currency)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="settle-from" className="block text-xs font-medium text-[#57534E] mb-1">
                Who Paid
              </label>
              <select
                id="settle-from"
                value={fromMemberId}
                onChange={(e) => handleFromChange(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="settle-to" className="block text-xs font-medium text-[#57534E] mb-1">
                Paid Whom
              </label>
              <select
                id="settle-to"
                value={toMemberId}
                onChange={(e) => setToMemberId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                {recipientOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="settle-amount" className="block text-xs font-medium text-[#57534E]">
                  Amount ({currency})
                </label>
                {matchingSuggested && (
                  <button
                    type="button"
                    onClick={() =>
                      setAmountInput(
                        String(fromMinorUnits(matchingSuggested.amountMinor, currency)),
                      )
                    }
                    className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
                  >
                    Full owed ({formatMoneyPrecise(matchingSuggested.amountMinor, currency)})
                  </button>
                )}
              </div>
              <input
                id="settle-amount"
                type="number"
                step={currency === 'JPY' ? '1' : '0.01'}
                min={currency === 'JPY' ? '1' : '0.01'}
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder={currency === 'JPY' ? '0' : '0.00'}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="settle-date" className="block text-xs font-medium text-[#57534E] mb-1">
                Payment Date &amp; Time
              </label>
              <input
                id="settle-date"
                type="datetime-local"
                required
                value={occurredAtLocal}
                onChange={(e) => setOccurredAtLocal(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="settle-notes" className="block text-xs font-medium text-[#57534E] mb-1">
              Note (optional)
            </label>
            <input
              id="settle-notes"
              type="text"
              maxLength={300}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. UPI transfer at Jaipur lunch stop"
              className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>

          <div className="pt-2 border-t border-[#E5E2DC] flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || members.length < 2}
              className="px-5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Confirm Settlement'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
