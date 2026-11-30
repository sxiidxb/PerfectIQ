-- Pair each device with its own pairing code.
--
-- The first migration allowed one active code per account and consumed it when
-- the next one was created, so pairing a second browser silently broke the code
-- already generated for the first. Codes are now independent: each create adds a
-- code that pairs exactly one device, and other codes keep working until they
-- expire or are used. An account holds at most 5 active codes and 20 devices.

alter table public.perfectiq_pairing_codes add column if not exists device_label text;
alter table public.perfectiq_devices add column if not exists device_label text;

do $migration$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'perfectiq_pairing_codes_device_label_check'
  ) then
    alter table public.perfectiq_pairing_codes
      add constraint perfectiq_pairing_codes_device_label_check
      check (device_label is null or char_length(device_label) between 1 and 48);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'perfectiq_devices_device_label_check'
  ) then
    alter table public.perfectiq_devices
      add constraint perfectiq_devices_device_label_check
      check (device_label is null or char_length(device_label) between 1 and 48);
  end if;
end
$migration$;

-- Several codes may be active at once, one per device.
drop index if exists public.perfectiq_pairing_codes_one_active_idx;

create index if not exists perfectiq_pairing_codes_active_idx
  on public.perfectiq_pairing_codes (user_id, expires_at)
  where consumed_at is null;

drop function if exists public.perfectiq_create_pairing(uuid, text, timestamptz);

create or replace function public.perfectiq_create_pairing(
  p_user_id uuid,
  p_code_hash text,
  p_expires_at timestamptz,
  p_device_label text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_recent integer;
  v_active integer;
  v_label text := nullif(btrim(p_device_label), '');
begin
  if p_code_hash !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_CODE_HASH';
  end if;
  if p_expires_at <= now() or p_expires_at > now() + interval '15 minutes' then
    raise exception using errcode = '22023', message = 'INVALID_CODE_EXPIRY';
  end if;
  if v_label is not null and char_length(v_label) > 48 then
    raise exception using errcode = '22023', message = 'INVALID_DEVICE_LABEL';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception using errcode = 'P0001', message = 'PAIRING_USER_INVALID';
  end if;

  -- Serialize code creation for one account so the limits stay exact.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  -- Expired codes stop holding a slot but are kept for the audit trail.
  update public.perfectiq_pairing_codes
  set consumed_at = now()
  where user_id = p_user_id and consumed_at is null and expires_at <= now();

  select count(*) into v_recent
  from public.perfectiq_pairing_codes
  where user_id = p_user_id and created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    raise exception using errcode = 'P0001', message = 'PAIRING_RATE_LIMITED';
  end if;

  select count(*) into v_active
  from public.perfectiq_pairing_codes
  where user_id = p_user_id and consumed_at is null;
  if v_active >= 5 then
    raise exception using errcode = 'P0001', message = 'PAIRING_CODE_LIMIT';
  end if;

  -- A new code never invalidates an existing one: each belongs to one device.
  insert into public.perfectiq_pairing_codes (user_id, code_hash, expires_at, device_label)
  values (p_user_id, p_code_hash, p_expires_at, v_label)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'device_label', v_label);
end;
$$;

create or replace function public.perfectiq_exchange_pairing(
  p_code_hash text,
  p_device_id text,
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code public.perfectiq_pairing_codes%rowtype;
  v_email text;
  v_display_name text;
  v_devices integer;
begin
  if p_code_hash !~ '^[a-f0-9]{64}$' or p_token_hash !~ '^[a-f0-9]{64}$'
    or p_device_id !~ '^[A-Za-z0-9._:-]{8,128}$' then
    raise exception using errcode = '22023', message = 'INVALID_PAIRING_INPUT';
  end if;

  -- The row lock makes consume-and-pair atomic across concurrent exchanges.
  select * into v_code
  from public.perfectiq_pairing_codes
  where code_hash = p_code_hash
  for update;

  if not found or v_code.consumed_at is not null or v_code.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'PAIRING_CODE_INVALID';
  end if;

  if not exists (
    select 1 from public.perfectiq_devices
    where user_id = v_code.user_id and device_id = p_device_id
  ) then
    select count(*) into v_devices
    from public.perfectiq_devices
    where user_id = v_code.user_id;
    if v_devices >= 20 then
      raise exception using errcode = 'P0001', message = 'PAIRING_DEVICE_LIMIT';
    end if;
  end if;

  update public.perfectiq_pairing_codes
  set consumed_at = now()
  where id = v_code.id;

  select u.email,
    coalesce(
      nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
      split_part(u.email, '@', 1)
    )
  into v_email, v_display_name
  from auth.users u
  where u.id = v_code.user_id;

  if v_email is null then
    raise exception using errcode = 'P0001', message = 'PAIRING_USER_INVALID';
  end if;

  insert into public.perfectiq_devices (user_id, device_id, token_hash, device_label, paired_at)
  values (v_code.user_id, p_device_id, p_token_hash, v_code.device_label, now())
  on conflict (user_id, device_id) do update
    set token_hash = excluded.token_hash,
        device_label = coalesce(excluded.device_label, public.perfectiq_devices.device_label),
        paired_at = now();

  return jsonb_build_object(
    'email', v_email,
    'display_name', v_display_name,
    'paired_at', now(),
    'device_label', v_code.device_label
  );
end;
$$;

revoke all on function public.perfectiq_create_pairing(uuid, text, timestamptz, text)
  from public, anon, authenticated;
revoke all on function public.perfectiq_exchange_pairing(text, text, text)
  from public, anon, authenticated;
grant execute on function public.perfectiq_create_pairing(uuid, text, timestamptz, text) to service_role;
grant execute on function public.perfectiq_exchange_pairing(text, text, text) to service_role;
