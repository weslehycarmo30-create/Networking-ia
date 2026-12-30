-- OLIMPO-110: database of the closed pilot (decisions D-01, D-02 and D-05, approved 2026-12-29).
-- D-01: only adults with an invite code get in.  D-02: members see rooms, messages and basic
-- profiles; everyone else sees nothing; no private rooms.  D-05: Supabase e-mail link, with the
-- roles participant, moderator and admin.
--
-- How access works here:
--   * every public table has RLS on, and starts with no grant at all;
--   * reading goes through policies; anything with a rule goes through a function;
--   * the functions that need more rights live in `private`, which the API does not expose, and each
--     one checks auth.uid() itself. The ones in `public` only forward to them.
-- D-03, only in part (approved 2026-12-29): when an account is deleted, reports about or by that person
-- and, if it was suspended, a code that recognises its e-mail stay for 90 days. Nothing else stays.
-- Error messages are codes (OLIMPO_...), which the app translates.
-- Not applied anywhere yet. Tested by supabase/tests (docs/SERVIDOR.md).

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────────── Tables ─────────────────────────────

create table public.rooms (
  id text primary key,
  position smallint not null unique
);
insert into public.rooms (id, position) values
  ('athena', 1), ('hephaestus', 2), ('hermes', 3), ('delphi', 4), ('dionysus', 5), ('ares', 6);

-- What other members see. The e-mail stays in auth.users, which the API does not expose.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle text not null unique check (handle ~ '^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$'),
  display_name text not null check (display_name = btrim(display_name) and char_length(display_name) between 2 and 40),
  avatar_id text not null default 'explorer'
    check (avatar_id in ('explorer', 'botanist', 'builder', 'creative', 'observer', 'solar')),
  bio text not null default '' check (char_length(bio) <= 280),
  interests text[] not null default '{}'
    check (cardinality(interests) <= 8 and char_length(array_to_string(interests, '', '')) <= 240),
  territory_affinities text[] not null default '{}'
    check (cardinality(territory_affinities) <= 6
      and territory_affinities <@ array['athena', 'hephaestus', 'hermes', 'delphi', 'dionysus', 'ares'])
);

-- Role, state, age confirmation and rules acceptance: only the person and the staff can read it.
create table public.memberships (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  role text not null default 'participant' check (role in ('participant', 'moderator', 'admin')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  adult_confirmed_at timestamptz not null default now(),
  rules_version integer not null check (rules_version >= 1),
  rules_accepted_at timestamptz not null default now(),
  joined_at timestamptz not null default now()
);

-- Only the hash is kept: whoever reads this table cannot use a code.
create table public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  role text not null default 'participant' check (role in ('participant', 'moderator', 'admin')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz
);
create index invite_codes_created_by_idx on public.invite_codes (created_by);
create index invite_codes_used_by_idx on public.invite_codes (used_by);

create table public.messages (
  -- The app creates the id, so sending again after a dropped connection does not duplicate it.
  id uuid primary key default gen_random_uuid(),
  room_id text not null references public.rooms (id),
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  reply_to uuid,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  -- Last change of any kind, reactions included: the app asks only for what changed since it last looked.
  updated_at timestamptz not null default now(),
  unique (room_id, id),
  -- A reply always points to a message of the same room.
  foreign key (room_id, reply_to) references public.messages (room_id, id) on delete set null (reply_to),
  check (reply_to is distinct from id),
  check (case when deleted_at is null then body = btrim(body) and char_length(body) between 1 and 300 else body = '' end)
);
create index messages_room_created_idx on public.messages (room_id, created_at desc, id);
create index messages_room_updated_idx on public.messages (room_id, updated_at);
create index messages_author_created_idx on public.messages (author_id, created_at desc);
create index messages_reply_idx on public.messages (room_id, reply_to) where reply_to is not null;

create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('👍', '💡', '❤️')),
  primary key (message_id, profile_id)
);
create index message_reactions_profile_idx on public.message_reactions (profile_id);

