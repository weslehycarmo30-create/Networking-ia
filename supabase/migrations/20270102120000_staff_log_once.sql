-- OLIMPO-118: suspending, bringing back or naming somebody who is already that way is done already: it changes
-- nothing and writes nothing in the staff log. Before, a repeated request, after a lost answer or from two
-- people on the staff at once, left one line each time.
-- Lines already repeated stay: the log is not rewritten.
--
-- In both functions:
--   1. Who may not do it is refused first, whatever the person's state is.
--   2. The lock (the same one delete_account takes) lets one through at a time. Whoever waited is checked
--      again: otherwise two administrators removing each other at once would leave the pilot without any.
--   3. The person's row is locked before its value is read.
-- `create or replace` keeps who may call them.

/* Moderators suspend participants; administrators suspend anyone but themselves. */
create or replace function private.set_suspended(target uuid, suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_role(array['moderator', 'admin']);
  wanted text := case when suspended then 'suspended' else 'active' end;
  current_status text;
begin
  perform pg_advisory_xact_lock(110001);
  perform private.require_role(array['moderator', 'admin']);
  select m.status into current_status from public.memberships m
  where m.user_id = target and target <> me and (m.role = 'participant' or private.has_role(array['admin']))
  for update;
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
  if current_status = wanted then return; end if;
  update public.memberships m set status = wanted where m.user_id = target;
  insert into public.moderation_log (actor_id, action, target_id) values (me, case when suspended then 'suspend' else 'reactivate' end, target);
end $$;

/* Administrators name anyone but themselves, so the one who asks is always still there. A role that does not
   exist is never the current one: the table refuses it, as before. */
create or replace function private.set_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_role(array['admin']);
  current_role_name text;
begin
  perform pg_advisory_xact_lock(110001);
  perform private.require_role(array['admin']);
  select m.role into current_role_name from public.memberships m
  where m.user_id = target and target <> me
  for update;
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
  if current_role_name = new_role then return; end if;
  update public.memberships m set role = new_role where m.user_id = target;
  insert into public.moderation_log (actor_id, action, target_id, detail) values (me, 'set_role', target, new_role);
end $$;
