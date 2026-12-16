# Slate: AI Front Desk

CS-301 L Full Stack Web Development Lab, Air University, Fall 2026.

**Team:** Muhammad Ahmad (241801), Sajjad Amjad (241876), Soban Farooq (241843), Shahzeb Hussain (241891)

| Link | |
|---|---|
| Jira board | https://muhammadahmed8775.atlassian.net/jira/software/projects/KAN/boards/1 |
| GitHub | https://github.com/muhammadahmed35243/Slate |

Slate gives a small business an AI front desk. The owner builds an assistant from their website,
pastes one script tag into their site, and visitors can chat, ask questions, send a photo, book an
appointment or call. Every conversation, lead and appointment lands in a shared dashboard with
role-based access for the team.

| Part | Tech | Folder |
|---|---|---|
| Frontend | Next.js 15 (App Router, React 19, JavaScript), Redux Toolkit + RTK Query, Tailwind CSS 4 | `client/` |
| Backend API | Node + Express 5, zod validation | `server/` |
| Database / Auth / Storage | Supabase (Postgres with row level security, Auth, Storage) | `supabase/` |
| External APIs | OpenAI, Vapi, Firecrawl, Google Maps, Stripe | `server/src/integrations/` |

## Features

| Module | Screens | Create / Read / Update / Delete |
|---|---|---|
| 1 Users | Sign up, log in, reset password, Account | sign up · profile · name, avatar, password · deactivate |
| 2 Businesses | Setup wizard, Settings | create (or import from website with **Firecrawl**) · view · edit, logo, hours, address (**Google Maps**) · delete |
| 3 Assistants | Assistant builder with live preview (**OpenAI**) | create · view · name, tone, greeting, photo, linked FAQs and services · delete |
| 4 FAQs | FAQs and services | add · search · edit · delete |
| 5 Services | FAQs and services | add · list · edit · delete |
| 6 Conversations | Conversations | started by visitors · list, search, filter, thread · reply, note, resolve · delete |
| 7 Leads | Leads board (drag and drop) | from chats or by hand · board · status (lead state machine), notes · delete |
| 8 Appointments | Appointments (week and list) | book · view · move, cancel, complete · delete |
| 9 Team members | Team and roles | invite by email · list · change role · remove, leave |
| 10 Subscriptions | Billing (**Stripe** test mode) | Checkout · plan and usage · change plan · cancel |

**Website widget:** one `<script>` tag. Chat with the assistant (OpenAI with tools to capture leads,
check free times and book), staff replies, photos, a booking tab that works without the AI, map,
address and opening hours, and a **Vapi** voice call button. Try it from Settings, "See it on an
example website".

**Roles:** owners manage everything; managers everything except billing, team and business
settings; front desk staff work conversations, leads and appointments but can't delete them.
Checked in Express and again by Postgres row level security.

**Plans:** Free (50 chats a month, 1 assistant, 2 seats), Starter $19, Growth $49, Pro $99.

## Setup

```bash
npm install                 # installs client + server (npm workspaces)
```

1. Copy `server/.env.example` to `server/.env` and fill in:

   | Variables | Where from |
   |---|---|
   | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API. The service role (secret) key is server-only: never commit it |
   | `OPENAI_API_KEY` (`OPENAI_MODEL` defaults to `gpt-4o-mini`) | platform.openai.com |
   | `FIRECRAWL_API_KEY` | firecrawl.dev |
   | `GOOGLE_MAPS_API_KEY` | Google Cloud, with Places API (New), Geocoding API and Maps Static API enabled |
   | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_STARTER/GROWTH/PRO` | Stripe **test mode**. `npm run stripe:setup -w server` creates the three prices |
   | `VAPI_API_KEY`, `VAPI_PUBLIC_KEY`, `VAPI_WEBHOOK_SECRET` | dashboard.vapi.ai |
   | `PUBLIC_API_URL` | The API's public address. Vapi sends finished calls here, so calls are only saved as conversations when the API is reachable from the internet |
   | `CLIENT_URL` | The web app's address (default `http://localhost:3000`) |

2. Copy `client/.env.example` to `client/.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the publishable key) and `NEXT_PUBLIC_API_URL`
   (default `http://localhost:5000/api`).
