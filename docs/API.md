# Slate API reference

- **Base URL:** `http://localhost:5000/api`
- **Auth:** `Authorization: Bearer <Supabase access token>`, except where marked *public*.
- **Errors:** always `{ "error": { "code", "message", "details?" } }`.
- **Postman:** import `docs/postman/Slate.postman_collection.json`.

| Status | Code | When |
|---|---|---|
| 400 | `BAD_REQUEST` | Body/query/params failed validation (`details` lists the fields) |
| 401 | `UNAUTHORIZED` | Missing or invalid token |
| 403 | `FORBIDDEN` | Logged in but your role can't do this |
| 404 | `NOT_FOUND` | Doesn't exist, **or you aren't a member** (no data leak) |
| 409 | `CONFLICT` | Duplicate / blocked by current state |
| 502–504 | `UPSTREAM_*` | Google / Firecrawl failed or timed out |

Roles: `owner` · `manager` · `staff`. Every route under `/businesses/:businessId` first checks for an **active membership**.

---

## Health (owner: Ahmad)
| Method | Path | Notes |
|---|---|---|
| GET | `/health` | *public*. `{ status, database: "connected" }` |

## Me (owner: Ahmad)
| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/me` | none | Profile + `memberships[]`. Also activates pending invites sent to your email. |
| PATCH | `/me` | `{ full_name?, avatar_url? }` | |
| DELETE | `/me` | none | Deactivates account. **409** while you own an active business. |

## Businesses (owner: Ahmad)
| Method | Path | Roles | Body | Notes |
|---|---|---|---|---|
| POST | `/businesses` | any user | `{ name, category?, website_url?, address?, lat?, lng?, phone?, hours?, timezone? }` | Creates business + owner membership + Free plan + `widget_key` atomically. **201** |
| GET | `/businesses` | any user | none | `[{ id, role, status, business: {...} }]` |
| GET | `/businesses/:businessId` | all | none | Business + `subscription` + `my_role` |
| PATCH | `/businesses/:businessId` | owner | any create field | |
| DELETE | `/businesses/:businessId` | owner | none | Soft delete (archive). **204** |
| POST | `/businesses/:businessId/logo` | owner | multipart, field `file` | PNG, JPEG or WebP, max 2 MB, stored in the Supabase Storage `logos` bucket (public URL). Replaces the old logo. Returns the business |
| DELETE | `/businesses/:businessId/logo` | owner | none | Removes the logo. **204** |
| POST | `/businesses/import` | any user | `{ url }` | Firecrawl preview: `{ business, services[], faqs[] }`. **Nothing is saved.** Local/private URLs are rejected. |
| GET | `/businesses/:businessId/overview` | all | none | See below |

`hours` format: `{ "mon": [["09:00","13:00"],["14:00","18:00"]], "sat": [["10:00","14:00"]] }`. Missing day = closed.

### Overview response
```json
{
  "period": { "from": "...", "to": "...", "timezone": "Asia/Karachi" },
  "stats": {
    "conversations":       { "current": 15, "previous": 9, "change_pct": 66.7 },
    "leads":               { "current": 10, "previous": 6, "change_pct": 66.7 },
    "appointments_booked": { "current": 5,  "previous": 2, "change_pct": 150 },
    "conversion_rate":     { "current": 50, "previous": 33.3, "change_pct": 50.2 },
    "avg_response_ms":     { "current": 1448, "previous": 1418, "change_pct": 2.1 }
  },
  "channels": { "chat": 11, "voice": 4 },
  "chart": [{ "date": "2026-11-22", "conversations": 2, "leads": 1, "appointments": 0 }],
  "pipeline": { "new": 2, "contacted": 4, "won": 7, "lost": 3 },
  "upcoming_appointments": [{ "scheduled_at": "...", "lead": { "name": "..." }, "service": { "name": "..." } }],
  "recent_activity": [{ "type": "lead.created", "summary": "New lead: Ali Khan", "created_at": "..." }]
}
```
"current" is the last 7 days and "previous" is the 7 days before that. `change_pct` is `null` when previous is 0. Chart days use the business's timezone.

## FAQs (owner: Shahzeb)
Read: any member. Write: owner or manager.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/faqs?search=` | none | `search` matches question or answer |
| POST | `/businesses/:businessId/faqs` | `{ question, answer }` | **201** |
| POST | `/businesses/:businessId/faqs/bulk` | `{ items: [{ question, answer }] }` (max 50) | For saving the website-import preview. **201** |
| GET | `/businesses/:businessId/faqs/:faqId` | none | |
| PATCH | `/businesses/:businessId/faqs/:faqId` | `{ question?, answer? }` | |
| DELETE | `/businesses/:businessId/faqs/:faqId` | none | **204** |

