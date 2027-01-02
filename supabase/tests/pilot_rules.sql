-- OLIMPO-110: who can do what in the pilot. Stops at the first rule that does not hold.
-- Everybody here is fictional. Runs after supabase_shim.sql and the migrations.
create schema t;
grant usage on schema t to anon, authenticated;

/* Runs a query as one person (null = nobody logged in): first column as text, or 'ERR ' + message. */
create function t.run(who uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  perform set_config('role', case when who is null then 'anon' else 'authenticated' end, true);
  execute q into r;
  perform set_config('role', 'none', true);
  return coalesce(r, '');
exception when others then
  return 'ERR ' || sqlerrm;
end $$;

create function t.is(label text, got text, expected text) returns void language plpgsql as $$
begin
  if got is null or got not like expected then
    raise exception 'FAILED: % | expected: % | got: %', label, expected, coalesce(got, 'null');
  end if;
  raise notice 'ok: %', label;
end $$;

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'pessoa' || n || '@example.test' from generate_series(1, 9) n;

do $test$
declare
  admin uuid := '00000000-0000-4000-8000-000000000001';
  ana uuid := '00000000-0000-4000-8000-000000000002';
  bia uuid := '00000000-0000-4000-8000-000000000003';
  caio uuid := '00000000-0000-4000-8000-000000000004';
  outsider uuid := '00000000-0000-4000-8000-000000000005';
  mod uuid := '00000000-0000-4000-8000-000000000006';
  again uuid := '00000000-0000-4000-8000-000000000007';
  dora uuid := '00000000-0000-4000-8000-000000000008';
  edu uuid := '00000000-0000-4000-8000-000000000009';
  msg uuid := '00000000-0000-4000-9000-000000000001';
  msg2 uuid := '00000000-0000-4000-9000-000000000002';
  code text; other text; conn text; rep text; rep2 text; tab text;
  enter text := 'select public.redeem_invite(%L, %L, %L, ''explorer'', %L, 1)::text';
  write text := 'with x as (insert into public.messages (id, room_id, author_id, body) values (%L, %L, %L, %L) returning 1) select count(*) from x';
  denied text := 'ERR permission denied%';
  rls text := 'ERR new row violates row-level security%';
begin
  -- Structure: no public table without RLS, nothing at all for who is not logged in.
  perform t.is('every public table has RLS', (select count(*)::text from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity), '0');
  for tab in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    perform t.is('anon cannot read ' || tab, t.run(null, format('select count(*) from public.%I', tab)), denied);
    perform t.is('authenticated cannot truncate ' || tab, has_table_privilege('authenticated', 'public.' || tab, 'truncate')::text, 'false');
  end loop;
  perform t.is('anon calls no function', (select count(*)::text from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and has_function_privilege('anon', p.oid, 'execute')), '0');
  perform t.is('members do not call the trigger functions', (select count(*)::text from pg_proc p where p.pronamespace = 'private'::regnamespace and p.prorettype = 'trigger'::regtype and has_function_privilege('authenticated', p.oid, 'execute')), '0');
  perform t.is('no public function runs with extra rights', (select count(*)::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef), '0');
  perform t.is('every private function pins search_path', (select count(*)::text from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proconfig is null), '0');

  -- D-01: invite, adult, rules.
  code := private.new_invite('admin', 7, null);
  perform t.is('under 18 stays out', t.run(admin, format(enter, code, 'dona', 'Dona', false)), 'ERR OLIMPO_ADULTS_ONLY');
  perform t.is('rules are required', t.run(admin, format('select public.redeem_invite(%L, ''dona'', ''Dona'', ''explorer'', true, null)::text', code)), 'ERR OLIMPO_RULES_REQUIRED');
  perform t.is('wrong code stays out', t.run(admin, format(enter, 'AAAA-BBBB-CCCC-DDDD', 'dona', 'Dona', true)), 'ERR OLIMPO_INVALID_INVITE');
  perform t.is('first admin gets in', t.run(admin, format(enter, lower(code), 'dona', 'Dona', true)), '');
  perform t.is('a code works once', t.run(ana, format(enter, code, 'ana', 'Ana', true)), 'ERR OLIMPO_INVALID_INVITE');
  code := t.run(admin, 'select public.create_invite(7)');
  perform t.is('admin creates a code', code, '____-____-____-____');
  perform t.is('the code itself is not stored', (select count(*)::text from public.invite_codes i where i.code_hash = code), '0');
  perform t.is('nobody reads the hash', t.run(admin, 'select code_hash from public.invite_codes'), denied);
  perform t.is('ana gets in', t.run(ana, format(enter, code, 'Ana', 'Ana', true)), '');
  perform t.is('an invited person is a participant', (select role from public.memberships where user_id = ana), 'participant');
  other := t.run(admin, 'select public.create_invite(7)');
  perform t.is('ana does not enter twice', t.run(ana, format(enter, other, 'ana2', 'Ana', true)), 'ERR OLIMPO_ALREADY_MEMBER');
  perform t.is('same handle is refused', t.run(bia, format(enter, other, 'ANA', 'Bia', true)), 'ERR duplicate key%');
  perform t.is('and the code is still good', t.run(bia, format(enter, other, 'bia', 'Bia', true)), '');
  perform t.is('caio gets in', t.run(caio, format(enter, t.run(admin, 'select public.create_invite(1)'), 'caio', 'Caio', true)), '');
  perform t.is('mod gets in', t.run(mod, format(enter, t.run(admin, 'select public.create_invite(1)'), 'mod', 'Mod', true)), '');
  code := t.run(admin, 'select public.create_invite(1)');
  update public.invite_codes set expires_at = now() - interval '1 second' where used_at is null;
  perform t.is('expired code stays out', t.run(outsider, format(enter, code, 'fora', 'Fora', true)), 'ERR OLIMPO_INVALID_INVITE');
  perform t.is('participant creates no code', t.run(ana, 'select public.create_invite(7)'), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('app cannot reach new_invite', t.run(ana, 'select private.new_invite(''admin'', 7, null)'), denied);

  -- D-02: logged in without an invite sees nothing.
  perform t.is('member writes', t.run(ana, format(write, msg, 'athena', ana, 'Olá, praça')), '1');
  foreach tab in array array['rooms', 'profiles', 'memberships', 'messages', 'message_reactions', 'saved_messages', 'connections', 'blocks', 'report_evidence', 'moderation_log'] loop
    perform t.is('no invite, sees no ' || tab, t.run(outsider, format('select count(*) from public.%I', tab)), '0');
  end loop;
  perform t.is('no invite, sees no reports', t.run(outsider, 'select count(id) from public.reports'), '0');
  perform t.is('no invite, cannot write', t.run(outsider, format('insert into public.messages (room_id, author_id, body) values (''athena'', %L, ''oi'')', outsider)), 'ERR %');
  perform t.is('member sees rooms', t.run(bia, 'select count(*) from public.rooms'), '6');
  perform t.is('member sees profiles', t.run(bia, 'select count(*) from public.profiles'), '5');
  perform t.is('nobody reads e-mails', t.run(bia, 'select email from auth.users'), denied);
  perform t.is('bia sees only her own entry data', t.run(bia, 'select count(*) from public.memberships'), '1');
  perform t.is('bia sees no invite', t.run(bia, 'select count(id) from public.invite_codes'), '0');

  -- Profiles.
  perform t.is('own bio', t.run(ana, format('with x as (update public.profiles set bio = ''Oi'' where id = %L returning 1) select count(*) from x', ana)), '1');
  perform t.is('not somebody else''s bio', t.run(bia, format('with x as (update public.profiles set bio = ''x'' where id = %L returning 1) select count(*) from x', ana)), '0');
  perform t.is('cannot change the owner', t.run(ana, format('update public.profiles set id = %L where id = %L', outsider, ana)), denied);
  perform t.is('cannot promote herself', t.run(ana, 'update public.memberships set role = ''admin'''), denied);
  perform t.is('nor through the function', t.run(ana, format('select public.set_role(%L, ''admin'')', ana)), 'ERR OLIMPO_NOT_ALLOWED');

  -- Messages.
  perform t.is('bia reads it', t.run(bia, 'select body from public.messages'), 'Olá, praça');
  perform t.is('cannot write as somebody else', t.run(bia, format(write, msg2, 'athena', ana, 'falso')), rls);
  perform t.is('cannot choose the time', t.run(bia, format('insert into public.messages (room_id, author_id, body, created_at) values (''athena'', %L, ''x'', ''2020-01-01'')', bia)), denied);
  perform t.is('sending again does not duplicate', t.run(ana, format('with x as (insert into public.messages (id, room_id, author_id, body) values (%L, ''athena'', %L, ''Olá, praça'') on conflict (id) do nothing returning 1) select count(*) from x', msg, ana)), '0');
  perform t.is('empty is refused', t.run(ana, format('insert into public.messages (room_id, author_id, body) values (''athena'', %L, '''')', ana)), 'ERR %check constraint%');
  perform t.is('301 characters are refused', t.run(ana, format('insert into public.messages (room_id, author_id, body) values (''athena'', %L, %L)', ana, repeat('a', 301))), 'ERR %check constraint%');
  perform t.is('a reply stays in its room', t.run(bia, format('insert into public.messages (room_id, author_id, body, reply_to) values (''ares'', %L, ''oi'', %L)', bia, msg)), 'ERR %foreign key%');
  perform t.is('bia does not edit ana', t.run(bia, format('select public.edit_message(%L, ''x'')', msg)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('bia does not remove ana', t.run(bia, format('select public.remove_message(%L)', msg)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('no direct update', t.run(ana, 'update public.messages set body = ''x'''), denied);
  perform t.is('no direct delete', t.run(ana, 'delete from public.messages'), denied);
  perform t.is('ana edits', t.run(ana, format('select public.edit_message(%L, ''Editada'')::text', msg)), '');
  perform t.is('edited', (select body from public.messages where id = msg), 'Editada');
  perform t.is('an edit marks the message as changed', (select (updated_at > created_at)::text from public.messages where id = msg), 'true');
  other := (select updated_at::text from public.messages where id = msg);
  perform t.is('reacts', t.run(bia, format('with x as (insert into public.message_reactions values (%L, %L, ''👍'') returning 1) select count(*) from x', msg, bia)), '1');
  perform t.is('a reaction marks the message as changed', (select (updated_at > other::timestamptz)::text from public.messages where id = msg), 'true');
  perform t.is('does not react as ana', t.run(bia, format('insert into public.message_reactions values (%L, %L, ''👍'')', msg, ana)), rls);
  perform t.is('saves', t.run(bia, format('with x as (insert into public.saved_messages values (%L, %L) returning 1) select count(*) from x', bia, msg)), '1');
  perform t.is('ana does not see what bia saved', t.run(ana, 'select count(*) from public.saved_messages'), '0');

  -- Connections: only the two people.
  conn := t.run(ana, format('select public.request_connection(%L)', bia));
  perform t.is('ana invites bia', conn, '________-%');
  perform t.is('no second invite for the pair', t.run(bia, format('select public.request_connection(%L)', ana)), 'ERR duplicate key%');
  perform t.is('caio does not see it', t.run(caio, 'select count(*) from public.connections'), '0');
  perform t.is('not even the admin', t.run(admin, 'select count(*) from public.connections'), '0');
  perform t.is('ana cannot accept for bia', t.run(ana, format('select public.update_connection(%L, ''accepted'')', conn)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('caio cannot cancel it', t.run(caio, format('select public.update_connection(%L, ''cancelled'')', conn)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('bia accepts', t.run(bia, format('select public.update_connection(%L, ''accepted'')::text', conn)), '');
  perform t.is('bia blocks ana', t.run(bia, format('with x as (insert into public.blocks (blocker_id, blocked_id) values (%L, %L) returning 1) select count(*) from x', bia, ana)), '1');
  perform t.is('blocking ends the connection', (select status from public.connections where id = conn::uuid), 'cancelled');
  perform t.is('ana does not see the block', t.run(ana, 'select count(*) from public.blocks'), '0');
  perform t.is('ana cannot invite again', t.run(ana, format('select public.request_connection(%L)', bia)), 'ERR OLIMPO_CONNECTION_UNAVAILABLE');
  perform t.is('same answer for who does not exist', t.run(ana, format('select public.request_connection(%L)', outsider)), 'ERR OLIMPO_CONNECTION_UNAVAILABLE');

  -- Reports and staff.
  rep := t.run(bia, format('select public.submit_report(''message'', %L, ''spam'', ''nota'')', msg));
  perform t.is('bia reports', rep, '________-%');
  rep2 := t.run(caio, format('select public.submit_report(''profile'', %L, ''scam'')', ana));
  perform t.is('caio reports a profile', rep2, '________-%');
  perform t.is('who reported reads the report', t.run(bia, 'select reason from public.reports'), 'spam');
  perform t.is('but not the copy', t.run(bia, 'select count(*) from public.report_evidence'), '0');
  perform t.is('nor does the author', t.run(ana, 'select count(*) from public.report_evidence'), '0');
  perform t.is('nobody writes a copy', t.run(bia, format('insert into public.report_evidence values (%L, %L, ''x'')', rep, ana)), denied);
  perform t.is('nobody changes a copy', t.run(ana, 'update public.report_evidence set content = ''x'''), denied);
  perform t.is('nobody deletes a copy', t.run(ana, 'delete from public.report_evidence'), denied);
  perform t.is('ana edits after the report', t.run(ana, format('select public.edit_message(%L, ''Outra coisa'')::text', msg)), '');
  perform t.is('the copy survives the edit', t.run(admin, format('select content from public.report_evidence where report_id = %L', rep)), 'Editada');
  -- The author removes a reported message on their own: the log has nothing, the copy does.
  perform t.is('ana writes another', t.run(ana, format(write, msg2, 'athena', ana, 'Golpe')), '1');
  other := t.run(bia, format('select public.submit_report(''message'', %L, ''scam'')', msg2));
  perform t.is('ana removes it herself', t.run(ana, format('select public.remove_message(%L)::text', msg2)), '');
  perform t.is('the copy survives the removal', t.run(admin, format('select content || '' '' || author_id from public.report_evidence where report_id = %L', other)), 'Golpe ' || ana);
  perform t.is('ana changes her bio', t.run(ana, format('with x as (update public.profiles set bio = ''Nova'' where id = %L returning 1) select count(*) from x', ana)), '1');
  perform t.is('the profile copy survives', t.run(admin, format('select content from public.report_evidence where report_id = %L', rep2)), E'Ana\nOi');
  perform t.is('nobody reports themselves', t.run(ana, format('select public.submit_report(''message'', %L, ''spam'')', msg)), 'ERR OLIMPO_INVALID_REPORT');
  perform t.is('ana does not see the report', t.run(ana, 'select count(id) from public.reports'), '0');
  perform t.is('participant closes no report', t.run(ana, format('select public.close_report(%L, ''dismissed'')', rep)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('admin names a moderator', t.run(admin, format('select public.set_role(%L, ''moderator'')::text', mod)), '');
  perform t.is('naming again is not an error', t.run(admin, format('select public.set_role(%L, ''moderator'')::text', mod)), '');
  perform t.is('and leaves one line in the log', (select string_agg(actor_id || ' ' || detail, ',') from public.moderation_log where action = 'set_role' and target_id = mod), admin || ' moderator');
  perform t.is('repeating does not skip the rules for a role', t.run(mod, format('select public.set_role(%L, ''admin'')', admin)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('nobody confirms their own role', t.run(admin, format('select public.set_role(%L, ''admin'')', admin)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('nor the role of who is not a member', t.run(admin, format('select public.set_role(%L, ''participant'')', outsider)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('a role that does not exist is refused', t.run(admin, format('select public.set_role(%L, ''king'')', mod)), 'ERR %memberships_role_check%');
  perform t.is('no role is refused', t.run(admin, format('select public.set_role(%L, null)', mod)), 'ERR %');
  perform t.is('he is still a moderator', (select role from public.memberships where user_id = mod), 'moderator');
  perform t.is('moderator sees the report', t.run(mod, 'select count(id) from public.reports'), '3');
  perform t.is('and what was reported', t.run(mod, 'select count(*) from public.report_evidence'), '3');
  -- What the staff screen reads (src/services/supabase-staff.ts): the links it names, and every column.
  perform t.is('the links the staff screen follows exist', (select count(*)::text from pg_constraint c where c.contype = 'f' and c.conname in ('reports_reporter_id_fkey', 'report_evidence_report_id_fkey', 'report_evidence_author_id_fkey', 'memberships_user_id_fkey', 'moderation_log_actor_id_fkey')), '5');
  perform t.is('moderator reads the report with its people', t.run(mod, format('select concat_ws('' '', r.target_type, r.reason, r.note, r.status, w.handle, e.content, a.handle, m.role, m.status, x.room_id, x.deleted_at is null) from public.reports r join public.profiles w on w.id = r.reporter_id join public.report_evidence e on e.report_id = r.id join public.profiles a on a.id = e.author_id join public.memberships m on m.user_id = a.id join public.messages x on x.id = r.target_id where r.id = %L', rep)), 'message spam nota open bia Editada ana participant active athena t');
  perform t.is('moderator reads every membership', t.run(mod, 'select (count(*) > 4)::text from public.memberships'), 'true');
  perform t.is('a participant reads only their own', t.run(caio, 'select count(*) from public.memberships'), '1');
  perform t.is('moderator removes the message', t.run(mod, format('select public.remove_message(%L)::text', msg)), '');
  perform t.is('its text is gone for members', t.run(caio, format('select body from public.messages where id = %L', msg)), '');
  perform t.is('and kept for the staff', t.run(mod, 'select detail from public.moderation_log where action = ''remove_message'''), 'Outra coisa');
  perform t.is('participants do not read the log', t.run(caio, 'select count(*) from public.moderation_log'), '0');
  perform t.is('no reaction on a removed message', t.run(caio, format('insert into public.message_reactions values (%L, %L, ''👍'')', msg, caio)), rls);
  perform t.is('moderator closes the report', t.run(mod, format('select public.close_report(%L, ''resolved'')::text', rep)), '');
  perform t.is('and not twice', t.run(mod, format('select public.close_report(%L, ''dismissed'')', rep)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('the log says who did it', t.run(mod, 'select p.id || '' '' || l.detail from public.moderation_log l join public.profiles p on p.id = l.actor_id where l.action = ''close_report'''), mod || ' resolved');
  perform t.is('moderator creates no code', t.run(mod, 'select public.create_invite(7)'), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('moderator names nobody', t.run(mod, format('select public.set_role(%L, ''admin'')', mod)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('moderator does not suspend the admin', t.run(mod, format('select public.set_suspended(%L, true)', admin)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('moderator suspends ana', t.run(mod, format('select public.set_suspended(%L, true)::text', ana)), '');
  -- The answer of the first try can be lost, or two people on the staff can act at once.
  perform t.is('suspending again is not an error', t.run(mod, format('select public.set_suspended(%L, true)::text', ana)), '');
  perform t.is('nor by somebody else', t.run(admin, format('select public.set_suspended(%L, true)::text', ana)), '');
  perform t.is('and leaves one line in the log, of who did it', (select string_agg(actor_id || ' ' || action, ',') from public.moderation_log where target_id = ana), mod || ' suspend');
  perform t.is('she is still suspended', (select status from public.memberships where user_id = ana), 'suspended');
  perform t.is('repeating does not skip the rules', t.run(mod, format('select public.set_suspended(%L, false)', admin)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('nor for who is not a member', t.run(mod, format('select public.set_suspended(%L, false)', outsider)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('suspended reads no message', t.run(ana, 'select count(*) from public.messages'), '0');
  perform t.is('suspended writes no message', t.run(ana, format('insert into public.messages (room_id, author_id, body) values (''athena'', %L, ''x'')', ana)), rls);
  perform t.is('suspended reads why', t.run(ana, 'select status from public.memberships'), 'suspended');
  perform t.is('suspended does not come back alone', t.run(ana, format('select public.set_suspended(%L, false)', ana)), 'ERR OLIMPO_NOT_ALLOWED');

  -- Limits.
  for n in 1..20 loop
    perform t.is('message ' || n || ' of 20', t.run(caio, format('with x as (insert into public.messages (room_id, author_id, body) values (''hermes'', %L, ''m'') returning 1) select count(*) from x', caio)), '1');
  end loop;
  perform t.is('the 21st in a minute waits', t.run(caio, format('insert into public.messages (room_id, author_id, body) values (''hermes'', %L, ''m'')', caio)), 'ERR OLIMPO_TOO_FAST');

  -- Leaving.
  perform t.is('the only admin cannot leave', t.run(admin, 'select public.delete_account()'), 'ERR OLIMPO_LAST_ADMIN');
  perform t.is('caio leaves', t.run(caio, 'select public.delete_account()::text'), '');
  perform t.is('nothing of caio is left', (select (select count(*) from auth.users where id = caio) + (select count(*) from public.profiles where id = caio) + (select count(*) from public.messages where author_id = caio)
    + (select count(*) from public.memberships where user_id = caio) + (select count(*) from public.connections where caio in (from_profile_id, to_profile_id)))::text, '0');
  perform t.is('no code: caio was not suspended', (select count(*)::text from private.suspended_emails), '0');

  -- D-03: what stays for 90 days after an account is deleted, and only that.
  perform t.is('the report caio made stays, without him', (select coalesce(reporter_id::text, 'nobody') || ' ' || (account_deleted_at is not null) from public.reports where id = rep2::uuid), 'nobody true');
  perform t.is('staff still reads its copy', t.run(mod, format('select content from public.report_evidence where report_id = %L', rep2)), E'Ana\nOi');
  perform t.is('active accounts: nothing starts', (select count(*)::text from public.reports where account_deleted_at is not null), '1');
  update auth.users set email = '  Pessoa2@Example.TEST ' where id = ana;
  perform t.is('a suspended person can leave too', t.run(ana, 'select public.delete_account()::text'), '');
  perform t.is('her profile, messages and membership are gone', (select (select count(*) from public.profiles where id = ana) + (select count(*) from public.messages where author_id = ana) + (select count(*) from public.memberships where user_id = ana))::text, '0');
  perform t.is('the staff log forgets her', (select count(*)::text from public.moderation_log where target_id in (ana, msg, msg2)), '0');
  perform t.is('all three copies stay, without her id', (select count(*) || ' ' || count(author_id) from public.report_evidence), '3 0');
  perform t.is('all three reports started the 90 days', (select count(*)::text from public.reports where account_deleted_at is not null), '3');
  perform t.is('one code, and it is not the e-mail', (select count(*) || ' ' || bool_or(email_code ilike '%pessoa%') || ' ' || min(length(email_code)) from private.suspended_emails), '1 false 64');
  perform t.is('nor a hash anybody can work out', (select count(*)::text from private.suspended_emails where email_code = encode(sha256('pessoa2@example.test'), 'hex')), '0');
  perform t.is('bia still reads her reports', t.run(bia, 'select count(id) from public.reports'), '2');
  perform t.is('but not that the other person left', t.run(bia, 'select account_deleted_at from public.reports'), denied);
  foreach other in array array[bia, mod, admin]::text[] loop
    perform t.is('no role reads the codes', t.run(other::uuid, 'select count(*) from private.suspended_emails'), denied);
    perform t.is('no role reads the secret', t.run(other::uuid, 'select count(*) from private.secrets'), denied);
    perform t.is('no role asks about an e-mail', t.run(other::uuid, 'select private.is_suspended_email(''pessoa2@example.test'')'), denied);
    perform t.is('no role works out a code', t.run(other::uuid, 'select private.email_code(''pessoa2@example.test'')'), denied);
    perform t.is('no role runs the cleaning', t.run(other::uuid, 'select private.purge_expired()'), denied);
  end loop;

  -- Coming back with another account and the same e-mail, written another way.
  update auth.users set email = 'PESSOA2@example.test  ' where id = again;
  code := t.run(admin, 'select public.create_invite(7)');
  perform t.is('suspended e-mail is refused like a wrong code', t.run(again, format(enter, code, 'nova', 'Nova', true)), 'ERR OLIMPO_INVALID_INVITE');
  perform t.is('and the invite is not spent', t.run(dora, format(enter, code, 'dora', 'Dora', true)), '');

  -- Deleting in the dashboard does the same as delete_account.
  perform t.is('bringing back who was never suspended writes nothing', t.run(mod, format('select public.set_suspended(%L, false)::text', dora)) || (select count(*) from public.moderation_log where target_id = dora), '0');
  perform t.is('dora is suspended', t.run(mod, format('select public.set_suspended(%L, true)::text', dora)), '');
  delete from auth.users where id = dora;
  perform t.is('her code is kept too', (select private.is_suspended_email('pessoa8@example.test')::text), 'true');

  -- Day 89, then day 90.
  update public.reports set account_deleted_at = now() - interval '89 days';
  update private.suspended_emails set deleted_at = now() - interval '89 days';
  perform private.purge_expired();
  perform t.is('day 89: everything is there', (select (select count(*) from public.report_evidence) || ' ' || (select count(*) from private.suspended_emails)), '3 2');
  perform t.is('day 89: still refused', t.run(again, format(enter, t.run(admin, 'select public.create_invite(7)'), 'nova', 'Nova', true)), 'ERR OLIMPO_INVALID_INVITE');
  update public.reports set account_deleted_at = now() - interval '90 days';
  update private.suspended_emails set deleted_at = now() - interval '90 days';
  perform t.is('day 90, before cleaning: staff sees no report', t.run(mod, 'select count(id) from public.reports'), '0');
  perform t.is('day 90, before cleaning: nor copy', t.run(mod, 'select count(*) from public.report_evidence'), '0');
  perform t.is('day 90, before cleaning: may come in again', t.run(again, format(enter, t.run(admin, 'select public.create_invite(7)'), 'nova', 'Nova', true)), '');
  rep := t.run(again, format('select public.submit_report(''profile'', %L, ''other'')', bia));
  perform t.is('the cleaning is scheduled every hour', (select schedule from cron.job where jobname = 'olimpo-purge-expired'), '17 * * * *');
  execute (select command from cron.job where jobname = 'olimpo-purge-expired');
  perform t.is('day 90, after: only the report between active accounts', (select string_agg(id::text, ',') from public.reports), rep);
  perform t.is('with its copy', (select count(*)::text from public.report_evidence), '1');
  perform t.is('and no code', (select count(*)::text from private.suspended_emails), '0');

  -- Two exits: the first one counts.
  perform t.is('edu gets in', t.run(edu, format(enter, t.run(admin, 'select public.create_invite(7)'), 'edu', 'Edu', true)), '');
  rep2 := t.run(edu, format('select public.submit_report(''profile'', %L, ''other'')', again));
  perform t.is('edu leaves', t.run(edu, 'select public.delete_account()::text'), '');
  update public.reports set account_deleted_at = now() - interval '30 days' where id = rep2::uuid;
  perform t.is('the author leaves later', t.run(again, 'select public.delete_account()::text'), '');
  perform t.is('the date of the first exit stays', (select (account_deleted_at < now() - interval '29 days')::text from public.reports where id = rep2::uuid), 'true');
  perform t.is('used codes stay used', (select count(*)::text from public.invite_codes where used_by is null and used_at is not null), '5');
  raise notice 'ALL RULES HOLD';
end $test$;

-- OLIMPO-114: a report about somebody of the staff, and cancelling invites. Other people, same rules.
insert into auth.users (id, email)
select ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'pessoa' || n || '@example.test' from generate_series(11, 15) n;
insert into public.profiles (id, handle, display_name)
select ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'equipe' || n, 'Equipe ' || n from generate_series(11, 14) n;
insert into public.memberships (user_id, role, rules_version)
select ('00000000-0000-4000-8000-0000000000' || n)::uuid, case n when 11 then 'admin' when 14 then 'participant' else 'moderator' end, 1 from generate_series(11, 14) n;

do $test$
declare
  boss uuid := '00000000-0000-4000-8000-000000000011';
  max uuid := '00000000-0000-4000-8000-000000000012';
  nina uuid := '00000000-0000-4000-8000-000000000013';
  pat uuid := '00000000-0000-4000-8000-000000000014';
  newcomer uuid := '00000000-0000-4000-8000-000000000015';
  msg uuid := '00000000-0000-4000-9000-000000000011';
  about_msg text; about_profile text; about_boss text; own text; code text; invite text;
  find text := 'select count(id) from public.reports where id = %L';
  copy text := 'select count(*) from public.report_evidence where report_id = %L';
  finish text := 'select public.close_report(%L, ''dismissed'')::text';
begin
  -- Only these are staff here, so "nobody else could do it" is under control.
  update public.memberships set role = 'participant' where user_id not in (boss, max, nina, pat);
  perform t.is('max writes', t.run(max, format('with x as (insert into public.messages (id, room_id, author_id, body) values (%L, ''ares'', %L, ''Ofensa'') returning 1) select count(*) from x', msg, max)), '1');
  about_msg := t.run(pat, format('select public.submit_report(''message'', %L, ''harassment'')', msg));
  about_profile := t.run(pat, format('select public.submit_report(''profile'', %L, ''other'')', max));
  about_boss := t.run(pat, format('select public.submit_report(''profile'', %L, ''other'')', boss));

  foreach own in array array[about_msg, about_profile] loop
    perform t.is('who is reported does not find the report', t.run(max, format(find, own)), '0');
    perform t.is('nor the copy', t.run(max, format(copy, own)), '0');
    perform t.is('nor closes it', t.run(max, format(finish, own)), 'ERR OLIMPO_NOT_ALLOWED');
    perform t.is('another moderator finds it', t.run(nina, format(find, own)), '1');
    perform t.is('with the copy', t.run(nina, format(copy, own)), '1');
    perform t.is('who reported still finds theirs', t.run(pat, format(find, own)), '1');
  end loop;
  perform t.is('same answer as for a report that does not exist', t.run(max, format(finish, gen_random_uuid())), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('max still sees the one about somebody else', t.run(max, format(find, about_boss)), '1');
  perform t.is('an administrator is no exception', t.run(boss, format(find, about_boss)), '0');
  perform t.is('nor when closing', t.run(boss, format(finish, about_boss)), 'ERR OLIMPO_NOT_ALLOWED');

  -- Hiding the proof does not work.
  perform t.is('max edits the message', t.run(max, format('select public.edit_message(%L, ''Bom dia'')::text', msg)), '');
  perform t.is('and removes it', t.run(max, format('select public.remove_message(%L)::text', msg)), '');
  perform t.is('the copy is the original', t.run(nina, format('select content from public.report_evidence where report_id = %L', about_msg)), 'Ofensa');

  -- The log.
  perform t.is('nina closes it', t.run(nina, format(finish, about_msg)), '');
  perform t.is('max does not see that in the log', t.run(max, format('select count(*) from public.moderation_log where target_id = %L', about_msg)), '0');
  perform t.is('the others do', t.run(boss, format('select count(*) from public.moderation_log where target_id = %L', about_msg)), '1');
  perform t.is('max closes the one about the boss', t.run(max, format(finish, about_boss)), '');
  perform t.is('the boss does not see that either', t.run(boss, format('select count(*) from public.moderation_log where target_id = %L', about_boss)), '0');
  perform t.is('nor the closed report', t.run(boss, format(find, about_boss)), '0');

  -- Who reported.
  own := t.run(nina, format('select public.submit_report(''profile'', %L, ''spam'')', pat));
  perform t.is('nina leaves her report to somebody else', t.run(nina, format(finish, own)), 'ERR OLIMPO_OWN_REPORT');
  perform t.is('nobody else is left', t.run(boss, format('select public.set_suspended(%L, true)::text', max)), '');
  update public.memberships set status = 'suspended' where user_id = boss;
  perform t.is('then nina closes her own', t.run(nina, format(finish, own)), '');
  own := t.run(nina, format('select public.submit_report(''profile'', %L, ''spam'')', boss));
  update public.memberships set status = 'active' where user_id = boss;
  perform t.is('the reported one does not count as somebody else', t.run(nina, format(finish, own)), '');

  -- Cancelling an invite.
  code := t.run(boss, 'select public.create_invite(7)');
  select id::text into invite from public.invite_codes where created_by = boss;
  perform t.is('moderator reads no invite', t.run(nina, 'select count(id) from public.invite_codes'), '0');
  perform t.is('moderator cancels nothing', t.run(nina, format('select public.cancel_invite(%L)', invite)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('participant cancels nothing', t.run(pat, format('select public.cancel_invite(%L)', invite)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('nobody deletes directly', t.run(boss, 'delete from public.invite_codes'), 'ERR permission denied%');
  perform t.is('administrator cancels', t.run(boss, format('select public.cancel_invite(%L)::text', invite)), '');
  perform t.is('the code stops working', t.run(newcomer, format('select public.redeem_invite(%L, ''novo'', ''Novo'', ''explorer'', true, 1)', code)), 'ERR OLIMPO_INVALID_INVITE');
  perform t.is('not twice', t.run(boss, format('select public.cancel_invite(%L)', invite)), 'ERR OLIMPO_NOT_ALLOWED');
  code := private.new_invite('participant', 7, null);
  select id::text into invite from public.invite_codes where code_hash = private.hash_code(code);
  perform t.is('an invite of nobody is seen too', t.run(boss, format('select count(id) from public.invite_codes where id = %L', invite)), '1');
  perform t.is('somebody uses it', t.run(newcomer, format('select public.redeem_invite(%L, ''novo'', ''Novo'', ''explorer'', true, 1)::text', code)), '');
  perform t.is('a used one stays', t.run(boss, format('select public.cancel_invite(%L)', invite)), 'ERR OLIMPO_NOT_ALLOWED');
  raise notice 'ALL REPORT RULES HOLD';
end $test$;
