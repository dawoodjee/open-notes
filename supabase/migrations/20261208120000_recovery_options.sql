-- Recovery options: link a device, replace the recovery code, start over.
--
-- Why these exist: the account's data key reaches a second device only through
-- the recovery code (user_keys.recovery_wrapped_key). Lose the code and a new
-- device can never read the account, even while another device still holds the
-- key. These three paths close that gap without ever putting a usable key on
-- the server. Decisions Log, iteration 3, 2026-12-08.

-- ---------------------------------------------------------------------------
-- device_links: the mailbox for handing the key from a signed-in device to a
-- new one.
--
-- The new device makes a one-time X25519 key pair, writes only the PUBLIC half
-- here, and shows it as a QR code. The signed-in device scans that code,
-- encrypts the data key to the public key it saw with its own eyes, and writes
-- the sealed result back. Nothing in this table can open the key: opening
-- needs the new device's private half, which never leaves its memory. And the
-- sender encrypts to the key from the QR code, not to request_public_key, so a
-- swapped row here cannot redirect the key either. See lib/crypto/deviceLink.ts.
-- ---------------------------------------------------------------------------
create table public.device_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  request_public_key text not null,
  sender_public_key text,
  sealed_key text,
  created_at timestamptz not null default now(),
  -- Short on purpose: a request is shown, scanned and finished in under a
  -- minute. The client refuses expired rows; nothing depends on them existing.
  expires_at timestamptz not null default now() + interval '10 minutes'
);

alter table public.device_links enable row level security;

create policy "owners read their device links"
  on public.device_links for select to authenticated
  using (auth.uid() = user_id);

create policy "owners create their device links"
  on public.device_links for insert to authenticated
  with check (auth.uid() = user_id);

create policy "owners answer their device links"
  on public.device_links for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "owners remove their device links"
  on public.device_links for delete to authenticated
  using (auth.uid() = user_id);

-- authenticated only, never anon -- the same rule as every other table here.
grant select, insert, update, delete on public.device_links to authenticated;
grant select, insert, update, delete on public.device_links to service_role;

-- ---------------------------------------------------------------------------
-- replace_recovery_wrap: a new recovery code for the SAME key.
--
-- user_keys has no UPDATE policy, deliberately: overwriting the row with a
-- different key would orphan every note encrypted under the old one. A new
-- recovery code is a different WRAPPING of the same key, so this allows exactly
-- that and nothing else: the fingerprint must match the one already stored,
-- or nothing is written. The fingerprint is not secret, so this is a guard
-- against mistakes, not against the owner -- who can already do worse to their
-- own row by starting over.
-- ---------------------------------------------------------------------------
create or replace function public.replace_recovery_wrap(
  wrapped text,
  salt text,
  kdf jsonb,
  fingerprint text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  update public.user_keys
     set recovery_wrapped_key = wrapped,
         recovery_salt = salt,
         kdf_params = kdf,
         updated_at = now()
   where user_id = auth.uid()
     and key_fingerprint = fingerprint;

  get diagnostics updated = row_count;
  if updated = 0 then
    raise exception 'key fingerprint does not match this account' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.replace_recovery_wrap(text, text, jsonb, text) from public, anon;
grant execute on function public.replace_recovery_wrap(text, text, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- reset_account_encryption: start over without the code.
--
-- For when nothing can read the account any more: no recovery code, and no
-- device still holding the key. Deletes the caller's notes, folders, key and
-- pending links; keeps the account, profile and settings. Every device still
-- signed in loses its local copies at the next sync, because sync mirrors the
-- server -- that is the accepted behaviour (Adam, 2026-12-08), and the screen
-- that calls this says so before asking for ERASE.
-- ---------------------------------------------------------------------------
create or replace function public.reset_account_encryption()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  delete from public.notes where user_id = auth.uid();
  delete from public.folders where user_id = auth.uid();
  delete from public.device_links where user_id = auth.uid();
  delete from public.user_keys where user_id = auth.uid();
end;
$$;

revoke all on function public.reset_account_encryption() from public, anon;
grant execute on function public.reset_account_encryption() to authenticated;
