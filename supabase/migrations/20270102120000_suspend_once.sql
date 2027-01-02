-- OLIMPO-118: suspending somebody who is already suspended (or bringing back somebody who is active) is done
-- already: it changes nothing and writes nothing in the staff log. Before, a repeated request, after a lost
-- answer or from two people on the staff at once, left one line each time.
-- Lines already repeated stay: the log is not rewritten.

/* Moderators suspend participants; administrators suspend anyone but themselves. Same rules as before, checked
   first, so a repeated request by who may not do it is still refused. The lock makes the second one wait and
   see what the first did. `create or replace` keeps who may call it. */
create or replace function private.set_suspended(target uuid, suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_role(array['moderator', 'admin']);
  wanted text := case when suspended then 'suspended' else 'active' end;
  current_status text;
begin
  perform pg_advisory_xact_lock(110001);
  select m.status into current_status from public.memberships m
  where m.user_id = target and target <> me and (m.role = 'participant' or private.has_role(array['admin']))
  for update;
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
  if current_status = wanted then return; end if;
  update public.memberships m set status = wanted where m.user_id = target;
  insert into public.moderation_log (actor_id, action, target_id) values (me, case when suspended then 'suspend' else 'reactivate' end, target);
end $$;
