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

## Maps (owner: Ahmad)
| Method | Path | Notes |
|---|---|---|
| GET | `/maps/autocomplete?q=&sessionToken=` | `q` ≥ 2 chars → `[{ place_id, description, main_text, secondary_text }]` |
| GET | `/maps/place/:placeId?sessionToken=` | `{ place_id, name, address, lat, lng, phone, website_url }` |

## Public widget
| Method | Path | Notes |
|---|---|---|
| GET | `/public/:widgetKey/map?w=&h=` | *public*. PNG map with a marker at the business location (Google key stays server-side) |

---

## Still to be added by module owners
| Module | Owner |
|---|---|
| Chat (OpenAI tool calling), public widget config/conversations/messages | Shahzeb |
| Conversations, Leads, Appointments, slots, public booking | Sajjad |
| Team & invites, Billing + Stripe webhook, Vapi webhook, RLS | Soban |

Each owner adds their own section here in the same format.
