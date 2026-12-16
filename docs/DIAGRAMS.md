# Slate: Updated Diagrams

Deliverable 2 drew Slate with the backend inside Next.js API routes. The final build uses a
**separate Node + Express API** (`server/`), with a Next.js + Redux Toolkit frontend (`client/`).
These diagrams replace the Deliverable 2 figures that show the backend. GitHub draws the Mermaid
code as pictures.

| Deliverable 2 figure | Here | What changed |
|---|---|---|
| Fig. 2 Entity Relationship Diagram | [Database](#database-fig-2) | Columns and tables added while building (assistant links, activity log, attachments, tokens) |
| Fig. 5 Architecture Diagram | [Architecture](#architecture-fig-5) | Express API between the browser and Supabase / external APIs |
| Fig. 9 Sequence: Visitor Sends a Chat Message | [Chat message](#visitor-sends-a-chat-message-fig-9) | Express routes, middlewares and services instead of a Next.js route |
| Fig. 10 Sequence: Owner Invites a Team Member | [Invite](#owner-invites-a-team-member-fig-10) | Same, plus the seat limit check |
| Fig. 11 Component Diagram | [Components](#components-fig-11) | Express layers; Redux store in the client |
| Fig. 12 Package Diagram | [Packages](#packages-fig-12) | `client/`, `server/`, `supabase/` |
| Fig. 13 Deployment Diagram | [Deployment](#deployment-fig-13) | Two deployed apps (web + API) instead of one |

Use case, domain model, class, activity, system sequence and lead state diagrams (Fig. 1, 3, 4,
6, 7, 8, 14) are unchanged: they describe behaviour, not where the code runs.

## Architecture (Fig. 5)

```mermaid
flowchart LR
  subgraph Browser
    D["Dashboard<br/>Next.js + Redux Toolkit"]
    W["Chat widget<br/>iframe on the business website"]
  end
  subgraph API["Express API (server/)"]
    MW["Middlewares<br/>auth · loadBusiness · requireRole<br/>validate · planLimits · widgetAuth · rateLimit"]
    S["Services<br/>business logic"]
    I["Integrations"]
  end
  subgraph Supabase
    AU["Auth"]
    DB[("Postgres + RLS")]
    ST["Storage<br/>logos · avatars · chat photos"]
  end
  D -- "sign up / log in" --> AU
  D -- "REST + Bearer JWT" --> MW
  W -- "public REST, no login<br/>widget key + visitor token" --> MW
  W -- "voice call (public key)" --> VAPI
  MW --> S --> DB
  S --> ST
  S --> I
  I --> OAI["OpenAI"] & VAPI["Vapi"] & FC["Firecrawl"] & GM["Google Maps"] & STR["Stripe"]
  STR -- "webhook" --> MW
  VAPI -- "end-of-call webhook" --> MW
```

All secret keys stay in the Express server. The browser only gets the Supabase publishable key
and the Vapi public key.

## Visitor sends a chat message (Fig. 9)

```mermaid
sequenceDiagram
  actor V as Visitor
  participant W as Widget (iframe)
  participant R as Express route<br/>/public/:widgetKey/...
  participant M as rateLimit · validate ·<br/>widgetAuth · visitorAuth
  participant WS as widget.service
  participant CS as chat.service
  participant O as OpenAI
  participant B as booking / lead services
  participant DB as Supabase Postgres

  V->>W: types a message
  W->>R: POST /conversations/:id/messages<br/>X-Visitor-Token
  R->>M: check rate, body, widget key, token
  M->>DB: business by widget key, conversation by id
  M-->>R: req.widget, req.conversation
  R->>WS: sendMessage()
  par at the same time
    WS->>DB: insert visitor message
    WS->>DB: last 20 messages
    WS->>DB: assistant + linked FAQs and services
  end
  WS->>CS: runChat(prompt, history)
  CS->>O: chat completion with 3 tools
  alt the model calls a tool
    O-->>CS: capture_lead / get_available_slots / book_appointment
    CS->>B: run the tool
    B->>DB: lead, free slots or appointment<br/>(unique index blocks double booking)
    CS->>O: tool result
  end
  O-->>CS: reply text
  alt OpenAI fails
    CS-->>WS: booking confirmation if one was saved,<br/>otherwise a polite fallback
  end
  WS->>DB: insert assistant reply (with response time)
  WS-->>W: visitor message + reply
  W-->>V: shows the reply
  loop every 4 s while open
    W->>R: GET messages?after=… (staff replies)
  end
```

## Owner invites a team member (Fig. 10)

```mermaid
sequenceDiagram
  actor O as Owner
  participant UI as Team page (Redux)
  participant R as Express route<br/>/businesses/:bid/team/invite
  participant M as auth · loadBusiness ·<br/>requireRole(owner) · validate · checkLimit(seats)
  participant T as team.service
  participant A as Supabase Auth
  participant DB as Supabase Postgres
  actor N as New member

  O->>UI: email + role, Send invite
  UI->>R: POST {email, role}, Bearer JWT
  R->>M: verify JWT, membership, role, body
  M->>DB: count active + pending members
  alt plan seats are full
    M-->>UI: 403 PLAN_LIMIT
    UI-->>O: "See plans" prompt
  else seat free
    M->>T: invite()
    T->>DB: insert pending member row
    T->>A: inviteUserByEmail (or a sign-in link if they have an account)
    A-->>N: invitation email
    T->>DB: activity log entry
    T-->>UI: 201 member
    UI-->>O: shown as "Invited"
  end
  N->>A: opens the link, sets a password
  N->>R: GET /me
  R->>DB: pending invites for this email become active
```

## Components (Fig. 11)

```mermaid
flowchart TB
  subgraph client["client/ (Next.js App Router)"]
    pages["app/ pages<br/>landing · auth · onboarding · dashboard/* · widget · preview"]
    comps["components/<br/>ui · layout · assistant · conversations · leads · appointments · widget"]
    store["store/ Redux Toolkit<br/>auth · business · onboarding · toasts slices<br/>slateApi (RTK Query)"]
    lib["lib/<br/>api.js · publicApi.js · supabase.js · roles.js"]
    widgetjs["public/widget.js<br/>embed loader"]
    pages --> comps --> store --> lib
  end
  subgraph server["server/ (Express)"]
    routes["routes/ (one per module)"] --> mws["middlewares/"] --> ctrls["controllers/"] --> svcs["services/"]
    svcs --> ints["integrations/<br/>openai · vapi · firecrawl · maps · stripe"]
    svcs --> utils["utils/<br/>slots · leadStateMachine · storage"]
    jobs["jobs/leadExpiry (cron)"] --> svcs
  end
  lib -- HTTP --> routes
  svcs --> supa[("Supabase")]
```

## Packages (Fig. 12)

```mermaid
flowchart LR
  root["FSWD_PROJECT (npm workspaces)"]
  root --> client["client/<br/>ui package"]
  root --> server["server/"]
  root --> supa["supabase/<br/>migrations · seed.sql"]
  root --> docs["docs/<br/>API · DATABASE · DIAGRAMS · postman"]
  server --> api["api<br/>routes · controllers · middlewares · validators"]
  server --> services["services<br/>domain logic"]
  server --> integrations["integrations<br/>external APIs"]
  server --> config["config<br/>env · supabase · plans"]
  api --> services --> integrations
  services --> config
```

## Deployment (Fig. 13)

```mermaid
flowchart LR
  user["Owner / staff browser"] --> web
  site["Business website<br/>&lt;script src=…/widget.js&gt;"] --> web
  subgraph Vercel
    web["Next.js app (client/)<br/>dashboard · widget iframe"]
  end
  subgraph Render["Render (or Railway)"]
    api["Express API (server/)<br/>+ lead expiry cron"]
  end
  web -- "HTTPS /api" --> api
  api --> supa[("Supabase cloud<br/>Postgres · Auth · Storage")]
  api --> ext["OpenAI · Vapi · Firecrawl<br/>Google Maps · Stripe"]
  ext -- "webhooks" --> api
```

The API allows browser requests only from the web app's address (`CLIENT_URL`). Only the
widget pages may be shown inside other websites.

## Database (Fig. 2)

```mermaid
erDiagram
  profiles ||--o{ businesses : owns
  profiles ||--o{ business_members : "is member"
  businesses ||--o{ business_members : has
  businesses ||--|| subscriptions : has
  businesses ||--o{ assistants : has
  businesses ||--o{ faqs : has
  businesses ||--o{ services : has
  assistants ||--o{ assistant_faqs : links
  faqs ||--o{ assistant_faqs : ""
  assistants ||--o{ assistant_services : links
  services ||--o{ assistant_services : ""
  businesses ||--o{ conversations : has
  assistants ||--o{ conversations : answers
  conversations ||--o{ messages : contains
  conversations ||--o| leads : "may create"
  services ||--o{ leads : "interested in"
  leads ||--o{ appointments : books
  services ||--o{ appointments : for
  businesses ||--o{ activity_log : records

  businesses {
    uuid id PK
    text name
    jsonb hours
    text timezone
    text widget_key UK
    float lat
    float lng
    timestamptz archived_at
  }
  business_members {
    uuid id PK
    uuid user_id FK
    text invited_email
    enum role "owner, manager, staff"
    enum status "pending, active"
  }
  conversations {
    uuid id PK
    enum channel "chat, voice"
    enum status "open, resolved"
    text visitor_token
    text vapi_call_id
    text notes
  }
  messages {
    uuid id PK
    enum sender "visitor, assistant, staff"
    text content
    text attachment_path
    int response_ms
  }
  leads {
    uuid id PK
    text name
    text contact
    enum status "new, contacted, won, lost"
  }
  appointments {
    uuid id PK
    timestamptz scheduled_at
    enum status "scheduled, cancelled, completed"
  }
  subscriptions {
    uuid id PK
    enum plan_name "free, starter, growth, pro"
    text stripe_customer_id
    text stripe_subscription_id
    text status
  }
```

A partial unique index on `appointments (business_id, scheduled_at) where status = 'scheduled'`
blocks double booking. Every table has row level security; see [`DATABASE.md`](DATABASE.md).
