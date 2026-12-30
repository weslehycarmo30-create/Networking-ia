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
select ('00000000-0000-4000-8000-00000000000' || n)::uuid, 'pessoa' || n || '@example.test' from generate_series(1, 6) n;

do $test$
declare
  admin uuid := '00000000-0000-4000-8000-000000000001';
  ana uuid := '00000000-0000-4000-8000-000000000002';
  bia uuid := '00000000-0000-4000-8000-000000000003';
  caio uuid := '00000000-0000-4000-8000-000000000004';
  outsider uuid := '00000000-0000-4000-8000-000000000005';
  mod uuid := '00000000-0000-4000-8000-000000000006';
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
  foreach tab in array array['rooms', 'profiles', 'memberships', 'messages', 'message_reactions', 'saved_messages', 'connections', 'blocks', 'reports', 'report_evidence', 'moderation_log'] loop
    perform t.is('no invite, sees no ' || tab, t.run(outsider, format('select count(*) from public.%I', tab)), '0');
  end loop;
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
  perform t.is('reacts', t.run(bia, format('with x as (insert into public.message_reactions values (%L, %L, ''👍'') returning 1) select count(*) from x', msg, bia)), '1');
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
  perform t.is('ana does not see the report', t.run(ana, 'select count(*) from public.reports'), '0');
  perform t.is('participant closes no report', t.run(ana, format('select public.close_report(%L, ''dismissed'')', rep)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('admin names a moderator', t.run(admin, format('select public.set_role(%L, ''moderator'')::text', mod)), '');
  perform t.is('moderator sees the report', t.run(mod, 'select count(*) from public.reports'), '3');
  perform t.is('and what was reported', t.run(mod, 'select count(*) from public.report_evidence'), '3');
  perform t.is('moderator removes the message', t.run(mod, format('select public.remove_message(%L)::text', msg)), '');
  perform t.is('its text is gone for members', t.run(caio, format('select body from public.messages where id = %L', msg)), '');
  perform t.is('and kept for the staff', t.run(mod, 'select detail from public.moderation_log where action = ''remove_message'''), 'Outra coisa');
  perform t.is('participants do not read the log', t.run(caio, 'select count(*) from public.moderation_log'), '0');
  perform t.is('no reaction on a removed message', t.run(caio, format('insert into public.message_reactions values (%L, %L, ''👍'')', msg, caio)), rls);
  perform t.is('moderator closes the report', t.run(mod, format('select public.close_report(%L, ''resolved'')::text', rep)), '');
  perform t.is('moderator creates no code', t.run(mod, 'select public.create_invite(7)'), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('moderator names nobody', t.run(mod, format('select public.set_role(%L, ''admin'')', mod)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('moderator does not suspend the admin', t.run(mod, format('select public.set_suspended(%L, true)', admin)), 'ERR OLIMPO_NOT_ALLOWED');
  perform t.is('moderator suspends ana', t.run(mod, format('select public.set_suspended(%L, true)::text', ana)), '');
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
  perform t.is('nothing of caio is left', (select (select count(*) from auth.users where id = caio) + (select count(*) from public.profiles where id = caio) + (select count(*) from public.messages where author_id = caio))::text, '0');
  perform t.is('a suspended person can leave too', t.run(ana, 'select public.delete_account()::text'), '');
  perform t.is('her copies go with her account', (select count(*)::text from public.report_evidence), '0');
  perform t.is('and a used code stays used', (select count(*)::text from public.invite_codes where used_by is null and used_at is not null), '2');
  raise notice 'ALL RULES HOLD';
end $test$;
