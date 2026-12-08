import type { ReactNode } from 'react';
import {
  Calculator,
  Check,
  Copy,
  LayoutDashboard,
  Map as MapIcon,
  Receipt,
  UserCircle,
  Users,
  Wallet,
} from 'lucide-react';
import type { Trip } from '../types/trip';
import { formatMoney } from '../utils/finance';
import type { ActiveTab } from '../utils/workspaceState';

const NAV_ITEMS: ReadonlyArray<{
  id: ActiveTab;
  label: string;
  icon: typeof MapIcon;
  requiresTrip?: boolean;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'itinerary', label: 'Itinerary', icon: MapIcon, requiresTrip: true },
  { id: 'expenses', label: 'Expenses', icon: Receipt, requiresTrip: true },
  { id: 'balances', label: 'Balances', icon: Wallet, requiresTrip: true },
  { id: 'members', label: 'Members', icon: Users, requiresTrip: true },
  { id: 'settlement', label: 'Settlement', icon: Calculator, requiresTrip: true },
  { id: 'account', label: 'My Account', icon: UserCircle },
];

interface AppShellProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  displayUserName: string;
  activeTrip: Trip | null;
  tripsList: Trip[];
  effectiveSelectedTripId: string | null;
  onSelectTripId: (tripId: string) => void;
  totalMinor: number;
  isViewOnlyMember: boolean;
  copiedCode: boolean;
  onCopyInviteLink: () => void;
  cloudError: string | null;
  onDismissCloudError: () => void;
  children: ReactNode;
  modals: ReactNode;
}

export function AppShell({
  activeTab,
  onSelectTab,
  displayUserName,
  activeTrip,
  tripsList,
  effectiveSelectedTripId,
  onSelectTripId,
  totalMinor,
  isViewOnlyMember,
  copiedCode,
  onCopyInviteLink,
  cloudError,
  onDismissCloudError,
  children,
  modals,
}: AppShellProps) {
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#18181B] flex flex-col pb-20 md:pb-10">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-[#FAF9F6]/95 backdrop-blur-xs border-b border-[#E5E2DC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-2.5 shrink-0">
            <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#18181B]">
              TripSplit
            </span>
            <span className="hidden lg:inline text-xs text-[#57534E]">
              Travel Ledger
            </span>
          </div>

          {/* 7 Single-Line Navigation Views (Identical labels on Desktop and Mobile) */}
          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-1 p-1 bg-white border border-[#E5E2DC] rounded-lg"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const disabled = Boolean(item.requiresTrip && !activeTrip);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                    isActive
                      ? 'bg-[#18181B] text-white'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Contextual Per-User Trip Workspace Strip (visible only in trip tabs, hidden in Dashboard & My Account) */}
      {activeTab !== 'dashboard' && activeTab !== 'account' && activeTrip && (
        <div className="bg-white border-b border-[#E5E2DC]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#57534E]">
                <span className="font-medium text-[#18181B] whitespace-nowrap">
                  {displayUserName}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {activeTrip.startDate} to {activeTrip.endDate}
                </span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">
                  Status:{' '}
                  <strong className={activeTrip.status === 'active' ? 'text-[#15803D]' : 'text-[#57534E]'}>
                    {activeTrip.status === 'active' ? 'Active' : 'Closed'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#18181B] whitespace-nowrap">
                  Total {formatMoney(totalMinor, activeTrip.baseCurrency)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#18181B] tracking-tight">
                  {activeTrip.name}
                </h1>

                {tripsList.length > 0 && (
                  <select
                    value={effectiveSelectedTripId ?? ''}
                    onChange={(e) => onSelectTripId(e.target.value)}
                    aria-label="Switch active trip"
                    className="px-2.5 py-1 text-xs font-medium bg-[#FAF9F6] border border-[#E5E2DC] rounded-md focus:outline-none focus:border-[#1D4ED8]"
                  >
                    {tripsList.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.status})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {!isViewOnlyMember && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onCopyInviteLink}
                  title="Copy shareable trip invite link"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono font-medium text-[#18181B] bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg hover:border-[#18181B] whitespace-nowrap min-h-[34px]"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedCode ? 'Link Copied' : `Code: ${activeTrip.joinCode}`}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inline Cloud Error Alert */}
      {cloudError && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 w-full">
          <div
            role="alert"
            className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs text-[#B91C1C] flex items-center justify-between gap-2"
          >
            <span>{cloudError}</span>
            <button
              type="button"
              onClick={onDismissCloudError}
              className="underline font-medium"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>

      {/* Mobile Sticky Bottom Tab Navigation (Exact same tab names as desktop) */}
      <nav
        aria-label="Mobile sections"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E5E2DC] grid grid-cols-7 h-14"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const disabled = Boolean(item.requiresTrip && !activeTrip);
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-0.5 text-[9px] leading-tight tracking-tight font-medium disabled:opacity-35 ${
                isActive ? 'text-[#1D4ED8]' : 'text-[#57534E]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {modals}
    </div>
  );
}
