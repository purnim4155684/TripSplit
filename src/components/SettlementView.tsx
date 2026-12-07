import { useState } from 'react';
import { ArrowRight, Check, Copy, HandCoins, Lock, Trash2, Unlock } from 'lucide-react';
import type {
  CurrencyCode,
  ExpenseCategory,
  SettlementRecord,
  TripAnalytics,
  TripMember,
  TripStatus,
} from '../types/trip';
import { formatMoney, formatMoneyPrecise } from '../utils/finance';

interface SettlementViewProps {
  tripName: string;
  currency: CurrencyCode;
  status: TripStatus;
  members: TripMember[];
  settlementRecords: SettlementRecord[];
  analytics: TripAnalytics;
  currentUid: string;
  isCurrentUserAdmin: boolean;
  onOpenSettlementModal: (prefill?: {
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
  }) => void;
  onDeleteSettlement: (settlementId: string) => Promise<void> | void;
  onToggleTripStatus: (nextStatus: TripStatus) => Promise<void> | void;
}

const CATEGORY_META: Record<ExpenseCategory, { label: string; color: string }> = {
  stay: { label: 'Stay', color: '#1D4ED8' },
  food: { label: 'Food', color: '#15803D' },
  transport: { label: 'Transport', color: '#B45309' },
  activities: { label: 'Activities', color: '#0F766E' },
  shopping: { label: 'Shopping', color: '#7C3AED' },
  other: { label: 'Other', color: '#57534E' },
};

