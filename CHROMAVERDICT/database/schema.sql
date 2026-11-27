-- ============================================================================
--  CHROMAVERDICT - Supabase database schema
--  Run ONCE in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run
--  Safe to re-run (idempotent).
--
--  Security model
--   * The website and the bridge only use the PUBLISHABLE key.
--   * Anyone can READ readings (public dashboard).
--   * Nobody can INSERT directly. New readings go through ingest_reading(),
--     which checks a per-device token (only its SHA-256 hash is stored here).
--   * The secret/service key is not needed by any part of the system.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.devices (
  device_id   text primary key,
  name        text        not null,
  token_hash  text        not null,                 -- sha256(device token), hex
  limits      jsonb       not null default '{}'::jsonb,
  firmware    text,
  last_seen   timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.readings (
  id           bigint generated always as identity primary key,
  device_id    text        not null references public.devices(device_id) on delete cascade,
  created_at   timestamptz not null default now(),
  sample       integer,
  uptime_s     integer,
  lux          real,
  lux_source   text,                                -- REAL | HOLD | SIM | N/A
  lux_status   text,                                -- OK | WARN-LOW | ... | NO DATA
  temp_c       real,
  temp_source  text,
  temp_status  text,
  hum_pct      real,
  hum_source   text,
  hum_status   text,
  overall      text        not null
               check (overall in ('OPTIMAL', 'SUITABLE (DEMO)', 'CAUTION', 'NOT SUITABLE')),
  alerts       jsonb       not null default '[]'::jsonb
);

create index if not exists readings_device_time_idx
  on public.readings (device_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.devices  enable row level security;
alter table public.readings enable row level security;

drop policy if exists "readings are publicly readable" on public.readings;
create policy "readings are publicly readable"
  on public.readings for select to anon, authenticated using (true);

drop policy if exists "devices are publicly readable" on public.devices;
create policy "devices are publicly readable"
  on public.devices for select to anon, authenticated using (true);

-- Column-level privileges: token_hash is never exposed to the public.
revoke all on public.devices  from anon, authenticated;
revoke all on public.readings from anon, authenticated;
grant select (device_id, name, limits, firmware, last_seen, created_at)
  on public.devices to anon, authenticated;
grant select on public.readings to anon, authenticated;

-- ---------------------------------------------------------------------------
-- ingest_reading(): the ONLY way to add data.
-- Payload = one JSON line from the ESP32 firmware (JSON mode), e.g.
--  {"sample":5,"uptime_s":9,
--   "light":{"value":431.2,"unit":"lux","source":"SIM","min":300,"max":1500,"status":"OK"},
--   "temperature":{...},"humidity":{...},
--   "alerts":["Humidity: HUMIDITY TOO HIGH - ..."],"overall":"NOT SUITABLE"}
-- ---------------------------------------------------------------------------
create or replace function public.ingest_reading(
  p_device_id text,
  p_token     text,
  p_payload   jsonb
) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash    text;
  v_last    timestamptz;
  v_id      bigint;
  v_lux     real := (p_payload #>> '{light,value}')::real;
  v_temp    real := (p_payload #>> '{temperature,value}')::real;
  v_hum     real := (p_payload #>> '{humidity,value}')::real;
  v_overall text := coalesce(p_payload ->> 'overall', 'NOT SUITABLE');
begin
  select d.token_hash, d.last_seen into v_hash, v_last
    from public.devices d where d.device_id = p_device_id;

  if v_hash is null
     or v_hash <> encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') then
    raise exception 'invalid device credentials' using errcode = '28000';
  end if;

  -- Basic flood protection: at most one reading per second per device.
  if v_last is not null and v_last > now() - interval '1 second' then
    raise exception 'rate limited' using errcode = 'P0001';
  end if;

  -- Plausibility checks: physically impossible values are stored as NULL.
  if v_lux  is not null and (v_lux  < 0   or v_lux  > 200000) then v_lux  := null; end if;
  if v_temp is not null and (v_temp < -40 or v_temp > 85)     then v_temp := null; end if;
  if v_hum  is not null and (v_hum  < 0   or v_hum  > 100)    then v_hum  := null; end if;
  if v_overall not in ('OPTIMAL', 'SUITABLE (DEMO)', 'CAUTION', 'NOT SUITABLE') then
    v_overall := 'NOT SUITABLE';
  end if;

  insert into public.readings (
    device_id, sample, uptime_s,
    lux,    lux_source,  lux_status,
    temp_c, temp_source, temp_status,
    hum_pct, hum_source, hum_status,
    overall, alerts
  ) values (
    p_device_id,
    (p_payload ->> 'sample')::integer,
    (p_payload ->> 'uptime_s')::integer,
    v_lux,  p_payload #>> '{light,source}',       p_payload #>> '{light,status}',
    v_temp, p_payload #>> '{temperature,source}', p_payload #>> '{temperature,status}',
    v_hum,  p_payload #>> '{humidity,source}',    p_payload #>> '{humidity,status}',
    v_overall,
    coalesce(p_payload -> 'alerts', '[]'::jsonb)
  ) returning id into v_id;

  update public.devices set
    last_seen = now(),
    firmware  = coalesce(p_payload ->> 'firmware', firmware),
    limits    = jsonb_build_object(
      'lux',  jsonb_build_object('min', p_payload #> '{light,min}',       'max', p_payload #> '{light,max}'),
      'temp', jsonb_build_object('min', p_payload #> '{temperature,min}', 'max', p_payload #> '{temperature,max}'),
      'hum',  jsonb_build_object('min', p_payload #> '{humidity,min}',    'max', p_payload #> '{humidity,max}'))
  where device_id = p_device_id;

  return v_id;
end;
$$;

revoke all on function public.ingest_reading(text, text, jsonb) from public;
grant execute on function public.ingest_reading(text, text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- readings_series(): time-bucketed averages for the dashboard charts.
-- Lets the browser chart 24 h of data without downloading every row.
-- ---------------------------------------------------------------------------
create or replace function public.readings_series(
  p_device_id text,
  p_minutes   integer default 60,
  p_buckets   integer default 90
) returns table (
  bucket  timestamptz,
  lux     real,
  temp_c  real,
  hum_pct real,
  samples integer,
  alerts  integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with cfg as (
    select greatest(1, least(p_minutes, 60 * 24 * 7)) as mins,
           greatest(10, least(p_buckets, 500))         as buckets
  ), step as (
    select mins, make_interval(secs => greatest(2.0, (mins * 60.0) / buckets)) as width from cfg
  )
  select date_bin(step.width, r.created_at, timestamptz '2000-01-01') as bucket,
         avg(r.lux)::real,
         avg(r.temp_c)::real,
         avg(r.hum_pct)::real,
         count(*)::integer,
         (count(*) filter (where r.overall = 'NOT SUITABLE'))::integer
    from public.readings r, step
   where r.device_id = p_device_id
     and r.created_at >= now() - make_interval(mins => step.mins)
   group by 1
   order by 1;
$$;

grant execute on function public.readings_series(text, integer, integer) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- purge_old_readings(): housekeeping, keeps the free tier small.
-- Not callable with the publishable key. Run manually or schedule with pg_cron:
--   select cron.schedule('chromaverdict-purge', '0 3 * * *', 'select public.purge_old_readings(30)');
-- ---------------------------------------------------------------------------
create or replace function public.purge_old_readings(p_keep_days integer default 30)
returns bigint
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.readings
     where created_at < now() - make_interval(days => greatest(p_keep_days, 1))
    returning 1
  )
  select count(*) from gone;
$$;
revoke all on function public.purge_old_readings(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: push new readings to the dashboard instantly.
-- ---------------------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.readings;
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- Register the ESP32 device. Only the SHA-256 HASH of its token is stored;
-- the token itself lives in CHROMAVERDICT/bridge/.env (never committed).
-- ---------------------------------------------------------------------------
insert into public.devices (device_id, name, token_hash)
values ('chromaverdict-esp32-01', 'CHROMAVERDICT Lab Unit',
        '6f3a9be946a548beeee8db220b6557a9d9b7fcf4e1355b279eba147d8a19a91b')
on conflict (device_id) do update set token_hash = excluded.token_hash;
