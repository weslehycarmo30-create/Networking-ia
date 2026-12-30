-- OLIMPO-113: lets a room ask only for the messages that changed since it last looked.
-- Separate from the first migration because that one is already applied in the pilot project.
-- The app's rooms need this one: without updated_at they cannot be read.

-- Last change of any kind, reactions included.
alter table public.messages add column updated_at timestamptz not null default now();
create index messages_room_updated_idx on public.messages (room_id, updated_at);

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

-- New functions start open to everybody; these are only for the triggers.
revoke execute on function private.message_changed(), private.reaction_changed() from public, anon, authenticated;