## Services (owner: Shahzeb)
Read: any member. Write: owner or manager.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/services` | none | |
| POST | `/businesses/:businessId/services` | `{ name, description?, price?, duration_minutes? }` | `duration_minutes` defaults to 30 (5–600). **201** |
| POST | `/businesses/:businessId/services/bulk` | `{ items: [...] }` (max 50) | **201** |
| GET | `/businesses/:businessId/services/:serviceId` | none | |
| PATCH | `/businesses/:businessId/services/:serviceId` | any create field | |
| DELETE | `/businesses/:businessId/services/:serviceId` | none | Leads and appointments keep their history (their `service_id` becomes null). **204** |

## Assistants (owner: Shahzeb)
Read: any member. Write: owner or manager.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/assistants` | none | Each item includes `faq_count` and `service_count` |
| POST | `/businesses/:businessId/assistants` | `{ name, tone?, greeting_message?, is_active? }` | `tone`: `friendly` (default), `professional`, `casual` or `formal`. Plan limit: Free/Starter/Growth allow 1, Pro allows 3. Over the limit you get **403 `PLAN_LIMIT`** with `details: { limit, used, plan }`. **201** |
| GET | `/businesses/:businessId/assistants/:assistantId` | none | Includes linked `faqs[]` and `services[]` |
| PATCH | `/businesses/:businessId/assistants/:assistantId` | any create field | |
| DELETE | `/businesses/:businessId/assistants/:assistantId` | none | Also deletes the avatar file. **204** |
| PUT | `/businesses/:businessId/assistants/:assistantId/links` | `{ faqIds?: [], serviceIds?: [] }` | **Replaces** the linked set for whichever lists you send (`[]` unlinks all). Ids must belong to this business, otherwise **400** |
| POST | `/businesses/:businessId/assistants/:assistantId/avatar` | multipart, field `file` | PNG, JPEG or WebP, max 2 MB, stored in the Supabase Storage `avatars` bucket (public URL) |
| POST | `/businesses/:businessId/assistants/:assistantId/preview` | `{ message, history?: [{role, content}] (max 20), draft?: { name?, tone?, greeting_message? } }` | Live preview for the Assistant Builder, using the same prompt as the real widget. `draft` previews unsaved edits. **Nothing is stored.** Returns `{ reply, greeting, response_ms, model }` |

**How changes reach the widget and the chat:**
- The widget uses the business's first **active** assistant. With `is_active: false` (and no other active one), `GET /public/:widgetKey/config` returns `online: false`, and starting a chat gives **409 `ASSISTANT_OFFLINE`**.
- The widget and the chat tools only know the FAQs and services **linked** to that assistant. Deleting an FAQ or service unlinks it automatically.
- Every endpoint above is in the Postman collection (`docs/postman`), under FAQs, Services, Assistants and Public widget.

## Maps (owner: Ahmad)
| Method | Path | Notes |
|---|---|---|
| GET | `/maps/autocomplete?q=&sessionToken=` | `q` ≥ 2 chars → `[{ place_id, description, main_text, secondary_text }]` |
| GET | `/maps/place/:placeId?sessionToken=` | `{ place_id, name, address, lat, lng, phone, website_url }` |

