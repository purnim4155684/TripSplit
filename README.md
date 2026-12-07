# TripSplit — Collaborative Multi-Stop Trip & Expense Ledger

TripSplit is a collaborative web application for planning multi-stop group trips, managing dynamic mid-trip membership changes, tracking shared expenses with penny-exact integer arithmetic, and generating minimized end-of-trip settlements.

## Core Features

- **Trip Setup & Role-Based Membership**
  - Create trips with origin, destination, dates, base currency (`INR`, `USD`, `EUR`, `GBP`, `JPY`), and a shareable join code / invite link (`?join=CODE`).
  - Support **Trip Admin** and **Member** roles with Firebase Authentication (Google Sign-In) and Firestore security rules.
  - Edit trip settings as Admin (name, origin, destination, dates, base currency), add manual/late joiners with exact join timestamps, mark members as left/inactive from a specific date/time, or remove members while preserving historical expense integrity.
  - Instant **Pre-Filled Rajasthan Winter Circuit Demo Mode** (no sign-in required, also accessible via `?autostart=1`) so reviewers can test every workflow immediately.

- **Dynamic Multi-Stop Route Planner**
  - Add intermediate stops anywhere in the journey (insert between any two existing stops), reorder stops with automatic origin/stop/destination re-indexing, and delete stops.
  - Assign per-leg travel modes across all 6 modes: **Car, Bus, Train, Flight, Bike, and Walking**.
  - Track both **Arrival (`Arr`)** and **Departure (`Dep`)** timestamps, stay durations, and notes per stop.
  - Concurrent-safe single-stop updates in Firestore so simultaneous edits to different stops do not overwrite one another.

- **Expense Tracking & Late-Joiner / Early-Leaver Logic**
  - Log expenses with title, integer minor-unit amount, category (`stay`, `food`, `transport`, `activities`, `shopping`, `other`), date/time, payer, and split type (**Equal** or **Exact Amounts**).
  - Automatic eligibility filtering based on `joinedAt` and `leftAt` timestamps so late joiners are excluded from prior expenses and early leavers are excluded from subsequent expenses.
  - **Admin Override & Retrospective Editing**: Admins can override eligibility per expense (e.g., to include a Day-4 late joiner in a Day-1 advance booking or edit an earlier expense retrospectively) with clear visual badges.

- **Live Balances & Minimized End-of-Trip Settlement**
  - Real-time member breakdown showing Paid, Consumed Share, En-Route Settlements, and Net Balance.
  - Close & Settle Trip summary featuring:
    1. Total Trip Cost and Per-Person Average KPIs
    2. Category-wise Spend Breakdown (interactive donut chart)
    3. Day-wise Spend Trend (timeline bar chart)
    4. Member-wise Paid vs. Consumed comparison
    5. Minimized Settlement Transfers ("Who pays whom") with exact-pair cancellation and greedy netting.

## Extra Features Implemented

- **Google Maps Platform Route Visualization**: Interactive map route rendering via `@vis.gl/react-google-maps` with automatic SVG journey map fallback when an API key is absent or quota-limited.
- **AI Stop Suggestions & Smart Expense Triage**: Server-side Gemini endpoints (`/api/suggest-stops`, `/api/expense-triage`) using `@google/genai` to suggest mid-route detours and automatically categorize/triage shared expenses.
- **En-Route Settlement Ledger**: Record mid-trip member-to-member repayments without distorting total trip spend or per-person averages.
- **Member Contact & UPI/Payment Directory**: Store phone numbers, emergency contacts, and UPI/payment handles for one-click settlement reference.
- **Immutable Audit Trail**: Append-only activity logs tracking trip edits, member changes, route updates, expense edits/deletions, and settlements.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion
- **Backend / API**: Node.js, Express (`server.ts`), `@google/genai`
- **Database & Auth**: Firebase Firestore + Firebase Authentication (Google Sign-In), Firestore Security Rules (`firestore.rules`)
- **Maps**: `@vis.gl/react-google-maps` + custom SVG fallback map
- **Testing**: Built-in Node test runner (`node:test` via `tsx --test`)

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables by copying `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   - `VITE_GOOGLE_MAPS_API_KEY`: Optional Google Maps JavaScript & Routes API key (falls back to interactive SVG route map if omitted).
   - `GEMINI_API_KEY`: Optional Gemini API key for server-side route stop suggestions and smart expense triage.
3. Run the development server (runs on port `3000`):
   ```bash
   npm run dev
   ```
4. Run unit tests:
   ```bash
   npx tsx --test src/utils/finance.test.ts
   ```
5. Build for production:
   ```bash
   npm run build
   ```

## Financial Math & Edge Cases

- **Zero Floating-Point Drift**: All monetary calculations operate on integer minor units (e.g., paise/cents; 1:1 for JPY). Remainder units in uneven equal splits (e.g., ₹100 ÷ 3) are deterministically assigned (`+1` minor unit to the first `remainder` sorted member IDs) so the sum of shares always equals the exact expense amount.
- **Late Joiners & Early Leavers**: Eligibility is evaluated deterministically via `joinedAt <= occurredAt <= leftAt`. Removed members retain historical balances from expenses prior to removal.
- **Circular Debts & Minimal Transfers**: `simplifyDebts` first nets every member to a single integer balance (`paid - consumed + settledPaid - settledReceived`, summing to `0`), eliminates exact 1-to-1 offsetting debtor/creditor pairs in Pass 1, and greedily matches largest remaining debtors with largest creditors in Pass 2. Circular debts (A→B→C→A) automatically cancel to zero transfers.
- **Payer Included in Split**: Payers included in their own split are credited the full paid amount and debited only their share, so no one ever owes themselves.
- **Exact Split Validation**: Exact splits require the sum of assigned shares to equal the expense total down to the last minor unit before submission is permitted.
