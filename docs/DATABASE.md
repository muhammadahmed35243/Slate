# Slate database

Supabase Postgres. Migrations live in `supabase/migrations/`. Run them in the Supabase SQL Editor in this order:

| Order | File | What it does |
|---|---|---|
| 1 | `001_schema.sql` | Tables, enums, indexes (incl. the no-double-booking unique index) |
| 2 | `001b_grants.sql` | Grants: `service_role` everything, `authenticated` CRUD (filtered by RLS), `anon` nothing |
| 3 | `003_triggers.sql` | Profile on signup, `updated_at`, `leads.status_changed_at`, `conversations.last_message_at` |
| 4 | `005_functions.sql` | `create_business()` and other RPCs used by Express |
| 5 | `006_attachments.sql` | `messages.attachment_path` for photos sent in a chat |
| 5 | `002_rls.sql` | Row Level Security: helper functions + 37 policies on 14 tables |

`002_rls.sql` is safe to re-run. To check it's applied:

```sql
select count(*) as policies, count(distinct tablename) as tables
from pg_policies where schemaname = 'public' and policyname like 'slate_%';
-- expected: 37 policies, 14 tables
```

## Two layers of security (NFR-2, NFR-9)

1. **Express:** `auth` → `loadBusiness` (active membership) → `requireRole(...)` on every route. Express talks to Postgres with the **service role**, which bypasses RLS, and every query is pinned to the verified business.
2. **Postgres RLS:** applies to anyone using a **user's own JWT**: `supabase-js` in the browser (the anon key is public), or `req.db` in Express. Even if a route had a bug, or someone called the Supabase API directly, a user only reaches rows of businesses they are an **active** member of, within their role.

## Helper functions (`security definer`, callable by logged-in users only)

| Function | True when the logged-in user… |
|---|---|
| `is_member(bid)` | is an **active** member of business `bid` |
| `has_role(bid, roles[])` | is an active member of `bid` with one of `roles` |
| `is_teammate(profile_id)` | shares an active business with that profile (team lists show names) |

## Role matrix (D1 §4.3) as enforced by RLS

| Table | Read | Create | Update | Delete |
|---|---|---|---|---|
| `profiles` | yourself + teammates | (signup trigger) | yourself | – |
| `businesses` | members | (via `create_business()` only) | owner | owner |
| `business_members` | your own row; owner/manager see all | owner (not as owner) | owner (not the owner row) | owner, or yourself (leave); never the owner row |
| `assistants`, `faqs`, `services` | members | owner, manager | owner, manager | owner, manager |
| `assistant_faqs`, `assistant_services` | members (via the assistant) | owner, manager, and the FAQ/service must be the same business's | owner, manager | owner, manager |
| `conversations`, `leads`, `appointments` | members | members | members | owner, manager |
| `messages` | members | members; the conversation must be the same business's; a `staff` message must be from yourself | – (immutable) | owner, manager |
| `subscriptions` | owner | – (Stripe webhook via service role) | – | – |
| `activity_log` | members | members, as themselves | – | – |

"Members" means active members of that row's business. Pending invites see nothing until they log in and `GET /me` activates them.

## Tables (summary)

See `001_schema.sql` for every column. The main relationships:

- `businesses` 1—n `business_members` (n—1 `profiles`), `assistants`, `faqs`, `services`, `conversations`, `leads`, `appointments`, `activity_log`. 1—1 `subscriptions`.
- `assistants` n—n `faqs` / `services` through `assistant_faqs` / `assistant_services`.
- `conversations` 1—n `messages`. 1—0..1 `leads` (`leads.conversation_id` unique).
- `leads` 1—n `appointments`. `appointments` n—1 `services`.
- No double booking: unique `(business_id, scheduled_at)` where `status = 'scheduled'`.