## Public widget (owner: Shahzeb, map: Ahmad)
*Public*, no login. The business is identified by `widgetKey`. Conversation endpoints need the header `X-Visitor-Token`, which is returned when the conversation starts. Rate limited per IP: 120 reads/min, 20 new chats/hour, 15 messages/min. Over the limit you get **429 `RATE_LIMITED`**.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/public/:widgetKey/config` | none | `{ online, business: { name, category, logo_url, address, phone, hours, timezone, has_map }, assistant: { name, avatar_url, greeting } \| null, services: [{ id, name, price, duration_minutes }] }`. `online: false` when there's no active assistant |
| GET | `/public/:widgetKey/map?w=&h=` | none | PNG map with a marker at the business location (Google key stays server-side) |
| POST | `/public/:widgetKey/conversations` | `{ visitor_name?, visitor_contact? }` | Starts a chat and stores the greeting. Returns `{ conversation_id, visitor_token, messages: [greeting] }`. **409 `ASSISTANT_OFFLINE`** if there's no active assistant. **403 `PLAN_LIMIT`** once the monthly chats are used up (Free 50, Starter 150, Growth 500, Pro unlimited). **201** |
| POST | `/public/:widgetKey/conversations/:conversationId/messages` | `{ content }` | Stores the visitor message and an AI reply with `response_ms`. Returns `{ messages: [visitorMessage, reply] }`. If OpenAI fails, a polite fallback reply is stored instead of returning an error. Reopens a resolved conversation |
| POST | `/public/:widgetKey/conversations/:conversationId/photos` | multipart: `file` (PNG, JPEG or WebP, max 2 MB), `caption?` | Visitor sends a photo. Returns the same as sending a message. Photos are private: messages carry `attachment_url`, a link that expires within an hour (`null` without a photo). The AI is told a photo was sent but can't see it. **201** |
| GET | `/public/:widgetKey/conversations/:conversationId/messages?after=ISO` | none | `{ status, messages }`. Poll with `after` = the last `created_at` you have, to pick up staff replies |

A wrong token gives **403**. A missing token gives **401**. A conversation that belongs to another widget gives **404**.

### Slot picker and booking (owner: Sajjad)
The non-AI way to book (NFR-6 fallback), and what the widget's booking buttons use. Only services **linked to the widget's active assistant** are visible (the same list `/config` shows). Other services give **404**, and a widget with no active assistant gives **409 `ASSISTANT_OFFLINE`**. Bookings are rate limited to 10 per hour per IP.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/public/:widgetKey/slots?serviceId&date` | none | `{ date, service, slots: [{ start, time }] }`, the same engine as the dashboard (`booking.service`) |
| POST | `/public/:widgetKey/appointments` | `{ service_id, start, name, contact, conversation_id? }` | `start` must be a `start` value from `/slots`, otherwise **409 `SLOT_UNAVAILABLE`**, and nothing is saved. Creates the lead (or reuses the chat's lead when `conversation_id` is sent, which needs `X-Visitor-Token`), books the appointment and marks the lead **won**. A visitor who loses a simultaneous-click race gets **409 `SLOT_TAKEN`** and their details stay as a **new** lead for follow-up. Returns `{ appointment_id, scheduled_at, when, service }`. **201** |

### Chat tools (owner: Shahzeb)
While answering a visitor message, the assistant can call these tools (`services/chat.service.js`). There are no separate endpoints: they run inside `POST …/conversations/:conversationId/messages`. The model gets at most 3 tool rounds per message and then must reply in text. `response_ms` is the total time of all model calls.

| Tool | Arguments | What it does |
|---|---|---|
| `capture_lead` | `name, contact, service?` | Creates the conversation's lead (one per conversation), or updates it. Also saves `visitor_name` / `visitor_contact` on the conversation. Logs `lead.created` |
| `get_available_slots` | `service, date (YYYY-MM-DD)` | Free start times in the business's timezone: opening hours, in 30-minute steps, where the whole service fits, minus overlapping scheduled appointments and past times. Returns up to 12 as `{ start (ISO), time }`. Dates from today up to 60 days ahead |
| `book_appointment` | `service, start, name, contact` | Re-checks that `start` is still free, saves the lead, inserts the appointment and marks the lead **Won**. Logs `appointment.booked` |

Tools never fail the request. Problems come back to the model as `{ error, message }` so it can explain them: `unknown_service` (lists the services), `invalid_date`, `date_in_past`, `date_too_far`, `missing_details`, `invalid_start`, `slot_unavailable`, `slot_taken`. **No double booking (NFR-6):** the slot is re-checked before inserting, and the unique index on `(business_id, scheduled_at)` turns a race into `slot_taken`.

---

## Conversations (owner: Sajjad)
View, resolve, notes: any member. Delete: owner or manager.

Conversations, Leads, Appointments and the slot picker are all in the Postman collection (`docs/postman`), which saves `conversationId`, `leadId`, `slotStart` and `appointmentId` as you go. `tests/api/pipeline-flow.test.js` runs the whole front-desk flow end to end.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/conversations?channel&status&from&to&search&limit&offset` | none | Newest activity first. `channel`: `chat`/`voice`. `status`: `open`/`resolved`. `from`/`to` filter `started_at` (ISO date). `search` matches visitor name, contact **or message text**. `limit` 1–100 (default 50). Returns `{ items, total, limit, offset }`. Each item has `assistant` and a `last_message` preview |
| GET | `/businesses/:businessId/conversations/:conversationId` | none | Conversation, full `messages[]` (oldest first; staff replies include `staff`), and the linked `lead` or `null` |
| PATCH | `/businesses/:businessId/conversations/:conversationId` | `{ status?, notes? }` | Resolve / reopen, or edit internal notes (`null` clears them). Logs `conversation.resolved` / `conversation.reopened` |
| POST | `/businesses/:businessId/conversations/:conversationId/messages` | `{ content }` (1–2000 chars) | **Staff reply**, any member. Stored as `sender: 'staff'` with the replying user. The visitor's widget picks it up by polling `GET /public/:widgetKey/conversations/:id/messages?after=`. A **New** lead on this conversation becomes **Contacted**. Voice conversations give **409 `CHANNEL_NOT_SUPPORTED`**. **201** with the message |
| DELETE | `/businesses/:businessId/conversations/:conversationId` | none | Deletes the messages too. A linked lead is kept, with `conversation_id` set to `null`. **204** |

## Leads (owner: Sajjad)
View, create, edit, move: any member. Delete: owner or manager.

Status follows **D2 Fig. 14** (`utils/leadStateMachine.js`): `new → contacted | lost`, `contacted → won | lost`. `won` and `lost` are final. Any other move gives **409 `INVALID_TRANSITION`** with `details: { from, to, allowed }`. `status_changed_at` is set by a DB trigger.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/leads?status&search&limit` | none | Newest first. `status` takes one or a comma list (`new,contacted`). `search` matches name or contact. `limit` up to 500 (default 200). Each lead includes `service` |
| POST | `/businesses/:businessId/leads` | `{ name, contact?, service_id?, notes?, conversation_id? }` | Manual lead, always starts **new**. Ids must belong to this business (**400**). One lead per conversation (**409 `LEAD_EXISTS`**). **201** |
| GET | `/businesses/:businessId/leads/:leadId` | none | Lead + `conversation` summary (or `null`) + `appointments[]` |
| PATCH | `/businesses/:businessId/leads/:leadId` | `{ status?, name?, contact?, service_id?, notes? }` | Status changes are checked against the diagram. If someone else moved the lead at the same moment you get **409 `STALE_LEAD`**. Logs `lead.<status>` |
| DELETE | `/businesses/:businessId/leads/:leadId` | none | Appointments are kept (their `lead_id` becomes `null`). **204** |

Automatic moves: a staff reply in Conversations turns a **new** lead into **contacted**. Booking an appointment for a lead (staff or widget chat) makes it **won**.

**Lead expiry job** (`jobs/leadExpiry.job.js`, D2 Fig. 14 "New → Lost: no follow up within window"):
- Runs on `LEAD_EXPIRY_CRON` (default hourly, node-cron) and once when the server starts.
- A lead still **new** after `LEAD_EXPIRY_DAYS` (default 7) since its last status change becomes **lost**. Leads with a scheduled appointment are never expired.
- Logs one `lead.expired` line per business. Failures are logged and never crash the API.

## Appointments (owner: Sajjad)
View, book, reschedule, cancel, complete: any member. Delete: owner or manager. One booking engine (`services/booking.service.js`) serves this API, the chat tools and the public slot picker.

**Booking rules (NFR-6, no double booking):**
- Times are in the business's `timezone`.
- Dates run from today up to 60 days ahead (**400 `DATE_IN_PAST`** / **`DATE_TOO_FAR`**).
- Staff can book any future time that doesn't overlap another scheduled appointment, even outside opening hours. Visitors can only book a computed free slot.
- Any overlap gives **409 `SLOT_UNAVAILABLE`**. If two people book the same time at the same moment, the database unique index lets one through and the other gets **409 `SLOT_TAKEN`**.
- Cancelled appointments free their time.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/appointments?from&to&status&lead_id&limit` | none | Ordered by time. Each includes `service` and `lead` |
| GET | `/businesses/:businessId/appointments/slots?serviceId&date` | none | `date` = `YYYY-MM-DD` (business local). Returns `{ date, service, slots: [{ start (ISO), time }] }`: opening hours in 30-minute steps where the whole service fits, minus overlaps and past times |
| POST | `/businesses/:businessId/appointments` | `{ service_id, scheduled_at (ISO), lead_id? }` | Books it. A linked lead becomes **won**. **201** |
| GET | `/businesses/:businessId/appointments/:appointmentId` | none | |
| PATCH | `/businesses/:businessId/appointments/:appointmentId` | `{ scheduled_at?, service_id? }` | Reschedule (scheduled only, else **409 `NOT_SCHEDULED`**). Same overlap rules, ignoring itself |
| POST | `/businesses/:businessId/appointments/:appointmentId/cancel` | none | `scheduled → cancelled` |
| POST | `/businesses/:businessId/appointments/:appointmentId/complete` | none | `scheduled → completed`, only once it has started (**409 `NOT_STARTED`**) |
| DELETE | `/businesses/:businessId/appointments/:appointmentId` | none | **204** |

---

## Team (owner: Soban)
Role matrix (D1 §4.3): the **owner** manages the team, a **manager** can view it, **staff** have no access. Any member can remove their **own** membership (leave).

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/team` | none | Owner/manager. Owner first, then managers, then staff. Each has `role`, `status` (`active`/`pending`), `invited_email` and `user` (profile, or `null` while pending) |
| POST | `/businesses/:businessId/team/invite` | `{ email, role? }` (`manager`/`staff`, default `staff`) | Owner only. Takes a **seat**: pending invites count against the plan (**403 `PLAN_LIMIT`**). Already invited or a member → **409 `ALREADY_MEMBER`**. Sends the Supabase invite email, linking to `CLIENT_URL/auth/callback`. Someone who already has an account gets no email (`email_sent: false`). The invite turns **active** the first time that person calls `GET /me`. **201** |
| PATCH | `/businesses/:businessId/team/:memberId` | `{ role }` | Owner only. The owner's own role is locked (**409 `OWNER_LOCKED`**). There is no ownership transfer |
| DELETE | `/businesses/:businessId/team/:memberId` | none | Owner removes anyone except themselves (**409 `OWNER_LOCKED`**). Anyone may remove their own membership. Removing a pending invite cancels it. **204** |

Supabase's built-in mailer only sends a few emails per hour. For a real demo, set up SMTP in Supabase (Auth → SMTP). Tests never send email: they create invite links instead.

## Billing (owner: Soban)
Owner only (role matrix). Stripe is the source of truth for paid plans, and the webhook keeps `subscriptions` in sync. Stored `status`: `active`, `canceling` (ends at period end), `past_due`, `unpaid`, `canceled`.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/businesses/:businessId/billing` | none | `{ plan, status, renewed_at, has_subscription, has_billing_account, usage: { conversations, assistants, seats: { used, limit } }, period_start, plans[], test_mode }`. `limit: null` = unlimited. No Stripe ids are returned |
| POST | `/businesses/:businessId/billing/checkout` | `{ plan }` (`starter`/`growth`/`pro`) | **First** paid subscription → `{ url }` (Stripe Checkout). Creates the Stripe customer once. Already subscribed → **409 `ALREADY_SUBSCRIBED`** |
| POST | `/businesses/:businessId/billing/change` | `{ plan }` | Switches an existing subscription (prorated). **Downgrade rule:** blocked while the business uses more assistants or seats than the new plan allows (**409 `DOWNGRADE_BLOCKED`**, `details.blockers`). Returns the billing summary |
| POST | `/businesses/:businessId/billing/portal` | none | `{ url }` for the Stripe customer portal (card, invoices). **409 `NO_BILLING_ACCOUNT`** before the first checkout |
| POST | `/businesses/:businessId/billing/sync` | none | Re-reads the subscription from Stripe and returns the billing summary. The billing page calls it after Checkout or the portal, so the plan is right even if the webhook is late or can't reach the server |
| POST | `/businesses/:businessId/billing/cancel` | none | Cancels **at period end** (`status: canceling`). The plan stays until then |
| POST | `/api/webhooks/stripe` | raw Stripe event | No auth: the **`Stripe-Signature` is verified on the raw body** (bad or missing → **400**). Handles `checkout.session.completed`, `customer.subscription.created/updated` (plan from the price id, status, `renewed_at`) and `customer.subscription.deleted` (back to Free). Events it can't place are acknowledged with `200` so Stripe stops retrying |

**Local testing:** `stripe listen --forward-to localhost:5000/api/webhooks/stripe` prints a `whsec_...` value to put in `STRIPE_WEBHOOK_SECRET`. Pay with test card `4242 4242 4242 4242`.

## Voice / Vapi (owner: Soban)
Each **active** Slate assistant has a matching Vapi assistant built from the **same system prompt as chat**. It is adjusted for voice: no fixed date, short spoken sentences, and it takes name, number and preferred time instead of booking directly.

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/businesses/:businessId/assistants/:assistantId/voice` | none | Owner/manager. Creates or updates the Vapi assistant now. For an **inactive** assistant it removes the Vapi one. Returns `{ vapi_assistant_id }` (or `null`). **503** if Vapi isn't configured |
| POST | `/api/webhooks/vapi` | Vapi server message | `x-vapi-secret` must equal `VAPI_WEBHOOK_SECRET` (missing or wrong → **401**). An **end-of-call-report** becomes a `voice` conversation: transcript as messages (system lines skipped, or the raw transcript as one message), `notes` = Vapi's summary, `visitor_contact` = caller number. A **lead** is created when a number is known. Retries are stored once (by `vapi_call_id`). Other message types are acknowledged and ignored |

- **Automatic sync:** creating, updating or re-linking an assistant syncs it in the background (`VAPI_AUTO_SYNC=true`, never during tests). Deleting an assistant deletes its Vapi assistant. After editing FAQs or services, call the sync endpoint (or save the assistant) so voice uses the new content.
- **Widget:** `GET /public/:widgetKey/config` now includes `voice: { enabled, public_key, assistant_id }` for the Call button (`@vapi-ai/web`, frontend KAN-65). Only the **public** key is ever sent to browsers.
- **Webhooks need a public URL:** set `PUBLIC_API_URL` (e.g. an ngrok URL in development, the Render URL in production) and re-sync. Without it, calls work but aren't saved as conversations.

## Plans, Stripe and Vapi setup (owner: Soban)
- **Plans** live in `server/src/config/plans.js`. It's the one table for prices and limits (Free 50 chats/1 assistant/2 seats, Starter $19 150/1/2, Growth $49 500/1/5, Pro $99 unlimited/3/unlimited) and the Stripe price ids.
- **Stripe** (`integrations/stripe.js`) runs in **test mode only** outside production: the server refuses to start with an `sk_live_` key. Create the three prices once with `npm run stripe:setup -w server -- --write`. It's idempotent (prices are found by `lookup_key`) and writes `STRIPE_PRICE_*` into `server/.env`. Test card: `4242 4242 4242 4242`.
- **Plan limits** (`middlewares/planLimits.js`, `services/usage.service.js`): `checkLimit('conversations' | 'assistants' | 'seats')` on a route. Over the limit you get **403 `PLAN_LIMIT`** with `details: { limit, used, plan, resource }`. What counts: chats **started this calendar month** (UTC), all assistants, and team members **including pending invites** (the owner takes a seat). Used on new widget chats, new assistants and Team invites.
- **Widget auth** (`middlewares/widgetAuth.js`): `widgetAuth` resolves `:widgetKey` to the business (unknown or archived → **404**). `visitorAuth` checks `X-Visitor-Token` against the conversation, timing-safe, pinned to that business (missing **401**, wrong **403**, another widget's conversation **404**). The token is never put on `req`.
- **Vapi** (`integrations/vapi.js`) uses the **private** `VAPI_API_KEY` on the server only. The browser gets `VAPI_PUBLIC_KEY`. Each Slate assistant maps to a Vapi assistant with the same system prompt as chat. Webhooks reach `PUBLIC_API_URL/webhooks/vapi` with the `x-vapi-secret` header.

---

## Security model
Every backend module is documented above. Security works in two layers (NFR-2, NFR-9):
1. **Express:** `auth` → `loadBusiness` → `requireRole` on every business route, `widgetAuth`/`visitorAuth` on public routes, and `checkLimit` for plan limits.
2. **Postgres RLS** (`supabase/migrations/002_rls.sql`): the same role matrix inside the database, for anyone using a user's JWT directly.

See **`docs/DATABASE.md`** for the migration order and the role matrix as enforced by RLS. `tests/api/rls.test.js` checks it against the live database with real user tokens: isolation between businesses, every role on every table.
