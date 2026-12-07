export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'JPY';

export type TravelMode = 'car' | 'bus' | 'train' | 'flight' | 'bike' | 'walk';

export type ExpenseCategory =
  | 'stay'
  | 'food'
  | 'transport'
  | 'activities'
  | 'shopping'
  | 'other';

export type MemberRole = 'admin' | 'member';
export type MemberStatus = 'active' | 'left' | 'removed';
export type SplitType = 'equal' | 'exact';
export type TripStatus = 'active' | 'closed';

export type UserActivityAction =
  | 'account_registered'
  | 'account_onboarding_completed'
  | 'profile_updated'
  | 'phone_verified'
  | 'trip_created'
  | 'trip_joined'
  | 'trip_updated'
  | 'trip_status_changed'
  | 'trip_left'
  | 'trip_rejoined'
  | 'trip_deleted_from_dashboard'
  | 'member_role_updated'
  | 'member_removed'
  | 'route_updated'
  | 'expense_added'
  | 'expense_updated'
  | 'expense_deleted'
  | 'settlement_recorded'
  | 'settlement_deleted';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  phoneVerified: boolean;
  emergencyContact: string | null;
  paymentHandle: string | null;
  hasPassword: boolean;
  authProviders: string[];
  onboardingCompleted: boolean;
  tripIds: string[];
  deletedTripIds: string[];
  createdAt?: string;
  updatedAt: string;
}

export interface UserActivity {
  id: string;
  action: UserActivityAction;
  summary: string;
  tripId?: string | null;
  createdAt: string;
}

export interface Trip {
  id: string;
  name: string;
  origin: string;
  destination: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  baseCurrency: CurrencyCode;
  status: TripStatus;
  joinCode: string;
  createdBy: string;
  createdAt: string;
  closedAt?: string | null;
  leftUids?: string[];
  removedUids?: string[];
}

export interface TripMember {
  id: string;
  uid: string;
  displayName: string;
  email?: string | null;
  phone?: string | null;
  emergencyContact?: string | null;
  paymentHandle?: string | null;
  role: MemberRole;
  status: MemberStatus;
  joinedAt: string; // ISO datetime string
  leftAt?: string | null;
}

export interface RouteStop {
  id: string;
  name: string;
  type: 'origin' | 'stop' | 'destination';
  order: number;
  arrivalAt: string;   // ISO datetime or YYYY-MM-DDTHH:mm
  departureAt: string; // ISO datetime or YYYY-MM-DDTHH:mm
  durationLabel: string;
  travelModeFromPrev: TravelMode | null;
  notes: string;
  lat?: number | null;
  lng?: number | null;
}

export interface ExpenseShare {
  memberId: string;
  amountMinor: number; // integer cents / paise
}

export interface Expense {
  id: string;
  title: string;
  amountMinor: number; // integer cents / paise
  category: ExpenseCategory;
  occurredAt: string;  // ISO datetime string
  paidByMemberId: string;
  splitType: SplitType;
  shares: ExpenseShare[];
  isFixedAdvance: boolean;
  adminOverrideMemberIds: string[];
  createdByUid: string;
  createdAt: string;
  notes?: string;
}

export interface SettlementRecord {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number; // integer cents / paise
  occurredAt: string;  // ISO datetime string
  notes?: string | null;
  createdByUid: string;
  createdAt: string;
}

export interface MemberBalance {
  memberId: string;
  displayName: string;
  role: MemberRole;
  status: MemberStatus;
  paidMinor: number;
  consumedMinor: number;
  settledPaidMinor: number;
  settledReceivedMinor: number;
  netMinor: number; // positive => is owed, negative => owes
}

export interface SettlementTransfer {
  fromMemberId: string;
  fromName: string;
  toMemberId: string;
  toName: string;
  amountMinor: number;
}

export interface CategorySummary {
  category: ExpenseCategory;
  totalMinor: number;
  count: number;
  percentage: number;
}

export interface DaySpendPoint {
  date: string; // YYYY-MM-DD
  totalMinor: number;
  cumulativeMinor: number;
}

export interface TripAnalytics {
  totalMinor: number;
  perPersonAverageMinor: number;
  expenseCount: number;
  categoryBreakdown: CategorySummary[];
  dayTrend: DaySpendPoint[];
  balances: MemberBalance[];
  settlements: SettlementTransfer[];
}

export type TripLogAction =
  | 'trip_created'
  | 'trip_updated'
  | 'member_joined'
  | 'member_added'
  | 'member_updated'
  | 'member_removed'
  | 'route_updated'
  | 'expense_added'
  | 'expense_updated'
  | 'expense_deleted'
  | 'settlement_recorded'
  | 'settlement_deleted'
  | 'trip_status_changed';

export interface TripLog {
  id: string;
  action: TripLogAction;
  actorUid: string;
  actorName: string;
  summary: string;
  targetMemberId?: string | null;
  createdAt: string;
}
