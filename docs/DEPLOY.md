# Deploying Slate

The whole app runs in Docker on one server (`docker-compose.yml`):

| Container | What | Port |
|---|---|---|
| `slate-caddy` | Caddy: HTTPS (automatic Let's Encrypt certificate), sends `/api/*` to the API and everything else to the web app | 80, 443 (public) |
| `slate-web` | Next.js frontend (`client/Dockerfile`, standalone build) | 3000 (internal) |
| `slate-api` | Express API (`server/Dockerfile`) | 5000 (internal) |

Database, auth and storage are on Supabase (migrations in `supabase/migrations/`, see `docs/DATABASE.md`).

The browser only talks to one HTTPS address, so there is no CORS or mixed-content problem, and the
microphone works for voice calls (browsers require HTTPS for it). Without a domain, use
`<ip-with-dashes>.sslip.io` (e.g. `168-144-47-52.sslip.io`), which points to the server's IP.

## First setup

```bash
ssh root@<server-ip>
curl -fsSL https://get.docker.com | sh          # Docker + compose plugin
git clone https://github.com/muhammadahmed35243/Slate.git /opt/slate && cd /opt/slate
cp .env.example .env                             # SITE_ADDRESS + public keys for the web build
cp server/.env.example server/.env               # API secrets (chmod 600)
docker compose up -d --build
```

- `.env` (root): `SITE_ADDRESS`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_VAPI_PUBLIC_KEY`.
  These are baked into the web build, so change them → rebuild `web`.
- `server/.env`: as `server/.env.example`, plus `CLIENT_URL=https://<SITE_ADDRESS>` and `PUBLIC_API_URL=https://<SITE_ADDRESS>/api`.
- Neither file is ever committed.

## Everyday commands (in `/opt/slate`)

```bash
docker compose ps                    # status of the 3 containers (api should be healthy)
docker compose logs -f api           # logs (api | web | caddy)
git pull && docker compose up -d --build   # deploy the latest main
docker compose up -d --force-recreate api  # after editing server/.env
docker compose restart               # restart everything
docker compose down                  # stop everything
```

Memory caps: api 384 MB, web 512 MB, caddy 128 MB; all restart automatically.

## One-time dashboard settings

- **Supabase → Authentication → URL Configuration:** Site URL `https://<SITE_ADDRESS>`, redirect URL `https://<SITE_ADDRESS>/auth/callback`.
- **Stripe (test mode) → Webhooks:** `https://<SITE_ADDRESS>/api/webhooks/stripe` with `checkout.session.completed` and `customer.subscription.created/updated/deleted`; its `whsec_...` goes in `STRIPE_WEBHOOK_SECRET`.
- **Vapi:** save each assistant once (or re-sync) so calls report to `https://<SITE_ADDRESS>/api/webhooks/vapi`.

## Alternative: frontend on Vercel

`client/next.config.mjs` forwards `/api/*` to `API_ORIGIN` when that variable is set, so the frontend can
also run on Vercel (`client/vercel.json`) with only the API in Docker.
