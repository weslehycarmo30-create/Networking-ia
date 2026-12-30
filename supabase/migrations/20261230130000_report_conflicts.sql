-- OLIMPO-114: whoever is reported does not take part in their own report, even as staff; and
-- administrators can cancel an invite nobody used.
-- The app's staff screen needs this one: it calls cancel_invite and trusts these policies.

/* Reports about the person who asks. Definer, so it reads the copies without going through the policies
   of reports and report_evidence: no recursion between them. */
create function private.reports_about_me() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select e.report_id from public.report_evidence e where e.author_id = (select auth.uid())
$$;
create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(array['admin'])
$$;

-- The list is worked out once per query, not once per row. The copy follows this policy, because the one
-- on report_evidence asks for the report.
alter policy "own reports, or staff" on public.reports
  using ((account_deleted_at is null or account_deleted_at > now() - (select private.retention()))
    and ((reporter_id = (select auth.uid()) and (select private.is_member())) or (select private.is_staff()))
    and id <> all (array(select private.reports_about_me())));

-- Closing a report leaves a line in the log: without this, the line would tell them it existed.
alter policy "staff reads the log" on public.moderation_log
  using ((select private.is_staff())
    and not (action = 'close_report' and target_id = any (array(select private.reports_about_me()))));

/* Who is reported never closes it, and gets the same answer as for a report that does not exist.
   Who reported leaves it to somebody else, unless nobody else on the staff could do it. */
create or replace function private.close_report(report_id uuid, new_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.require_role(array['moderator', 'admin']);
  target public.reports;
  subject uuid;
begin
  if new_status is null or new_status not in ('resolved', 'dismissed') then
    raise exception 'OLIMPO_INVALID_STATUS' using errcode = '22023';
  end if;
  select * into target from public.reports r where r.id = close_report.report_id and r.status = 'open' for update;
  select e.author_id into subject from public.report_evidence e where e.report_id = close_report.report_id;
  if target.id is null or subject = me then
    raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501';
  end if;
  if target.reporter_id = me and exists (
    select 1 from public.memberships m
    where m.role in ('moderator', 'admin') and m.status = 'active' and m.user_id <> me and m.user_id is distinct from subject
  ) then
    raise exception 'OLIMPO_OWN_REPORT' using errcode = '42501';
  end if;
  update public.reports r set status = new_status where r.id = target.id;
  insert into public.moderation_log (actor_id, action, target_id, detail) values (me, 'close_report', target.id, new_status);
end $$;

-- Every administrator, not only who made it: that person may have left, and the first invite of all,
-- made in the SQL editor, belongs to nobody.
drop policy "admins read the invites they made" on public.invite_codes;
create policy "admins read invites" on public.invite_codes for select to authenticated
  using ((select private.is_admin()));

/* Only an unused one. If somebody is using it at this moment, whoever comes first wins. */
create function private.cancel_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(array['admin']);
  delete from public.invite_codes i where i.id = cancel_invite.invite_id and i.used_at is null;
  if not found then raise exception 'OLIMPO_NOT_ALLOWED' using errcode = '42501'; end if;
end $$;
create function public.cancel_invite(invite_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.cancel_invite(invite_id) $$;

-- New functions start open to everybody.
revoke execute on function private.reports_about_me(), private.is_admin(), private.cancel_invite(uuid), public.cancel_invite(uuid)
  from public, anon, authenticated;
grant execute on function private.reports_about_me(), private.is_admin(), private.cancel_invite(uuid), public.cancel_invite(uuid)
  to authenticated;