3. In the Supabase dashboard, open the SQL Editor and run the migrations in order:
   `001_schema.sql`, `001b_grants.sql`, `002_rls.sql`, `003_triggers.sql`, `005_functions.sql`,
   `006_attachments.sql`. Storage buckets are created automatically.
4. Load the demo data with `npm run seed -w server` (safe to run again; it rebuilds the demo with
   dates relative to today).

## Demo data

**Sunrise Dental**, a dental clinic in Islamabad: assistant Riya, 5 services, 6 FAQs, 24
conversations over the last two weeks, 16 leads across the pipeline, appointments, and a Growth
plan paid with a Stripe test card.

| Log in as | Role |
|---|---|
| `demo@sunrisedental.test` | Owner (Sara Malik) |
| `alex@sunrisedental.test` | Manager (Alex Shaw) |
| `nadia@sunrisedental.test` | Front desk staff (Nadia Kapoor) |

All three use the password saved in `server/.env` as `SEED_DEMO_PASSWORD`. `mo@sunrisedental.test`
is a pending invite. Stripe test card: `4242 4242 4242 4242`, any future date and CVC.

## Run

```bash
npm run dev                 # API on :5000, web on :3000
npm run db:check -w server  # verify Supabase keys + schema
npm test                    # server test suite (Jest + Supertest, live Supabase)
npm run lint -w client      # frontend lint
npm run zip                 # build the submission zip
```

Health check: `GET http://localhost:5000/api/health` should return `"database":"connected"`.

## Documentation

- API reference: [`docs/API.md`](docs/API.md)
- Database, row level security and role matrix: [`docs/DATABASE.md`](docs/DATABASE.md)
- Diagrams updated for the Express backend: [`docs/DIAGRAMS.md`](docs/DIAGRAMS.md)
- Postman: import [`docs/postman/Slate.postman_collection.json`](docs/postman/Slate.postman_collection.json),
  set `supabaseUrl`, `anonKey` and `password`, then run **Log in**.

## Architecture

```
Browser (Next.js + Redux) ──REST + Supabase JWT──▶ Express API ──▶ Supabase (Postgres + RLS, Storage)
Business website ── widget.js ── iframe /widget/<key> ──public REST──▶ Express API ──▶ OpenAI · Vapi · Firecrawl · Maps · Stripe
Stripe / Vapi ──webhooks──▶ Express API
```

Every dashboard request goes through:

```
helmet → cors → json → route
  → auth (verify Supabase JWT) → loadBusiness (active member?) → requireRole → validate (zod)
  → [checkLimit (plan)] → controller → service → Supabase / external API
  → errorHandler (uniform JSON errors)
```

Public widget routes use `rateLimit → validate → widgetAuth (widget key) → visitorAuth (visitor token)`.

```
server/src/
  config/        env validation, Supabase clients, plans
  middlewares/   auth, loadBusiness, requireRole, validate, planLimits, widgetAuth, rateLimit, upload, errorHandler
  routes/        one file per module, mounted in routes/index.js
  controllers/   req → service → res
  services/      business logic + queries (chat engine, booking, leads, billing, voice, …)
  integrations/  openai, vapi, firecrawl, maps, stripe
  validators/    zod schemas
  jobs/          lead expiry (new leads with no follow-up become Lost)
  utils/         AppError, asyncHandler, slots, leadStateMachine, storage
server/scripts/  db-check.js, seed.js, stripe-setup.js
server/tests/    unit/ + api/ (Supertest against the live database)

client/src/
  app/           pages: landing, auth, onboarding, dashboard/*, widget/[key], preview/[key]
  components/    ui kit, layout, and one folder per feature
  store/         Redux Toolkit store: auth, business, onboarding, toasts, slateApi (RTK Query)
  lib/           api clients, roles, dates, formatting
client/public/widget.js   the embed script
```

## Testing

- `npm test`: 34 suites against the live Supabase project. External APIs are mocked except in the
  `*.live.test.js` files, which call OpenAI, Stripe and Vapi in test mode.
- The main flows were also run in headless Chrome and Edge against the live API, including the
  widget on emulated iPhone, Android and iPad screens.

## Team workflow
- Each person owns whole features end-to-end (see Jira epics KAN-1 to KAN-4).
- Branch per ticket: `feat/KAN-<n>-<topic>`. Commit messages start with the key, e.g. `KAN-31: leads state machine`.
- Push daily, open a PR into `main`, and get 1 review before merging.
