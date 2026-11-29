-- Slate: 002_rls.sql  (KAN-38)
-- Row Level Security: the database's own copy of the role matrix (D1 §4.3, PLAN.md §3).
-- Run in the Supabase SQL Editor after 001_schema.sql, 001b_grants.sql, 003_triggers.sql
-- and 005_functions.sql. Safe to re-run (functions are replaced, policies re-created).
--
-- Who is affected:
--   service_role (the Express admin client)  → bypasses RLS, unchanged.
--   authenticated (a user's own JWT, e.g. supabase-js in the browser or req.db) → only
--     sees and changes rows of businesses where they are an ACTIVE member, by role.
--   anon → no grants at all (001b), so nothing.
-- Before this file every table had RLS on with no policies (deny all for users).

-- ───────────── helper functions ─────────────
-- security definer so policies can read business_members without recursing into its RLS.

create or replace function public.is_member(bid uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from business_members
    where business_id = bid and user_id = auth.uid() and status = 'active'
  );
$$;

create or replace function public.has_role(bid uuid, roles member_role[])
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from business_members
    where business_id = bid and user_id = auth.uid() and status = 'active' and role = any (roles)
  );
$$;

-- True when the logged-in user shares an active business with that profile (team lists).
create or replace function public.is_teammate(profile_id uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1
    from business_members me
    join business_members them on them.business_id = me.business_id
    where me.user_id = auth.uid() and me.status = 'active'
      and them.user_id = profile_id and them.status = 'active'
  );
$$;

revoke all on function public.is_member(uuid), public.has_role(uuid, member_role[]), public.is_teammate(uuid) from public, anon;
grant execute on function public.is_member(uuid), public.has_role(uuid, member_role[]), public.is_teammate(uuid) to authenticated, service_role;

-- ───────────── RLS on every table ─────────────
alter table profiles            enable row level security;
alter table businesses          enable row level security;
alter table business_members    enable row level security;
alter table assistants          enable row level security;
alter table faqs                enable row level security;
alter table services            enable row level security;
alter table assistant_faqs      enable row level security;
alter table assistant_services  enable row level security;
alter table conversations       enable row level security;
alter table messages            enable row level security;
alter table leads               enable row level security;
alter table appointments        enable row level security;
alter table subscriptions       enable row level security;
alter table activity_log        enable row level security;

-- Re-runnable: drop every policy this file creates, then create them again.
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and policyname like 'slate_%'
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- ───────────── profiles ─────────────
create policy slate_profiles_select on profiles for select to authenticated
  using (id = auth.uid() or public.is_teammate(id));
create policy slate_profiles_update on profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- ───────────── businesses ─────────────
-- Created only through create_business() (service role), so no insert policy.
create policy slate_businesses_select on businesses for select to authenticated
  using (public.is_member(id));
create policy slate_businesses_update on businesses for update to authenticated
  using (public.has_role(id, '{owner}')) with check (public.has_role(id, '{owner}'));
create policy slate_businesses_delete on businesses for delete to authenticated
  using (public.has_role(id, '{owner}'));

-- ───────────── team (business_members) ─────────────
-- Owner manages, manager views, staff only see their own row.
create policy slate_members_select on business_members for select to authenticated
  using (user_id = auth.uid() or public.has_role(business_id, '{owner,manager}'));
create policy slate_members_insert on business_members for insert to authenticated
  with check (public.has_role(business_id, '{owner}') and role <> 'owner');
create policy slate_members_update on business_members for update to authenticated
  using (public.has_role(business_id, '{owner}') and role <> 'owner')
  with check (public.has_role(business_id, '{owner}') and role <> 'owner');
create policy slate_members_delete on business_members for delete to authenticated
  using ((public.has_role(business_id, '{owner}') or user_id = auth.uid()) and role <> 'owner');

-- ───────────── assistants, FAQs, services: read all members, write owner/manager ─────────────
create policy slate_assistants_select on assistants for select to authenticated using (public.is_member(business_id));
create policy slate_assistants_write  on assistants for all to authenticated
  using (public.has_role(business_id, '{owner,manager}')) with check (public.has_role(business_id, '{owner,manager}'));

