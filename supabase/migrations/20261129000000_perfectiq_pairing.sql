-- PerfectIQ passwordless account pairing.
-- Pairing codes and device tokens are stored only as SHA-256 hex digests.
-- RLS is enabled with no browser policies: only the service-role Edge Function
-- can call the guarded RPCs. Never expose these tables through public policies.

create table if not exists public.perfectiq_pairing_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique check (code_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);

create table if not exists public.perfectiq_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null check (device_id ~ '^[A-Za-z0-9._:-]{8,128}$'),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  paired_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, device_id)
);

create index if not exists perfectiq_pairing_codes_user_created_idx
  on public.perfectiq_pairing_codes (user_id, created_at desc);
create index if not exists perfectiq_pairing_codes_expiry_idx
  on public.perfectiq_pairing_codes (expires_at);
create unique index if not exists perfectiq_pairing_codes_one_active_idx
  on public.perfectiq_pairing_codes (user_id) where consumed_at is null;
create index if not exists perfectiq_devices_user_idx
  on public.perfectiq_devices (user_id, paired_at desc);

alter table public.perfectiq_pairing_codes enable row level security;
alter table public.perfectiq_devices enable row level security;
revoke all on public.perfectiq_pairing_codes from anon, authenticated;
revoke all on public.perfectiq_devices from anon, authenticated;
grant select, insert, update, delete on public.perfectiq_pairing_codes to service_role;
grant select, insert, update, delete on public.perfectiq_devices to service_role;

create or replace function public.perfectiq_create_pairing(
  p_user_id uuid,
  p_code_hash text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_recent integer;
begin
  if p_code_hash !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_CODE_HASH';
  end if;
  if p_expires_at <= now() or p_expires_at > now() + interval '15 minutes' then
    raise exception using errcode = '22023', message = 'INVALID_CODE_EXPIRY';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception using errcode = 'P0001', message = 'PAIRING_USER_INVALID';
  end if;

  -- Serialize refreshes for one account so two requests cannot create two active codes.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select count(*) into v_recent
  from public.perfectiq_pairing_codes
  where user_id = p_user_id and created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    raise exception using errcode = 'P0001', message = 'PAIRING_RATE_LIMITED';
  end if;

  -- Generating a new code immediately invalidates the previous one.
  update public.perfectiq_pairing_codes
  set consumed_at = now()
  where user_id = p_user_id and consumed_at is null;

  insert into public.perfectiq_pairing_codes (user_id, code_hash, expires_at)
  values (p_user_id, p_code_hash, p_expires_at)
  returning id into v_id;

  return jsonb_build_object('id', v_id);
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

  insert into public.perfectiq_devices (user_id, device_id, token_hash, paired_at)
  values (v_code.user_id, p_device_id, p_token_hash, now())
  on conflict (user_id, device_id) do update
    set token_hash = excluded.token_hash, paired_at = now();

  return jsonb_build_object(
    'email', v_email,
    'display_name', v_display_name,
    'paired_at', now()
  );
end;
$$;

revoke all on function public.perfectiq_create_pairing(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.perfectiq_exchange_pairing(text, text, text) from public, anon, authenticated;
grant execute on function public.perfectiq_create_pairing(uuid, text, timestamptz) to service_role;
grant execute on function public.perfectiq_exchange_pairing(text, text, text) to service_role;
