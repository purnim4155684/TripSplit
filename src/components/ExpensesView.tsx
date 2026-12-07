import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { CurrencyCode, Expense, ExpenseCategory, TripMember } from '../types/trip';
import { EXPENSE_CATEGORIES, formatMoneyPrecise } from '../utils/finance';

interface ExpensesViewProps {
  currency: CurrencyCode;
  members: TripMember[];
  expenses: Expense[];
  isEditable: boolean;
  currentUid: string;
  isCurrentUserAdmin: boolean;
  onOpenAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expenseId: string) => Promise<void> | void;
}

const CATEGORY_LABELS: Record<ExpenseCategory | 'all', string> = {
  all: 'All',
  stay: 'Stay',
  food: 'Food',
  transport: 'Transport',
  activities: 'Activities',
  shopping: 'Shopping',
  other: 'Other',
};

export function ExpensesView({
  currency,
  members,
  expenses,
  isEditable,
  currentUid,
  isCurrentUserAdmin,
  onOpenAddExpense,
  onEditExpense,
  onDeleteExpense,
}: ExpensesViewProps) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<ExpenseCategory | 'all'>('all');
  const [payerFilter, setPayerFilter] = useState<string>('all');

  const memberNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of members) map[m.id] = m.displayName;
    return map;
  }, [members]);

  const filtered = useMemo(() => {
    return [...expenses]
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .filter((exp) => {
        if (catFilter !== 'all' && exp.category !== catFilter) return false;
        if (payerFilter !== 'all' && exp.paidByMemberId !== payerFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const payerName = (memberNames[exp.paidByMemberId] ?? '').toLowerCase();
          if (
            !exp.title.toLowerCase().includes(q) &&
            !payerName.includes(q) &&
            !(exp.notes ?? '').toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      });
  }, [expenses, catFilter, payerFilter, search, memberNames]);

  const filteredTotalMinor = filtered.reduce((acc, e) => acc + e.amountMinor, 0);

  return (
    <section className="space-y-5" aria-label="Trip expenses ledger">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#18181B]">Expense Ledger</h2>
          <p className="text-sm text-[#57534E]">
            {filtered.length} entries totaling{' '}
            <span className="font-mono tabular-nums font-medium text-[#18181B]">
              {formatMoneyPrecise(filteredTotalMinor, currency)}
            </span>
          </p>
        </div>

        {isEditable && (
          <button
            type="button"
            onClick={onOpenAddExpense}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors whitespace-nowrap min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Log Expense</span>
          </button>
        )}
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg overflow-x-auto">
          {(['all', ...EXPENSE_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                catFilter === cat
                  ? 'bg-[#18181B] text-white'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#57534E] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or payer..."
              aria-label="Search expenses"
              className="pl-8 pr-3 py-1.5 text-xs bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8] w-full sm:w-52 min-h-[36px]"
            />
          </div>

          <select
            value={payerFilter}
            onChange={(e) => setPayerFilter(e.target.value)}
            aria-label="Filter by payer"
            className="px-3 py-1.5 text-xs bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8] min-h-[36px]"
          >
            <option value="all">All payers</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                Paid by {m.displayName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-[#18181B]">
            {expenses.length === 0
              ? 'No shared expenses logged yet.'
              : 'No expenses match your current filters.'}
          </p>
          <p className="text-xs text-[#57534E]">
            {expenses.length === 0
              ? 'Add hotel bookings, meals, or transport fares to track running balances automatically.'
              : 'Try clearing the category or search filter.'}
          </p>
          {isEditable && expenses.length === 0 && (
            <button
              type="button"
              onClick={onOpenAddExpense}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A]"
            >
              Log First Expense
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-[#E5E2DC] rounded-xl divide-y divide-[#E5E2DC]">
          {filtered.map((exp) => {
            const payerName = memberNames[exp.paidByMemberId] ?? 'Unknown';
            const participantNames = exp.shares
              .map((s) => memberNames[s.memberId] ?? 'Member')
              .join(', ');
            const canDelete =
              isEditable && (isCurrentUserAdmin || exp.createdByUid === currentUid);

            return (
              <div
                key={exp.id}
                className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF9F6]/60 transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
                    <span>{CATEGORY_LABELS[exp.category]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {exp.occurredAt.slice(0, 10)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Paid by {payerName}</span>
                    {exp.isFixedAdvance && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#1D4ED8] font-medium">Fixed advance</span>
                      </>
                    )}
                    {exp.adminOverrideMemberIds.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#18181B]">Admin override applied</span>
                      </>
                    )}
                  </div>

                  <h3 className="text-sm sm:text-base font-semibold text-[#18181B] truncate">
                    {exp.title}
                  </h3>

                  <p className="text-xs text-[#57534E]">
                    Split ({exp.splitType}) among {exp.shares.length}: {participantNames}
                  </p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="text-left sm:text-right">
                    <div className="text-base font-mono tabular-nums font-semibold text-[#18181B]">
                      {formatMoneyPrecise(exp.amountMinor, currency)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#57534E]">
                      {exp.splitType === 'equal' && exp.shares[0]
                        ? `${formatMoneyPrecise(exp.shares[0].amountMinor, currency)} / person`
                        : 'Custom shares'}
                    </div>
                  </div>

                  {canDelete && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditExpense(exp)}
                        aria-label={`Edit ${exp.title}`}
                        className="p-2 text-[#57534E] hover:text-[#1D4ED8] border border-[#E5E2DC] rounded-lg min-h-[36px] min-w-[36px] flex items-center justify-center"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteExpense(exp.id)}
                        aria-label={`Delete ${exp.title}`}
                        className="p-2 text-[#57534E] hover:text-[#B91C1C] border border-[#E5E2DC] rounded-lg min-h-[36px] min-w-[36px] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
