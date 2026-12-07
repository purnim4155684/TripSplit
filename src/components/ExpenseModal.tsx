import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, ShieldAlert, Sparkles, X } from 'lucide-react';
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  ExpenseDecisionAnalysis,
  SplitType,
  TripMember,
} from '../types/trip';
import {
  computeEqualSplitShares,
  EXPENSE_CATEGORIES,
  formatMoneyPrecise,
  fromMinorUnits,
  isMemberEligibleAt,
  resolveExactSplitShares,
  toMinorUnits,
  validateExactSplitShares,
} from '../utils/finance';

interface ExpenseModalProps {
  isOpen: boolean;
  currency: CurrencyCode;
  members: TripMember[];
  currentUserMemberId: string;
  isCurrentUserAdmin: boolean;
  defaultDateIso?: string;
  initialExpense?: Expense | null;
  onClose: () => void;
  onSubmitExpense: (
    expense: Omit<Expense, 'id' | 'createdByUid' | 'createdAt'>,
    editingExpenseId?: string,
  ) => Promise<void> | void;
}

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  stay: 'Stay',
  food: 'Food',
  transport: 'Transport',
  activities: 'Activities',
  shopping: 'Shopping',
  other: 'Other',
};

export function ExpenseModal({
  isOpen,
  currency,
  members,
  currentUserMemberId,
  isCurrentUserAdmin,
  defaultDateIso,
  initialExpense = null,
  onClose,
  onSubmitExpense,
}: ExpenseModalProps) {
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [occurredAtLocal, setOccurredAtLocal] = useState(
    (defaultDateIso || new Date().toISOString()).slice(0, 16),
  );
  const [paidByMemberId, setPaidByMemberId] = useState(
    currentUserMemberId || members[0]?.id || '',
  );
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [isFixedAdvance, setIsFixedAdvance] = useState(false);
  const [notes, setNotes] = useState('');

  // Selected participants & admin overrides
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [overrideIds, setOverrideIds] = useState<string[]>([]);
  const [exactAmounts, setExactAmounts] = useState<Record<string, string>>({});

  // Gemini Decisions API triage state
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<ExpenseDecisionAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isEditing = Boolean(initialExpense);

  const occurredIso = useMemo(() => {
    const parsed = new Date(occurredAtLocal);
    return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  }, [occurredAtLocal]);

  // Eligibility at occurredIso
  const eligibilityMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const m of members) {
      map[m.id] = isMemberEligibleAt(m, occurredIso);
    }
    return map;
  }, [members, occurredIso]);

  // Reset or populate form when opened
  useEffect(() => {
    if (!isOpen) return;
    setAnalysis(null);
    setAnalysisError(null);
    setSubmitError(null);

    if (initialExpense) {
      setTitle(initialExpense.title);
      setAmountInput(String(fromMinorUnits(initialExpense.amountMinor, currency)));
      setCategory(initialExpense.category);
      setOccurredAtLocal(initialExpense.occurredAt.slice(0, 16));
      setPaidByMemberId(initialExpense.paidByMemberId);
      setSplitType(initialExpense.splitType);
      setIsFixedAdvance(initialExpense.isFixedAdvance);
      setNotes(initialExpense.notes ?? '');
      const savedSelected = initialExpense.shares.map((s) => s.memberId);
      setSelectedIds(savedSelected);
      setOverrideIds(initialExpense.adminOverrideMemberIds ?? []);
      const seededExact: Record<string, string> = {};
      for (const s of initialExpense.shares) {
        seededExact[s.memberId] = String(fromMinorUnits(s.amountMinor, currency));
      }
      setExactAmounts(seededExact);
      return;
    }

    const initIso = defaultDateIso || new Date().toISOString();
    setTitle('');
    setAmountInput('');
    setCategory('food');
    setOccurredAtLocal(initIso.slice(0, 16));
    setPaidByMemberId(currentUserMemberId || members[0]?.id || '');
    setSplitType('equal');
    setIsFixedAdvance(false);
    setNotes('');
    setOverrideIds([]);
    setExactAmounts({});
    setSelectedIds(members.filter((m) => isMemberEligibleAt(m, initIso)).map((m) => m.id));
  }, [isOpen, initialExpense, currentUserMemberId, members, defaultDateIso, currency]);

  if (!isOpen) return null;

  const amountMinor = toMinorUnits(Number(amountInput), currency);

  const equalShares = computeEqualSplitShares(amountMinor, selectedIds);
  const equalShareMap: Record<string, number> = {};
  for (const s of equalShares) {
    equalShareMap[s.memberId] = s.amountMinor;
  }

  const exactSharesList = resolveExactSplitShares(
    selectedIds,
    exactAmounts,
    equalShares,
    currency,
  );
  const exactValidation = validateExactSplitShares(amountMinor, exactSharesList);

  function handleDateChange(nextLocal: string) {
    setOccurredAtLocal(nextLocal);
    const parsed = new Date(nextLocal);
    const nextIso = Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
    // Automatically re-apply date-based eligibility (late joiners / early leavers) while keeping active admin overrides
    setSelectedIds(
      members
        .filter((m) => isMemberEligibleAt(m, nextIso) || overrideIds.includes(m.id))
        .map((m) => m.id),
    );
  }

  function handleSwitchSplitType(nextType: SplitType) {
    if (nextType === 'exact') {
      setExactAmounts((prev) => {
        const next = { ...prev };
        for (const s of equalShares) {
          if (next[s.memberId] === undefined) {
            next[s.memberId] = String(fromMinorUnits(s.amountMinor, currency));
          }
        }
        return next;
      });
    }
    setSplitType(nextType);
  }

  function toggleParticipant(memberId: string) {
    const isEligible = eligibilityMap[memberId];
    if (!isEligible) {
      if (!isCurrentUserAdmin) return;
      if (overrideIds.includes(memberId)) {
        setOverrideIds((prev) => prev.filter((id) => id !== memberId));
        setSelectedIds((prev) => prev.filter((id) => id !== memberId));
      } else {
        setOverrideIds((prev) => [...prev, memberId]);
        setSelectedIds((prev) => (prev.includes(memberId) ? prev : [...prev, memberId]));
      }
      return;
    }
    setSelectedIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  }

  async function handleSmartAnalyze() {
    if (!title.trim()) {
      setAnalysisError('Enter an expense title first so Gemini Decision 1 can analyze it.');
      return;
    }
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const res = await fetch('/api/decisions/analyze-expense', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          notes: notes.trim(),
          amountMajor: Number(amountInput) || null,
          currency,
          participantCount: selectedIds.length,
          totalMemberCount: members.length,
          isFixedAdvance,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Expense analysis failed.');
      }
      setAnalysis(data as ExpenseDecisionAnalysis);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Unable to analyze expense.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    if (!title.trim()) {
      setSubmitError('Please enter an expense title.');
      return;
    }
    if (amountMinor <= 0) {
      setSubmitError('Please enter a valid positive amount.');
      return;
    }
    if (!paidByMemberId) {
      setSubmitError('Please choose who paid.');
      return;
    }
    if (selectedIds.length === 0) {
      setSubmitError('Select at least one person to split this expense with.');
      return;
    }

    const finalShares = splitType === 'equal' ? equalShares : exactSharesList;
    if (splitType === 'exact' && !exactValidation.valid) {
      setSubmitError(
        `Exact split amounts must sum to ${formatMoneyPrecise(amountMinor, currency)} (difference: ${formatMoneyPrecise(exactValidation.diffMinor, currency)}).`,
      );
      return;
    }

    setSubmitting(true);
    try {
      await onSubmitExpense(
        {
          title: title.trim(),
          amountMinor,
          category,
          occurredAt: occurredIso,
          paidByMemberId,
          splitType,
          shares: finalShares,
          isFixedAdvance,
          adminOverrideMemberIds: overrideIds.filter((id) => selectedIds.includes(id)),
          notes: notes.trim() || undefined,
        },
        initialExpense?.id,
      );
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save expense.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
    >
      <div className="bg-white w-full md:max-w-2xl rounded-t-2xl md:rounded-xl border border-[#E5E2DC] max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center justify-between">
          <div>
            <h2 id="expense-modal-title" className="text-lg font-semibold text-[#18181B]">
              {isEditing ? 'Edit Shared Expense' : 'Log Shared Expense'}
            </h2>
            <p className="text-xs text-[#57534E]">
              Late joiners and early leavers are automatically filtered by expense date
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close expense modal"
            className="p-2 text-[#57534E] hover:text-[#18181B] rounded-lg min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-5">
          {submitError && (
            <div className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C]" role="alert">
              {submitError}
            </div>
          )}

          {/* Title + Smart Decisions API Button */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="exp-title" className="block text-xs font-medium text-[#57534E]">
                Expense Title
              </label>
              <button
                type="button"
                onClick={handleSmartAnalyze}
                disabled={analyzing}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8] hover:text-[#1E3A8A] disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{analyzing ? 'Analyzing...' : 'Smart Categorize & Check'}</span>
              </button>
            </div>
            <input
              id="exp-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Jaipur Hotel Booking or Chokhi Dhani Dinner"
              className="w-full px-3.5 py-2.5 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
            />

            {analysisError && (
              <p className="text-xs text-[#B91C1C]" role="alert">
                {analysisError}
              </p>
            )}

            {analysis && (
              <div className="p-3.5 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {analysis.isSharedGroupExpense ? (
                      <CheckCircle2 className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-[#B91C1C]" aria-hidden="true" />
                    )}
                    <span className="font-semibold text-[#18181B]">
                      {analysis.isSharedGroupExpense
                        ? 'Likely Shared Group Expense'
                        : 'Possible Personal Purchase'}
                    </span>
                    <span className="font-mono tabular-nums text-[#57534E]">
                      ({Math.round(analysis.sharedConfidence * 100)}% confidence)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCategory(analysis.suggestedCategory)}
                    className="px-2.5 py-1 text-xs font-medium bg-[#1D4ED8] text-white rounded hover:bg-[#1E3A8A]"
                  >
                    Apply &ldquo;{CATEGORY_LABELS[analysis.suggestedCategory]}&rdquo; (
                    {Math.round(analysis.categoryConfidence * 100)}%)
                  </button>
                </div>
                <p className="text-[#57534E]">
                  Review tier: <strong className="text-[#18181B]">{analysis.reviewLevelLabel}</strong>
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="exp-amount" className="block text-xs font-medium text-[#57534E] mb-1">
                Amount ({currency})
              </label>
              <input
                id="exp-amount"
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
              <label htmlFor="exp-category" className="block text-xs font-medium text-[#57534E] mb-1">
                Category
              </label>
              <select
                id="exp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-date" className="block text-xs font-medium text-[#57534E] mb-1">
                Date &amp; Time
              </label>
              <input
                id="exp-date"
                type="datetime-local"
                required
                value={occurredAtLocal}
                onChange={(e) => handleDateChange(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label htmlFor="exp-payer" className="block text-xs font-medium text-[#57534E] mb-1">
                Paid By
              </label>
              <select
                id="exp-payer"
                value={paidByMemberId}
                onChange={(e) => setPaidByMemberId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2.5 px-3 py-2 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg cursor-pointer min-h-[40px]">
              <input
                type="checkbox"
                checked={isFixedAdvance}
                onChange={(e) => setIsFixedAdvance(e.target.checked)}
                className="w-4 h-4 accent-[#1D4ED8]"
              />
              <span className="text-xs font-medium text-[#18181B]">
                Fixed / Advance Cost (hotel, tickets, cab booking)
              </span>
            </label>
          </div>

          {/* Split Type Toggle */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#57534E]">
                Split Method &amp; Participants ({selectedIds.length} selected)
              </span>
              <div className="inline-flex p-0.5 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg">
                <button
                  type="button"
                  onClick={() => handleSwitchSplitType('equal')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    splitType === 'equal'
                      ? 'bg-[#18181B] text-white'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  Equal Split
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchSplitType('exact')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    splitType === 'exact'
                      ? 'bg-[#18181B] text-white'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  Exact Amounts
                </button>
              </div>
            </div>

            <div className="border border-[#E5E2DC] rounded-xl divide-y divide-[#E5E2DC]">
              {members.map((m) => {
                const eligible = eligibilityMap[m.id];
                const isSelected = selectedIds.includes(m.id);
                const isOverridden = overrideIds.includes(m.id);
                const disabled = !eligible && !isCurrentUserAdmin;

                const statusNote = !eligible
                  ? Date.parse(occurredIso) < Date.parse(m.joinedAt)
                    ? `Joined later (${m.joinedAt.slice(0, 10)})`
                    : `Left earlier (${m.leftAt?.slice(0, 10) ?? ''})`
                  : null;

                return (
                  <div
                    key={m.id}
                    className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 ${
                      !eligible ? 'bg-[#FAF9F6]' : 'bg-white'
                    }`}
                  >
                    <label
                      className={`flex items-center gap-3 flex-1 min-h-[36px] ${
                        disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={disabled}
                        onChange={() => toggleParticipant(m.id)}
                        className="w-4 h-4 accent-[#1D4ED8]"
                      />
                      <div>
                        <div className="text-sm font-medium text-[#18181B]">
                          {m.displayName}
                          {m.id === paidByMemberId && (
                            <span className="text-xs font-normal text-[#57534E]"> · Payer</span>
                          )}
                        </div>
                        {statusNote && (
                          <div className="text-[11px] text-[#57534E]">
                            {statusNote}
                            {isCurrentUserAdmin
                              ? isOverridden
                                ? ' · Admin override active'
                                : ' · Excluded by default (Admin can check to include)'
                              : ' · Excluded'}
                          </div>
                        )}
                      </div>
                    </label>

                    {isSelected && splitType === 'equal' && (
                      <span className="text-xs font-mono tabular-nums font-medium text-[#18181B]">
                        {formatMoneyPrecise(equalShareMap[m.id] ?? 0, currency)}
                      </span>
                    )}

                    {isSelected && splitType === 'exact' && (
                      <div className="flex items-center gap-1.5">
                        <label htmlFor={`exact-${m.id}`} className="sr-only">
                          Exact share for {m.displayName}
                        </label>
                        <input
                          id={`exact-${m.id}`}
                          type="number"
                          step={currency === 'JPY' ? '1' : '0.01'}
                          min="0"
                          value={
                            exactAmounts[m.id] ??
                            (equalShareMap[m.id] !== undefined
                              ? String(fromMinorUnits(equalShareMap[m.id], currency))
                              : '')
                          }
                          onChange={(e) =>
                            setExactAmounts((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                          className="w-28 px-2.5 py-1.5 text-right text-xs font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-md focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {splitType === 'exact' && amountMinor > 0 && (
              <div className="flex items-center justify-between text-xs px-1">
                <span className="text-[#57534E]">
                  Assigned total: <span className="font-mono tabular-nums">{formatMoneyPrecise(exactValidation.sumMinor, currency)}</span>
                </span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    exactValidation.valid ? 'text-[#15803D]' : 'text-[#B91C1C]'
                  }`}
                >
                  {exactValidation.valid
                    ? 'Exact match'
                    : `Remaining: ${formatMoneyPrecise(exactValidation.diffMinor, currency)}`}
                </span>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="exp-notes" className="block text-xs font-medium text-[#57534E] mb-1">
              Notes (optional)
            </label>
            <input
              id="exp-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Receipt reference or context"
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
              disabled={submitting}
              className="px-5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {submitting ? 'Saving...' : isEditing ? 'Update Expense' : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
