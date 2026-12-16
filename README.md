# Slate: AI Front Desk

CS-301 L Full Stack Web Development Lab, Air University, Fall 2026.

**Team:** Muhammad Ahmad (241801), Sajjad Amjad (241876), Soban Farooq (241843), Shahzeb Hussain (241891)

| Link | |
|---|---|
| Jira board | https://muhammadahmed8775.atlassian.net/jira/software/projects/KAN/boards/1 |
| GitHub | https://github.com/muhammadahmed35243/Slate |

| Part | Tech | Folder |
|---|---|---|
| Frontend | Next.js (App Router, JavaScript, Tailwind) | `client/` |
| Backend API | Node + Express | `server/` |
| Database / Auth / Storage | Supabase (Postgres + RLS) | `supabase/` |
| External APIs | OpenAI, Vapi, Firecrawl, Google Maps, Stripe | `server/src/integrations/` |

## Setup

```bash
npm install                 # installs client + server (npm workspaces)
```

1. Copy `server/.env.example` to `server/.env` and fill in:
   - the Supabase URL, the publishable key and the **secret** key (server-only, never commit it);
   - `FIRECRAWL_API_KEY`;
   - `GOOGLE_MAPS_API_KEY`, with Places API (New), Geocoding API and Maps Static API enabled.
2. Copy `client/.env.example` to `client/.env.local` and fill in the Supabase URL and the **publishable** key.
3. In the Supabase dashboard, open the SQL Editor and run the migrations in order: `001_schema.sql`, `001b_grants.sql`, `002_rls.sql`, `003_triggers.sql`, `005_functions.sql`, `006_attachments.sql`. Storage buckets are created automatically.
4. Load the demo data with `npm run seed -w server`. This creates the **Sunrise Dental** business, owned by `demo@sunrisedental.test`. The password is saved to `server/.env` as `SEED_DEMO_PASSWORD`.

## Run

```bash
npm run dev                 # API on :5000, web on :3000
npm run db:check -w server  # verify Supabase keys + schema
npm test                    # server test suite (Jest + Supertest)
npm run zip                 # build slate-backend.zip for submission
```

Health check: `GET http://localhost:5000/api/health` should return `"database":"connected"`.

## API
- Reference: [`docs/API.md`](docs/API.md)
- Postman: import [`docs/postman/Slate.postman_collection.json`](docs/postman/Slate.postman_collection.json), set `supabaseUrl`, `anonKey` and `password`, then run **Log in**.

## Backend architecture

```
request → helmet → cors → json → routes
        → auth (verify Supabase JWT) → loadBusiness (active member?) → requireRole → validate (zod)
        → controller → service → Supabase / external API
        → errorHandler (uniform JSON errors)
```

```
server/src/
  config/        env validation, Supabase clients, plans
  middlewares/   auth, loadBusiness, requireRole, validate, errorHandler
  routes/        one file per module, mounted in routes/index.js
  controllers/   req → service → res
  services/      business logic + queries
  integrations/  firecrawl.js, maps.js (openai, stripe, vapi to come)
  validators/    zod schemas
  utils/         AppError, asyncHandler
server/scripts/  db-check.js, seed.js
server/tests/    unit/ + api/ (Supertest against the live database)
```

## Team workflow
- Each person owns whole features end-to-end (see Jira epics KAN-1 to KAN-4).
- Branch per ticket: `feat/KAN-<n>-<topic>`. Commit messages start with the key, e.g. `KAN-31: leads state machine`.
- Push daily, open a PR into `main`, and get 1 review before merging.