create table public.saved_messages (
  user_id uuid not null references public.profiles (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  primary key (user_id, message_id)
);
create index saved_messages_message_idx on public.saved_messages (message_id);

create table public.connections (
  id uuid primary key default gen_random_uuid(),
  from_profile_id uuid not null references public.profiles (id) on delete cascade,
  to_profile_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  check (from_profile_id <> to_profile_id)
);
-- One open connection per pair, whoever started it.
create unique index connections_open_pair_idx on public.connections
  (least(from_profile_id, to_profile_id), greatest(from_profile_id, to_profile_id))
  where status in ('pending', 'accepted');
create index connections_from_idx on public.connections (from_profile_id, created_at desc);
create index connections_to_idx on public.connections (to_profile_id, created_at desc);

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  -- Empty once that account is deleted: the report stays, the person's link to it does not.
  reporter_id uuid references public.profiles (id) on delete set null,
  target_type text not null check (target_type in ('message', 'profile')),
  -- No foreign key: the report stays readable if the target is removed.
  target_id uuid not null,
  reason text not null check (reason in ('spam', 'harassment', 'inappropriate', 'scam', 'other')),
  note text check (char_length(note) between 1 and 240),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  -- When the author's or the reporter's account was deleted, whichever came first. The app cannot read
  -- this column (see Grants), so whoever reported does not learn that the other person left.
  account_deleted_at timestamptz,
  unique (reporter_id, target_type, target_id)
);
create index reports_open_idx on public.reports (created_at) where status = 'open';
create index reports_deleted_idx on public.reports (account_deleted_at) where account_deleted_at is not null;

-- What was reported, as it was at that moment: editing or removing it later does not change this copy.
-- Its own table, because who reported reads their report but must not read this. It goes away with the report.
create table public.report_evidence (
  report_id uuid primary key references public.reports (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  content text not null
);
create index report_evidence_author_idx on public.report_evidence (author_id);

-- What the staff did, and the text a moderator removed. Only the staff can read it.
create table public.moderation_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null check (action in ('remove_message', 'suspend', 'reactivate', 'set_role', 'close_report')),
  target_id uuid not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index moderation_log_actor_idx on public.moderation_log (actor_id);

-- Made here, inside the database: it is never in the repository, and nobody but the owner can read it.
create table private.secrets (
  name text primary key,
  value bytea not null
);
insert into private.secrets (name, value) values ('suspended_email', extensions.gen_random_bytes(32));

-- Suspended accounts that were deleted. An HMAC, not a plain hash: without the secret above, trying
-- known e-mails against this table does not work.
create table private.suspended_emails (
  email_code text primary key,
  deleted_at timestamptz not null default now()
);
alter table private.secrets enable row level security;
alter table private.suspended_emails enable row level security;
revoke all on private.secrets, private.suspended_emails from public, anon, authenticated;

-- ───────────────────────────── Who is who ─────────────────────────────

create function private.has_role(allowed text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = any (allowed)
  )
$$;
create function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(array['participant', 'moderator', 'admin'])
$$;
create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(array['moderator', 'admin'])
$$;

/* Stops the call unless the person has one of the roles; returns their id. */
create function private.require_role(allowed text[]) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role(allowed) then
    raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

-- ───────────────────────────── Invites and entry (D-01) ─────────────────────────────

create function private.hash_code(code text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(upper(regexp_replace(code, '[^0-9A-Za-z]', '', 'g')), 'UTF8')), 'hex')
$$;

/* Creates a code and returns it once. Not callable from the app: the first administrator's invite
   is made in the SQL editor (docs/SERVIDOR.md); the others go through create_invite. */