create policy slate_faqs_select on faqs for select to authenticated using (public.is_member(business_id));
create policy slate_faqs_write  on faqs for all to authenticated
  using (public.has_role(business_id, '{owner,manager}')) with check (public.has_role(business_id, '{owner,manager}'));

create policy slate_services_select on services for select to authenticated using (public.is_member(business_id));
create policy slate_services_write  on services for all to authenticated
  using (public.has_role(business_id, '{owner,manager}')) with check (public.has_role(business_id, '{owner,manager}'));

-- Link tables have no business_id: go through the assistant (and check the linked row is ours too).
create policy slate_assistant_faqs_select on assistant_faqs for select to authenticated
  using (exists (select 1 from assistants a where a.id = assistant_id and public.is_member(a.business_id)));
create policy slate_assistant_faqs_write on assistant_faqs for all to authenticated
  using (exists (select 1 from assistants a where a.id = assistant_id and public.has_role(a.business_id, '{owner,manager}')))
  with check (exists (
    select 1 from assistants a join faqs f on f.business_id = a.business_id
    where a.id = assistant_id and f.id = faq_id and public.has_role(a.business_id, '{owner,manager}')
  ));

create policy slate_assistant_services_select on assistant_services for select to authenticated
  using (exists (select 1 from assistants a where a.id = assistant_id and public.is_member(a.business_id)));
create policy slate_assistant_services_write on assistant_services for all to authenticated
  using (exists (select 1 from assistants a where a.id = assistant_id and public.has_role(a.business_id, '{owner,manager}')))
  with check (exists (
    select 1 from assistants a join services s on s.business_id = a.business_id
    where a.id = assistant_id and s.id = service_id and public.has_role(a.business_id, '{owner,manager}')
  ));

-- ───────────── conversations, messages, leads, appointments ─────────────
-- Every member views, replies, resolves and books; only owner/manager delete.
create policy slate_conversations_select on conversations for select to authenticated using (public.is_member(business_id));
create policy slate_conversations_insert on conversations for insert to authenticated with check (public.is_member(business_id));
create policy slate_conversations_update on conversations for update to authenticated
  using (public.is_member(business_id)) with check (public.is_member(business_id));
create policy slate_conversations_delete on conversations for delete to authenticated
  using (public.has_role(business_id, '{owner,manager}'));

-- A message's business must match its conversation's business.
create policy slate_messages_select on messages for select to authenticated using (public.is_member(business_id));
create policy slate_messages_insert on messages for insert to authenticated
  with check (
    public.is_member(business_id)
    and exists (select 1 from conversations c where c.id = conversation_id and c.business_id = messages.business_id)
    and (sender <> 'staff' or staff_user_id = auth.uid())
  );
create policy slate_messages_delete on messages for delete to authenticated
  using (public.has_role(business_id, '{owner,manager}'));

create policy slate_leads_select on leads for select to authenticated using (public.is_member(business_id));
create policy slate_leads_insert on leads for insert to authenticated with check (public.is_member(business_id));
create policy slate_leads_update on leads for update to authenticated
  using (public.is_member(business_id)) with check (public.is_member(business_id));
create policy slate_leads_delete on leads for delete to authenticated
  using (public.has_role(business_id, '{owner,manager}'));

create policy slate_appointments_select on appointments for select to authenticated using (public.is_member(business_id));
create policy slate_appointments_insert on appointments for insert to authenticated with check (public.is_member(business_id));
create policy slate_appointments_update on appointments for update to authenticated
  using (public.is_member(business_id)) with check (public.is_member(business_id));
create policy slate_appointments_delete on appointments for delete to authenticated
  using (public.has_role(business_id, '{owner,manager}'));

-- ───────────── subscriptions: owner reads; only the server (Stripe webhook) writes ─────────────
create policy slate_subscriptions_select on subscriptions for select to authenticated
  using (public.has_role(business_id, '{owner}'));

-- ───────────── activity log: members read; members add entries as themselves ─────────────
create policy slate_activity_select on activity_log for select to authenticated using (public.is_member(business_id));
create policy slate_activity_insert on activity_log for insert to authenticated
  with check (public.is_member(business_id) and actor_id = auth.uid());