export function SettlementView({
  tripName,
  currency,
  status,
  members,
  settlementRecords,
  analytics,
  currentUid,
  isCurrentUserAdmin,
  onOpenSettlementModal,
  onDeleteSettlement,
  onToggleTripStatus,
}: SettlementViewProps) {
  const [toggling, setToggling] = useState(false);
  const [copied, setCopied] = useState(false);

  const memberNames: Record<string, string> = {};
  for (const m of members) memberNames[m.id] = m.displayName;

  async function handleStatusToggle() {
    setToggling(true);
    try {
      await onToggleTripStatus(status === 'active' ? 'closed' : 'active');
    } finally {
      setToggling(false);
    }
  }

  function handleCopySummary() {
    const lines = [
      `${tripName} — Settlement Summary`,
      `Total Trip Cost: ${formatMoneyPrecise(analytics.totalMinor, currency)}`,
      `Expenses: ${analytics.expenseCount} | Per-person avg: ${formatMoneyPrecise(analytics.perPersonAverageMinor, currency)}`,
      '',
      'Minimized Transfers:',
      ...(analytics.settlements.length > 0
        ? analytics.settlements.map(
            (t) => `• ${t.fromName} pays ${t.toName}: ${formatMoneyPrecise(t.amountMinor, currency)}`,
          )
        : ['• All balances are settled.']),
    ];
    void navigator.clipboard?.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  // SVG Donut chart geometry
  const activeCategories = analytics.categoryBreakdown.filter((c) => c.totalMinor > 0);
  const donutRadius = 56;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let cumulativeFraction = 0;

  // Daily trend SVG chart geometry
  const trendPoints = analytics.dayTrend;
  const maxDailyOrCum = Math.max(
    1,
    ...trendPoints.map((p) => p.cumulativeMinor),
  );
  const chartW = 520;
  const chartH = 180;
  const padX = 36;
  const padY = 20;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  // Paid vs Consumed max bar scale
  const maxMemberAmount = Math.max(
    1,
    ...analytics.balances.flatMap((b) => [b.paidMinor, b.consumedMinor]),
  );

  return (
    <section className="space-y-6" aria-label="Trip summary and final settlement">
      {/* Header & Close / Reopen Control */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#18181B]">
            Trip Analytics &amp; Final Settlement
          </h2>
          <p className="text-sm text-[#57534E]">
            {status === 'closed'
              ? 'This trip is closed and read-only. Reopen anytime if new expenses arrive.'
              : 'Live minimized debt settlement plan and expenditure breakdown.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status === 'active' && (
            <button
              type="button"
              onClick={() => onOpenSettlementModal()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors whitespace-nowrap min-h-[40px]"
            >
              <HandCoins className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Settlement</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] bg-white border border-[#E5E2DC] rounded-lg hover:border-[#18181B] transition-colors whitespace-nowrap min-h-[40px]"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{copied ? 'Copied Summary' : 'Copy Settlement'}</span>
          </button>

          {isCurrentUserAdmin && (
            <button
              type="button"
              onClick={handleStatusToggle}
              disabled={toggling}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap min-h-[40px] disabled:opacity-60 ${
                status === 'active'
                  ? 'bg-[#18181B] text-white hover:bg-black'
                  : 'bg-[#1D4ED8] text-white hover:bg-[#1E3A8A]'
              }`}
            >
              {status === 'active' ? (
                <>
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{toggling ? 'Closing...' : 'Close & Settle Trip'}</span>
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{toggling ? 'Reopening...' : 'Reopen Trip Ledger'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <div className="text-xs text-[#57534E]">Total Trip Cost</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-[#18181B]">
            {formatMoney(analytics.totalMinor, currency)}
          </div>
        </div>

        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <div className="text-xs text-[#57534E]">Per-Person Average</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-[#18181B]">
            {formatMoney(analytics.perPersonAverageMinor, currency)}
          </div>
        </div>

        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <div className="text-xs text-[#57534E]">Expenses Logged</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-[#18181B]">
            {analytics.expenseCount}
          </div>
        </div>

        <div className="bg-white border border-[#E5E2DC] rounded-xl p-4">
          <div className="text-xs text-[#57534E]">Simplified Transfers</div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-[#1D4ED8]">
            {analytics.settlements.length}
          </div>
        </div>
      </div>

      {/* Minimized Settlement Plan */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#18181B]">
              Minimized Debt Settlement Plan
            </h3>
            <p className="text-xs text-[#57534E]">
              Circular debts eliminated automatically using deterministic min-cash-flow matching
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#57534E]">
            {status === 'closed' ? 'Locked for settlement' : 'Live preview'}
          </span>
        </div>

        {analytics.settlements.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#57534E]">
            All group members are completely settled. No transfers required.
          </div>
        ) : (
          <div className="divide-y divide-[#E5E2DC]">
            {analytics.settlements.map((t) => (
              <div
                key={`${t.fromMemberId}-${t.toMemberId}`}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="font-semibold text-[#B91C1C]">{t.fromName}</span>
                  <span className="inline-flex items-center gap-1 text-xs text-[#57534E]">
                    <span>pays</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <span className="font-semibold text-[#15803D]">{t.toName}</span>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-lg font-mono tabular-nums font-semibold text-[#18181B]">
                    {formatMoneyPrecise(t.amountMinor, currency)}
                  </div>
                  {status === 'active' && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenSettlementModal({
                          fromMemberId: t.fromMemberId,
                          toMemberId: t.toMemberId,
                          amountMinor: t.amountMinor,
                        })
                      }
                      className="px-3 py-1.5 text-xs font-medium text-[#1D4ED8] border border-[#1D4ED8]/40 rounded-lg hover:bg-[#1D4ED8]/5 whitespace-nowrap min-h-[34px]"
                    >
                      Settle
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* En-Route Settlements Recorded */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E2DC] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#18181B]">
              En-Route Settlements Recorded
            </h3>
            <p className="text-xs text-[#57534E]">
              Payments already made mid-trip are automatically deducted from the pending split above
            </p>
          </div>
          {status === 'active' && (
            <button
              type="button"
              onClick={() => onOpenSettlementModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D4ED8] border border-[#1D4ED8]/40 rounded-lg hover:bg-[#1D4ED8]/5 whitespace-nowrap min-h-[34px]"
            >
              <HandCoins className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Record Payment</span>
            </button>
          )}
        </div>

        {settlementRecords.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#57534E]">
            No en-route settlements recorded yet. Click <strong>Add Settlement</strong> above whenever a member pays another mid-trip.
          </div>
        ) : (
          <div className="divide-y divide-[#E5E2DC]">
            {settlementRecords.map((rec) => {
              const fromName = memberNames[rec.fromMemberId] ?? 'Member';
              const toName = memberNames[rec.toMemberId] ?? 'Member';
              const canDelete =
                status === 'active' &&
                (isCurrentUserAdmin || rec.createdByUid === currentUid);
              return (
                <div
                  key={rec.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-[#18181B]">{fromName}</span>
                      <span className="inline-flex items-center gap-1 text-xs text-[#57534E]">
                        <span>paid</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                      <span className="font-semibold text-[#18181B]">{toName}</span>
                    </div>
                    <div className="text-xs text-[#57534E]">
                      <span className="font-mono tabular-nums">
                        {rec.occurredAt.slice(0, 10)}
                      </span>
                      {rec.notes ? ` · ${rec.notes}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-mono tabular-nums font-semibold text-[#15803D]">
                      {formatMoneyPrecise(rec.amountMinor, currency)}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => onDeleteSettlement(rec.id)}
                        aria-label={`Delete settlement ${fromName} to ${toName}`}
                        className="p-2 text-[#57534E] hover:text-[#B91C1C] border border-[#E5E2DC] rounded-lg min-h-[34px] min-w-[34px] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Analytics Row: Category Breakdown + Day-Wise Spending Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Category Breakdown */}
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[#18181B]">Category Breakdown</h3>
            <p className="text-xs text-[#57534E]">Share of total trip spend across expense types</p>
          </div>

          {activeCategories.length === 0 ? (
            <p className="text-xs text-[#57534E] py-8 text-center">
              Log expenses to visualize category distribution.
            </p>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-6">
              <svg
                viewBox="0 0 150 150"
                className="w-36 h-36 shrink-0"
                role="img"
                aria-label="Category spending donut chart"
              >
                <circle
                  cx="75"
                  cy="75"
                  r={donutRadius}
                  fill="none"
                  stroke="#E5E2DC"
                  strokeWidth="16"
                />
                {activeCategories.map((cat) => {
                  const fraction =
                    analytics.totalMinor > 0 ? cat.totalMinor / analytics.totalMinor : 0;
                  const dash = fraction * donutCircumference;
                  const offset = -cumulativeFraction * donutCircumference;
                  cumulativeFraction += fraction;
                  return (
                    <circle
                      key={cat.category}
                      cx="75"
                      cy="75"
                      r={donutRadius}
                      fill="none"
                      stroke={CATEGORY_META[cat.category].color}
                      strokeWidth="16"
                      strokeDasharray={`${dash} ${donutCircumference}`}
                      strokeDashoffset={offset}
                      transform="rotate(-90 75 75)"
                    />
                  );
                })}
                <text
                  x="75"
                  y="72"
                  textAnchor="middle"
                  fontSize="10"
                  fill="#57534E"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  Total
                </text>
                <text
                  x="75"
                  y="88"
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="600"
                  fill="#18181B"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {formatMoney(analytics.totalMinor, currency)}
                </text>
              </svg>

              <div className="flex-1 w-full space-y-2.5">
                {activeCategories.map((cat) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium text-[#18181B]">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: CATEGORY_META[cat.category].color }}
                        />
                        {CATEGORY_META[cat.category].label} ({cat.count})
                      </span>
                      <span className="font-mono tabular-nums text-[#18181B]">
                        {formatMoney(cat.totalMinor, currency)} ({cat.percentage}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#FAF9F6] border border-[#E5E2DC] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, cat.percentage)}%`,
                          backgroundColor: CATEGORY_META[cat.category].color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Day-Wise Spending Trend */}
        <div className="bg-white border border-[#E5E2DC] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#18181B]">Day-Wise Spending Trend</h3>
              <p className="text-xs text-[#57534E]">Daily outlay (bars) &amp; cumulative total (line)</p>
            </div>
          </div>

          {trendPoints.length === 0 ? (
            <p className="text-xs text-[#57534E] py-8 text-center">
              Log expenses across dates to view daily spend progression.
            </p>
          ) : (
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-auto"
              role="img"
              aria-label="Day-wise spending bar and cumulative line chart"
            >
              {/* Baseline */}
              <line
                x1={padX}
                y1={padY + plotH}
                x2={chartW - padX}
                y2={padY + plotH}
                stroke="#E5E2DC"
                strokeWidth="1"
              />

              {/* Daily bars */}
              {trendPoints.map((pt, idx) => {
                const slotW = plotW / Math.max(1, trendPoints.length);
                const barW = Math.min(34, slotW * 0.55);
                const cx = padX + slotW * idx + slotW / 2;
                const barH = Math.max(4, (pt.totalMinor / maxDailyOrCum) * plotH);
                return (
                  <g key={pt.date}>
                    <rect
                      x={cx - barW / 2}
                      y={padY + plotH - barH}
                      width={barW}
                      height={barH}
                      rx="3"
                      fill="#1D4ED8"
                      fillOpacity="0.22"
                    />
                    <text
                      x={cx}
                      y={chartH - 4}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#57534E"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {pt.date.slice(5)}
                    </text>
                  </g>
                );
              })}

              {/* Cumulative polyline */}
              {trendPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#1D4ED8"
                  strokeWidth="2"
                  points={trendPoints
                    .map((pt, idx) => {
                      const slotW = plotW / trendPoints.length;
                      const cx = padX + slotW * idx + slotW / 2;
                      const cy = padY + plotH - (pt.cumulativeMinor / maxDailyOrCum) * plotH;
                      return `${cx},${cy}`;
                    })
                    .join(' ')}
                />
              )}

              {/* Cumulative points & labels */}
              {trendPoints.map((pt, idx) => {
                const slotW = plotW / Math.max(1, trendPoints.length);
                const cx = padX + slotW * idx + slotW / 2;
                const cy = padY + plotH - (pt.cumulativeMinor / maxDailyOrCum) * plotH;
                return (
                  <g key={`pt-${pt.date}`}>
                    <circle cx={cx} cy={cy} r="3.5" fill="#1D4ED8" />
                    <text
                      x={cx}
                      y={Math.max(12, cy - 8)}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill="#18181B"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {formatMoney(pt.totalMinor, currency)}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>

      {/* Paid vs Actual Consumed Comparison */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#18181B]">
            Paid Upfront vs. Actual Consumed Share
          </h3>
          <p className="text-xs text-[#57534E]">
            Visual comparison showing how each member&apos;s upfront payments compare to their trip share
          </p>
        </div>

        <div className="space-y-4">
          {analytics.balances.map((b) => {
            const paidPct = (b.paidMinor / maxMemberAmount) * 100;
            const consumedPct = (b.consumedMinor / maxMemberAmount) * 100;
            return (
              <div key={b.memberId} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#18181B]">{b.displayName}</span>
                  <div className="flex items-center gap-4 font-mono tabular-nums">
                    <span className="text-[#1D4ED8]">
                      Paid: {formatMoneyPrecise(b.paidMinor, currency)}
                    </span>
                    <span className="text-[#57534E]">
                      Share: {formatMoneyPrecise(b.consumedMinor, currency)}
                    </span>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="w-full h-2 bg-[#FAF9F6] border border-[#E5E2DC] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1D4ED8] rounded-full"
                      style={{ width: `${Math.min(100, paidPct)}%` }}
                    />
                  </div>
                  <div className="w-full h-2 bg-[#FAF9F6] border border-[#E5E2DC] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#57534E] rounded-full"
                      style={{ width: `${Math.min(100, consumedPct)}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