create function private.new_invite(invite_role text, days integer, creator uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  raw text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
begin
  if days is null or days not between 1 and 30 then
    raise exception 'OLIMPO_INVALID_EXPIRY' using errcode = '22023';
  end if;
  insert into public.invite_codes (code_hash, role, created_by, expires_at)
  values (private.hash_code(raw), invite_role, creator, now() + make_interval(days => days));
  return substr(raw, 1, 4) || '-' || substr(raw, 5, 4) || '-' || substr(raw, 9, 4) || '-' || substr(raw, 13, 4);
end $$;

create function private.create_invite(days integer) returns text
language plpgsql security definer set search_path = '' as $$
begin
  return private.new_invite('participant', days, private.require_role(array['admin']));
end $$;

/* The one place that says how long the two kept things last after an account is deleted (D-03). */
create function private.retention() returns interval
language sql immutable set search_path = '' as $$ select interval '90 days' $$;

create function private.email_code(email text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(convert_to(lower(btrim(email)), 'UTF8'), s.value, 'sha256'), 'hex')
  from private.secrets s where s.name = 'suspended_email'
$$;

create function private.is_suspended_email(email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.suspended_emails e
    where e.email_code = private.email_code(email) and e.deleted_at > now() - private.retention()
  )
$$;

create function private.redeem_invite(code text, handle text, display_name text, avatar_id text, is_adult boolean, rules_version integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  invite public.invite_codes;
begin
  if me is null then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
  if is_adult is not true then raise exception 'OLIMPO_ADULTS_ONLY' using errcode = '22023'; end if;
  if rules_version is null then raise exception 'OLIMPO_RULES_REQUIRED' using errcode = '22023'; end if;
  if exists (select 1 from public.memberships m where m.user_id = me) then
    raise exception 'OLIMPO_ALREADY_MEMBER' using errcode = '23505';
  end if;
  -- The lock makes two people with the same code take turns: only the first gets in.
  select * into invite from public.invite_codes i where i.code_hash = private.hash_code(code) for update;
  -- A suspended e-mail gets the same answer as a wrong code, and the code is not spent.
  if invite.id is null or invite.used_at is not null or invite.expires_at <= now()
    or private.is_suspended_email((select u.email from auth.users u where u.id = me)) then
    raise exception 'OLIMPO_INVALID_INVITE' using errcode = '22023';
  end if;
  insert into public.profiles (id, handle, display_name, avatar_id)
  values (me, lower(btrim(handle)), btrim(display_name), avatar_id);
  insert into public.memberships (user_id, role, rules_version) values (me, invite.role, redeem_invite.rules_version);
  update public.invite_codes set used_by = me, used_at = now() where id = invite.id;
end $$;

/* Removes the account and what it owns. Works for a suspended person too. */
create function private.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
  -- One at a time, so two administrators leaving together cannot both see each other.
  perform pg_advisory_xact_lock(110001);
  if exists (select 1 from public.memberships where user_id = me and role = 'admin' and status = 'active')
    and not exists (select 1 from public.memberships where user_id <> me and role = 'admin' and status = 'active') then
    raise exception 'OLIMPO_LAST_ADMIN' using errcode = '22023';
  end if;
  delete from auth.users where id = me;
end $$;

-- ───────────────────────────── After an account is deleted (D-03) ─────────────────────────────
-- Triggers, not code in delete_account, so deleting a user in the Supabase dashboard does the same.

/* A suspended account leaves the code of its e-mail. The staff log forgets everybody who leaves. */
create function private.before_account_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.email is not null and exists (select 1 from public.memberships m where m.user_id = old.id and m.status = 'suspended') then
    insert into private.suspended_emails (email_code) values (private.email_code(old.email))
    on conflict (email_code) do update set deleted_at = now();
  end if;
  delete from public.moderation_log l
  where l.target_id = old.id or l.target_id in (select m.id from public.messages m where m.author_id = old.id);
  return old;
end $$;
create trigger olimpo_before_account_deleted before delete on auth.users
  for each row execute function private.before_account_deleted();

/* Deleting a profile empties reporter_id or author_id; that starts the 90 days of the report. */
create function private.reporter_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.account_deleted_at := coalesce(old.account_deleted_at, now());
  return new;
end $$;
create trigger reports_reporter_left before update of reporter_id on public.reports
  for each row when (old.reporter_id is not null and new.reporter_id is null)
  execute function private.reporter_left();

create function private.author_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.reports r set account_deleted_at = now() where r.id = new.report_id and r.account_deleted_at is null;
  return new;
end $$;
create trigger report_evidence_author_left after update of author_id on public.report_evidence
  for each row when (old.author_id is not null and new.author_id is null)
  execute function private.author_left();

/* Removes for good what passed the 90 days. Until it runs, the policies already hide it and
   redeem_invite already ignores it. */
create function private.purge_expired() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.reports r where r.account_deleted_at <= now() - private.retention();
  delete from private.suspended_emails e where e.deleted_at <= now() - private.retention();
end $$;

-- Every hour, by the database itself. If the project has no pg_cron, the migration stops here with an
-- error instead of going on without the cleaning.
do $$
begin
  if to_regprocedure('cron.schedule(text, text, text)') is null then
    create extension pg_cron with schema pg_catalog;
  end if;
  perform cron.schedule('olimpo-purge-expired', '17 * * * *', 'select private.purge_expired()');
end $$;

-- ───────────────────────────── Messages ─────────────────────────────

/* At most 20 messages a minute per person, also when several are sent at the same time. */
create function private.limit_messages() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(110002, hashtext(new.author_id::text));
  if (select count(*) from public.messages m
      where m.author_id = new.author_id and m.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'OLIMPO_TOO_FAST' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger messages_limit before insert on public.messages
  for each row execute function private.limit_messages();

/* Keeps updated_at right whoever makes the change, with the real time instead of the transaction's. */
create function private.message_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger messages_changed before update on public.messages
  for each row execute function private.message_changed();

create function private.reaction_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.messages m set updated_at = clock_timestamp() where m.id = coalesce(new.message_id, old.message_id);
  return null;
end $$;
create trigger message_reactions_changed after insert or update or delete on public.message_reactions
  for each row execute function private.reaction_changed();

create function private.edit_message(message_id uuid, new_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_role(array['participant', 'moderator', 'admin']);
begin
  update public.messages m set body = btrim(new_body), edited_at = now()
  where m.id = message_id and m.author_id = me and m.deleted_at is null;
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
end $$;

/* The author removes their own; the staff removes anyone's, and that goes to the log. */
create function private.remove_message(message_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_role(array['participant', 'moderator', 'admin']);
  target public.messages;
begin
  select * into target from public.messages m where m.id = message_id and m.deleted_at is null for update;
  if target.id is null or (target.author_id <> me and not private.is_staff()) then
    raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501';
  end if;
  if target.author_id <> me then
    insert into public.moderation_log (actor_id, action, target_id, detail) values (me, 'remove_message', target.id, target.body);
  end if;
  update public.messages m set body = '', deleted_at = now() where m.id = target.id;
end $$;

-- ───────────────────────────── Connections ─────────────────────────────

create function private.request_connection(to_profile uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_role(array['participant', 'moderator', 'admin']);
  created uuid;
begin
  -- Same answer for "does not exist", "suspended" and "blocked", so nobody learns who blocked them.
  if to_profile = me
    or not exists (select 1 from public.memberships m where m.user_id = to_profile and m.status = 'active')
    or exists (select 1 from public.blocks b where (b.blocker_id = me and b.blocked_id = to_profile) or (b.blocker_id = to_profile and b.blocked_id = me)) then
    raise exception 'OLIMPO_CONNECTION_UNAVAILABLE' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(110003, hashtext(me::text));
  if (select count(*) from public.connections c where c.from_profile_id = me and c.created_at > now() - interval '1 day') >= 20 then
    raise exception 'OLIMPO_TOO_FAST' using errcode = '54000';
  end if;
  insert into public.connections (from_profile_id, to_profile_id) values (me, to_profile) returning id into created;
  return created;
end $$;

/* accepted / declined: only who received a pending invite. cancelled: who sent a pending invite, or
   either person once accepted (undoing the connection). */
create function private.update_connection(connection_id uuid, new_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_role(array['participant', 'moderator', 'admin']);
begin
  update public.connections c set status = new_status
  where c.id = connection_id and (
    (new_status in ('accepted', 'declined') and c.status = 'pending' and c.to_profile_id = me)
    or (new_status = 'cancelled' and c.status = 'pending' and c.from_profile_id = me)
    or (new_status = 'cancelled' and c.status = 'accepted' and me in (c.from_profile_id, c.to_profile_id))
  );
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
end $$;

/* Blocking also ends any open connection between the two. */
create function private.close_connections_on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.connections c set status = 'cancelled'
  where c.status in ('pending', 'accepted')
    and least(c.from_profile_id, c.to_profile_id) = least(new.blocker_id, new.blocked_id)
    and greatest(c.from_profile_id, c.to_profile_id) = greatest(new.blocker_id, new.blocked_id);
  return new;
end $$;
create trigger blocks_close_connections after insert on public.blocks
  for each row execute function private.close_connections_on_block();

-- ───────────────────────────── Reports and staff ─────────────────────────────

create function private.submit_report(target_type text, target_id uuid, reason text, note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_role(array['participant', 'moderator', 'admin']);
  created uuid;
  author uuid;
  copy text;
begin
  if target_type = 'message' then
    select m.author_id, m.body into author, copy from public.messages m where m.id = submit_report.target_id;
  elsif target_type = 'profile' then
    select p.id, p.display_name || E'\n' || p.bio into author, copy from public.profiles p where p.id = submit_report.target_id;
  end if;
  if author is null or author = me then
    raise exception 'OLIMPO_INVALID_REPORT' using errcode = '22023';
  end if;
  insert into public.reports (reporter_id, target_type, target_id, reason, note)
  values (me, submit_report.target_type, submit_report.target_id, submit_report.reason, nullif(btrim(submit_report.note), ''))
  returning id into created;
  insert into public.report_evidence (report_id, author_id, content) values (created, author, copy);
  return created;
end $$;

create function private.close_report(report_id uuid, new_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_role(array['moderator', 'admin']);
begin
  if new_status is null or new_status not in ('resolved', 'dismissed') then
    raise exception 'OLIMPO_INVALID_STATUS' using errcode = '22023';
  end if;
  update public.reports r set status = new_status where r.id = report_id and r.status = 'open';
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
  insert into public.moderation_log (actor_id, action, target_id, detail) values (me, 'close_report', report_id, new_status);
end $$;

/* Moderators suspend participants; administrators suspend anyone but themselves. */
create function private.set_suspended(target uuid, suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_role(array['moderator', 'admin']);
begin
  perform pg_advisory_xact_lock(110001);
  update public.memberships m set status = case when suspended then 'suspended' else 'active' end
  where m.user_id = target and target <> me and (m.role = 'participant' or private.has_role(array['admin']));
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
  insert into public.moderation_log (actor_id, action, target_id) values (me, case when suspended then 'suspend' else 'reactivate' end, target);
end $$;

create function private.set_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.require_role(array['admin']);
begin
  perform pg_advisory_xact_lock(110001);
  update public.memberships m set role = new_role where m.user_id = target and target <> me;
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
  insert into public.moderation_log (actor_id, action, target_id, detail) values (me, 'set_role', target, new_role);
end $$;

-- ───────────────────────────── What the app calls ─────────────────────────────
-- Thin and SECURITY INVOKER: the checks are in the private functions above.

create function public.create_invite(days integer default 7) returns text
language sql security invoker set search_path = '' as $$ select private.create_invite(days) $$;
create function public.redeem_invite(code text, handle text, display_name text, avatar_id text, is_adult boolean, rules_version integer) returns void
language sql security invoker set search_path = '' as $$ select private.redeem_invite(code, handle, display_name, avatar_id, is_adult, rules_version) $$;
create function public.delete_account() returns void
language sql security invoker set search_path = '' as $$ select private.delete_account() $$;
create function public.edit_message(message_id uuid, new_body text) returns void
language sql security invoker set search_path = '' as $$ select private.edit_message(message_id, new_body) $$;
create function public.remove_message(message_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.remove_message(message_id) $$;
create function public.request_connection(to_profile uuid) returns uuid
language sql security invoker set search_path = '' as $$ select private.request_connection(to_profile) $$;
create function public.update_connection(connection_id uuid, new_status text) returns void
language sql security invoker set search_path = '' as $$ select private.update_connection(connection_id, new_status) $$;
create function public.submit_report(target_type text, target_id uuid, reason text, note text default null) returns uuid
language sql security invoker set search_path = '' as $$ select private.submit_report(target_type, target_id, reason, note) $$;
create function public.close_report(report_id uuid, new_status text) returns void
language sql security invoker set search_path = '' as $$ select private.close_report(report_id, new_status) $$;
create function public.set_suspended(target uuid, suspended boolean) returns void
language sql security invoker set search_path = '' as $$ select private.set_suspended(target, suspended) $$;
create function public.set_role(target uuid, new_role text) returns void
language sql security invoker set search_path = '' as $$ select private.set_role(target, new_role) $$;

-- ───────────────────────────── Grants ─────────────────────────────
-- Supabase projects may grant everything on new objects: take it all back, then give the minimum.

revoke all on public.rooms, public.profiles, public.memberships, public.invite_codes, public.messages,
  public.message_reactions, public.saved_messages, public.connections, public.blocks, public.reports,
  public.report_evidence, public.moderation_log from public, anon, authenticated;

grant select on public.rooms, public.profiles, public.memberships, public.messages, public.message_reactions,
  public.saved_messages, public.connections, public.blocks, public.report_evidence,
  public.moderation_log to authenticated;
-- Everything about a report but account_deleted_at, so the app has to name the columns.
grant select (id, reporter_id, target_type, target_id, reason, note, status, created_at) on public.reports to authenticated;
-- Everything about an invite but its hash.
grant select (id, role, created_by, created_at, expires_at, used_by, used_at) on public.invite_codes to authenticated;
grant update (display_name, avatar_id, bio, interests, territory_affinities) on public.profiles to authenticated;
-- No created_at: the time is always the server's.
grant insert (id, room_id, author_id, body, reply_to) on public.messages to authenticated;
grant insert, delete on public.message_reactions, public.saved_messages to authenticated;
grant update (emoji) on public.message_reactions to authenticated;
grant insert (blocker_id, blocked_id), delete on public.blocks to authenticated;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.is_member(), private.is_staff(), private.retention(), private.create_invite(integer),
  private.redeem_invite(text, text, text, text, boolean, integer), private.delete_account(),
  private.edit_message(uuid, text), private.remove_message(uuid), private.request_connection(uuid),
  private.update_connection(uuid, text), private.submit_report(text, uuid, text, text),
  private.close_report(uuid, text), private.set_suspended(uuid, boolean), private.set_role(uuid, text)
  to authenticated;

revoke execute on function
  public.create_invite(integer), public.redeem_invite(text, text, text, text, boolean, integer), public.delete_account(),
  public.edit_message(uuid, text), public.remove_message(uuid), public.request_connection(uuid),
  public.update_connection(uuid, text), public.submit_report(text, uuid, text, text),
  public.close_report(uuid, text), public.set_suspended(uuid, boolean), public.set_role(uuid, text)
  from public, anon;
grant execute on function
  public.create_invite(integer), public.redeem_invite(text, text, text, text, boolean, integer), public.delete_account(),
  public.edit_message(uuid, text), public.remove_message(uuid), public.request_connection(uuid),
  public.update_connection(uuid, text), public.submit_report(text, uuid, text, text),
  public.close_report(uuid, text), public.set_suspended(uuid, boolean), public.set_role(uuid, text)
  to authenticated;

-- ───────────────────────────── Row policies (D-02) ─────────────────────────────

alter table public.rooms enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.invite_codes enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.saved_messages enable row level security;
alter table public.connections enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.report_evidence enable row level security;
alter table public.moderation_log enable row level security;

create policy "members read rooms" on public.rooms for select to authenticated
  using ((select private.is_member()));

create policy "members read basic profiles" on public.profiles for select to authenticated
  using ((select private.is_member()));
create policy "members edit their own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid()) and (select private.is_member()))
  with check (id = (select auth.uid()) and (select private.is_member()));

-- A suspended person still reads their own row, so the app can explain what happened.
create policy "own membership, or staff" on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_staff()));

create policy "admins read the invites they made" on public.invite_codes for select to authenticated
  using (created_by = (select auth.uid()) and (select private.is_staff()));

create policy "members read messages" on public.messages for select to authenticated
  using ((select private.is_member()));
create policy "members write as themselves" on public.messages for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_member()));

create policy "members read reactions" on public.message_reactions for select to authenticated
  using ((select private.is_member()));
create policy "members react as themselves" on public.message_reactions for insert to authenticated
  with check (profile_id = (select auth.uid()) and (select private.is_member())
    and exists (select 1 from public.messages m where m.id = message_id and m.deleted_at is null));
create policy "members change their reaction" on public.message_reactions for update to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()))
  with check (profile_id = (select auth.uid()) and (select private.is_member()));
create policy "members remove their reaction" on public.message_reactions for delete to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()));

create policy "own saved messages: read" on public.saved_messages for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member()));
create policy "own saved messages: add" on public.saved_messages for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member()));
create policy "own saved messages: remove" on public.saved_messages for delete to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member()));

create policy "only the two people read a connection" on public.connections for select to authenticated
  using ((select auth.uid()) in (from_profile_id, to_profile_id) and (select private.is_member()));

create policy "own blocks: read" on public.blocks for select to authenticated
  using (blocker_id = (select auth.uid()) and (select private.is_member()));
create policy "own blocks: add" on public.blocks for insert to authenticated
  with check (blocker_id = (select auth.uid()) and (select private.is_member()));
create policy "own blocks: remove" on public.blocks for delete to authenticated
  using (blocker_id = (select auth.uid()) and (select private.is_member()));

create policy "own reports, or staff" on public.reports for select to authenticated
  using ((account_deleted_at is null or account_deleted_at > now() - (select private.retention()))
    and ((reporter_id = (select auth.uid()) and (select private.is_member())) or (select private.is_staff())));

create policy "only staff reads what was reported" on public.report_evidence for select to authenticated
  -- Through the policy above, an expired report hides its copy too.
  using ((select private.is_staff()) and exists (select 1 from public.reports r where r.id = report_id));

create policy "staff reads the log" on public.moderation_log for select to authenticated
  using ((select private.is_staff()));
