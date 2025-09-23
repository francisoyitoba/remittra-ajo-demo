# Remittra – Wallet + Ajo (rotational savings) demo

Live Demo: [https://remittra-ajo-demo.vercel.app/](https://remittra-ajo-demo.vercel.app/)
Repo: https://github.com/francisoyitoba/remittra-ajo-demo

### Test Accounts

**Admin**
- Email: mail@example.com
- Password: 123456789

**Regular User**
- Email: user1@example.com
- Password: 123456789

React + TypeScript + Tailwind + Next.js (App Router) with Supabase (auth + Postgres + RLS).

## Features

- Email/password auth via Supabase
- Profile + KYC (`unverified → pending → verified`)
- NGN Wallet: fund / withdraw, transaction log
- Ajo groups:
  - Create with registered emails only (strict validation)
  - Join until **owner** clicks **Start Ajo** (membership locks)
  - Members pick payout positions; unchosen spots auto-assigned on start
  - One contribution per user per cycle (DB-enforced)
  - Auto-payout when all contribute; cycles rotate; after last, group resets to “Not started”
  - Members list shows emails, **Owner** badge, **Paid/Pending** status per cycle
  - Copy Group ID button, live countdown (daily/weekly)
  - Remove member / Soft-delete group (owner/admin only, and only before start)
- Admin page:
  - Pending KYC list with Verify/Reject/Pending
  - Manual KYC by user ID
  - Demo “Advance cycle” button

## Stack

- Next.js 15 (App Router), TypeScript, Tailwind
- Supabase JS client
- Postgres with RLS + `SECURITY DEFINER` RPCs

---

## 1) Getting Started (local)

1. Clone and install
   ```bash
   git clone <your-repo-url>
   cd remittra-ajo-demo
   npm i
   ```

2. Create `.env.local`
   ```bash
   NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
   NEXT_PUBLIC_ADMIN_EMAILS=admin1@example.com,admin2@example.com
   ```

3. Supabase SQL (one-time)
   - Open **Supabase → SQL editor**, paste the contents of `supabase/migrations/0001_init.sql`, and run it once.
   - Then go to **Settings → API → Refresh schema cache**.

4. Run
   ```bash
   npm run dev
   # http://localhost:3000
   ```

---

## 2) App Flow

- Sign up a few users.
- As an **admin email** (from `NEXT_PUBLIC_ADMIN_EMAILS`), open **/admin** ➜ verify KYC for a test user.
- Fund wallet in **/wallet** (demo funds).
- **/ajo** ➜ Create group (invites must be already-registered emails).
- Invited user logs in ➜ **Join** with group ID.
- Members choose positions ➜ Owner **Start Ajo**.
- Each member contributes once ➜ payout auto-credits the cycle’s recipient ➜ rotates.
- After last cycle ➜ group resets to “Not started”.

---

## 3) Security & RLS (summary)

- Row-level security is on.
- Visibility to groups/members/cycles/ledger uses a helper `can_view_group(p_group)` to avoid policy recursion.
- Mutations happen through `SECURITY DEFINER` RPCs (bypass RLS safely).
- Admin views (pending KYC) are also through `SECURITY DEFINER` RPCs.

---

## 4) Assumptions / Limitations

- Email invites are “by registered account only” (no outbound emails).
- Admin is demo-gated by an env list.
- Wallet is a demo ledger (no payment gateway).
- Countdown is client-side; no cron/edge scheduler.

---

## 5) Deploy Checklist (Vercel + Supabase)

### Supabase

1. Create new project → copy **Project URL** + **anon key**.
2. **SQL editor** → run `supabase/migrations/0001_init.sql`.
3. **Auth → URL config**: add your Vercel domain to Site URL & redirect URLs.
4. **Settings → API → Refresh schema cache**.

### Vercel

1. New Project → import GitHub repo.
2. Add env vars:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_ADMIN_EMAILS` (comma-separated emails)
3. Deploy.
4. Open your site → sign up → test flows.

---

## 6) Loom Script (≤3 min)

- **0:00–0:20 Intro** — “Hi, I built a mini Wallet + Ajo with Next.js + Supabase. I’ll show auth, KYC, wallet, Ajo create/join/start, contribute, rotation, and simple admin.”
- **0:20–0:45 Auth & KYC** — “Signup → Profile shows KYC. Admin page shows pending KYC. I verify this user.”
- **0:45–1:15 Wallet** — “Fund wallet NGN, see balance and recent transactions. Withdraw also works.”
- **1:15–1:55 Create & Join Ajo** — “Create group with amount/frequency/date. Invites must be registered; otherwise creation fails with a clear error. A second user joins before start.”
- **1:55–2:25 Positions & Start** — “Each member picks their payout position; unchosen spots auto-filled on start. Owner clicks Start to lock membership.”
- **2:25–2:55 Contribute & Rotate** — “Members contribute once per cycle (double-pay blocked). When all pay, payout auto-credits recipient. Next cycle opens; after last, group resets to Not started. Members list shows emails, owner badge, and per-cycle Paid/Pending.”
- **2:55–3:00 Close** — “Admin page also has a demo ‘Advance cycle’. That’s the demo—thanks!”

