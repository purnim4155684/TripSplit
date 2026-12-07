import { computeEqualSplitShares } from '../utils/finance';
import type {
  Expense,
  RouteStop,
  SettlementRecord,
  Trip,
  TripLog,
  TripMember,
} from '../types/trip';

export const DEMO_USER_UID = 'demo_aman';
export const DEMO_STORAGE_KEY = 'tripsplit_demo_workspace_v1';

export interface DemoTripBundle {
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  settlements: SettlementRecord[];
  logs: TripLog[];
}

export interface DemoWorkspaceState {
  bundles: DemoTripBundle[];
  selectedTripId: string;
}

export function createInitialDemoWorkspace(): DemoWorkspaceState {
  const tripId = 'demo_rajasthan_trip';
  const initialThree = [DEMO_USER_UID, 'demo_riya', 'demo_karan'];
  const allFour = [DEMO_USER_UID, 'demo_riya', 'demo_karan', 'demo_neha'];

  const trip: Trip = {
    id: tripId,
    name: 'Rajasthan Winter Circuit',
    origin: 'New Delhi',
    destination: 'Udaipur',
    startDate: '2026-12-01',
    endDate: '2026-12-06',
    baseCurrency: 'INR',
    status: 'active',
    joinCode: 'RAJ2026',
    createdBy: DEMO_USER_UID,
    createdAt: '2026-12-01T07:30:00.000Z',
    closedAt: null,
  };

  const members: TripMember[] = [
    {
      id: DEMO_USER_UID,
      uid: DEMO_USER_UID,
      displayName: 'Aman Verma',
      email: 'aman@tripsplit.demo',
      phone: '+91 98100 11223',
      emergencyContact: 'Sunita Verma (+91 98100 99001)',
      paymentHandle: 'aman@okaxis',
      role: 'admin',
      status: 'active',
      joinedAt: '2026-12-01T08:00:00.000Z',
      leftAt: null,
    },
    {
      id: 'demo_riya',
      uid: 'demo_riya',
      displayName: 'Riya Sharma',
      email: 'riya@tripsplit.demo',
      phone: '+91 98201 33445',
      emergencyContact: 'Rajesh Sharma (+91 98201 00112)',
      paymentHandle: 'riya@okhdfcbank',
      role: 'member',
      status: 'active',
      joinedAt: '2026-12-01T08:05:00.000Z',
      leftAt: null,
    },
    {
      id: 'demo_karan',
      uid: 'demo_karan',
      displayName: 'Karan Mehta',
      email: 'karan@tripsplit.demo',
      phone: '+91 98311 55667',
      emergencyContact: 'Meera Mehta (+91 98311 77889)',
      paymentHandle: 'karan@ybl',
      role: 'member',
      status: 'active',
      joinedAt: '2026-12-01T08:10:00.000Z',
      leftAt: null,
    },
    {
      id: 'demo_neha',
      uid: 'demo_neha',
      displayName: 'Neha Gupta',
      email: 'neha@tripsplit.demo',
      phone: '+91 98712 88990',
      emergencyContact: 'Anil Gupta (+91 98712 11223)',
      paymentHandle: 'neha@okicici',
      role: 'member',
      status: 'active',
      joinedAt: '2026-12-04T09:00:00.000Z',
      leftAt: null,
    },
  ];

  const stops: RouteStop[] = [
    {
      id: 'demo_stop_1',
      name: 'New Delhi',
      type: 'origin',
      order: 0,
      arrivalAt: '2026-12-01T06:00',
      departureAt: '2026-12-01T06:45',
      durationLabel: 'Departure hub',
      travelModeFromPrev: null,
      notes: 'Meet at New Delhi Railway Station, Ajmeri Gate side.',
      lat: 28.6139,
      lng: 77.209,
    },
    {
      id: 'demo_stop_2',
      name: 'Jaipur',
      type: 'stop',
      order: 1,
      arrivalAt: '2026-12-01T11:30',
      departureAt: '2026-12-03T09:00',
      durationLabel: '2 nights',
      travelModeFromPrev: 'train',
      notes: 'Amer Fort morning visit, Johari Bazaar & Chokhi Dhani dinner.',
      lat: 26.9124,
      lng: 75.7873,
    },
    {
      id: 'demo_stop_3',
      name: 'Ajmer',
      type: 'stop',
      order: 2,
      arrivalAt: '2026-12-03T11:30',
      departureAt: '2026-12-03T15:30',
      durationLabel: '4 hrs stopover',
      travelModeFromPrev: 'car',
      notes: 'Added mid-trip on Day 3 for Ana Sagar Lake & lunch stop.',
      lat: 26.4499,
      lng: 74.6399,
    },
    {
      id: 'demo_stop_4',
      name: 'Pushkar',
      type: 'stop',
      order: 3,
      arrivalAt: '2026-12-03T16:15',
      departureAt: '2026-12-05T08:00',
      durationLabel: '2 nights',
      travelModeFromPrev: 'car',
      notes: 'Neha joins on Day 4 morning. Sunset at Savitri Hill & scooter loop.',
      lat: 26.4897,
      lng: 74.5511,
    },
    {
      id: 'demo_stop_5',
      name: 'Udaipur',
      type: 'destination',
      order: 4,
      arrivalAt: '2026-12-05T15:00',
      departureAt: '2026-12-06T19:00',
      durationLabel: '1 night',
      travelModeFromPrev: 'bus',
      notes: 'City Palace, Lake Pichola boat ride, and end-of-trip settlement.',
      lat: 24.5854,
      lng: 73.7125,
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'demo_exp_1',
      title: 'Delhi to Jaipur Train Tickets (Fixed)',
      amountMinor: 360000,
      category: 'transport',
      occurredAt: '2026-12-01T06:30:00.000Z',
      paidByMemberId: 'demo_karan',
      splitType: 'equal',
      shares: computeEqualSplitShares(360000, initialThree),
      isFixedAdvance: true,
      adminOverrideMemberIds: [],
      createdByUid: 'demo_karan',
      createdAt: '2026-12-01T06:35:00.000Z',
      notes: 'Booked in advance for the initial three travelers.',
    },
    {
      id: 'demo_exp_2',
      title: 'Jaipur Heritage Haveli (Advance Booking)',
      amountMinor: 900000,
      category: 'stay',
      occurredAt: '2026-12-01T12:00:00.000Z',
      paidByMemberId: DEMO_USER_UID,
      splitType: 'equal',
      shares: computeEqualSplitShares(900000, initialThree),
      isFixedAdvance: true,
      adminOverrideMemberIds: [],
      createdByUid: DEMO_USER_UID,
      createdAt: '2026-12-01T12:05:00.000Z',
      notes: 'Pre-booked 2-night stay; excludes Day 4 late joiner Neha.',
    },
    {
      id: 'demo_exp_3',
      title: 'Chokhi Dhani Traditional Dinner',
      amountMinor: 240000,
      category: 'food',
      occurredAt: '2026-12-02T20:30:00.000Z',
      paidByMemberId: 'demo_riya',
      splitType: 'equal',
      shares: computeEqualSplitShares(240000, initialThree),
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'demo_riya',
      createdAt: '2026-12-02T21:00:00.000Z',
      notes: 'Day 2 dinner in Jaipur.',
    },
    {
      id: 'demo_exp_4',
      title: 'Pushkar Scooter Rental (4 Riders)',
      amountMinor: 120000,
      category: 'transport',
      occurredAt: '2026-12-04T11:30:00.000Z',
      paidByMemberId: 'demo_karan',
      splitType: 'equal',
      shares: computeEqualSplitShares(120000, allFour),
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'demo_karan',
      createdAt: '2026-12-04T11:45:00.000Z',
      notes: 'Neha joined Day 4 morning and is included in this split.',
    },
    {
      id: 'demo_exp_5',
      title: 'Lake Pichola Boat & Sunset Cafe',
      amountMinor: 200000,
      category: 'activities',
      occurredAt: '2026-12-05T17:15:00.000Z',
      paidByMemberId: 'demo_neha',
      splitType: 'equal',
      shares: computeEqualSplitShares(200000, allFour),
      isFixedAdvance: false,
      adminOverrideMemberIds: [],
      createdByUid: 'demo_neha',
      createdAt: '2026-12-05T17:30:00.000Z',
      notes: 'Shared evening across all four members.',
    },
  ];

  const logs: TripLog[] = [
    {
      id: 'demo_log_3',
      action: 'member_joined',
      actorUid: 'demo_neha',
      actorName: 'Neha Gupta',
      summary: 'Neha Gupta joined on Day 4 (2026-12-04). Earlier expenses automatically exclude her.',
      targetMemberId: 'demo_neha',
      createdAt: '2026-12-04T09:00:00.000Z',
    },
    {
      id: 'demo_log_2',
      action: 'route_updated',
      actorUid: 'demo_riya',
      actorName: 'Riya Sharma',
      summary: 'Riya Sharma inserted mid-route stop Ajmer between Jaipur and Pushkar.',
      targetMemberId: null,
      createdAt: '2026-12-03T08:45:00.000Z',
    },
    {
      id: 'demo_log_1',
      action: 'trip_created',
      actorUid: DEMO_USER_UID,
      actorName: 'Aman Verma',
      summary: 'Aman Verma created "Rajasthan Winter Circuit" (New Delhi → Udaipur).',
      targetMemberId: DEMO_USER_UID,
      createdAt: '2026-12-01T07:30:00.000Z',
    },
  ];

  return {
    bundles: [
      {
        trip,
        members,
        stops,
        expenses,
        settlements: [],
        logs,
      },
    ],
    selectedTripId: tripId,
  };
}

export function loadDemoWorkspace(): DemoWorkspaceState {
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return createInitialDemoWorkspace();
    const parsed = JSON.parse(raw) as DemoWorkspaceState;
    if (!parsed || !Array.isArray(parsed.bundles) || parsed.bundles.length === 0) {
      return createInitialDemoWorkspace();
    }
    return parsed;
  } catch {
    return createInitialDemoWorkspace();
  }
}

export function saveDemoWorkspace(state: DemoWorkspaceState): void {
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}
