# Deploying Slate

| Part | Where | How |
|---|---|---|
| Frontend (Next.js, `client/`) | Vercel project `slate-fswd` → https://slate-fswd.vercel.app | `vercel deploy --prod` from `client/` |
| API (Express, `server/`) | DigitalOcean droplet, Docker container `slate-api`, port 5050, folder `/opt/slate` | `docker compose up -d --build` |
| Database, auth, storage | Supabase | migrations in `supabase/migrations/` (see `docs/DATABASE.md`) |

The browser only talks to `https://slate-fswd.vercel.app`. Requests to `/api/*` are forwarded by Vercel to the API (`API_ORIGIN`, see `client/next.config.mjs`), so the API needs no domain or SSL of its own, and there's no CORS or mixed-content problem. Stripe and Vapi webhooks use the same path.

## API on the server

```bash
ssh root@<server-ip>
cd /opt/slate
git pull                          # latest main
docker compose up -d --build      # rebuild + restart only slate-api
docker ps --filter name=slate-api # should say (healthy)
docker logs -f slate-api          # logs
```

- Secrets live in `/opt/slate/server/.env` (mode 600, never committed). It uses the same keys as `server/.env.example`, plus:
  - `CLIENT_URL=https://slate-fswd.vercel.app`
  - `PUBLIC_API_URL=https://slate-fswd.vercel.app/api`
- After editing `.env`: `docker compose up -d --force-recreate`.
- The container is capped at 384 MB / 0.75 CPU and restarts automatically. It shares the droplet with other projects: only ever use `docker compose` inside `/opt/slate`.

## Frontend on Vercel

Environment variables (Production):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same as the server's Supabase URL and anon key |
| `NEXT_PUBLIC_API_URL` | `/api` |
| `NEXT_PUBLIC_VAPI_PUBLIC_KEY` | Vapi public key |
| `API_ORIGIN` | `http://<server-ip>:5050` |

`client/vercel.json` sets the framework to Next.js, and `client/package.json` pins Node 22.

## One-time dashboard settings

- **Supabase → Authentication → URL Configuration:** Site URL `https://slate-fswd.vercel.app`, and redirect URL `https://slate-fswd.vercel.app/auth/callback` (signup, reset and invite emails).
- **Stripe (test mode) → Webhooks:** endpoint `https://slate-fswd.vercel.app/api/webhooks/stripe`, with events `checkout.session.completed` and `customer.subscription.created/updated/deleted`. Put its `whsec_...` in `STRIPE_WEBHOOK_SECRET` on the server.
- **Vapi:** save each assistant once in the dashboard, so it syncs with the live webhook URL.
