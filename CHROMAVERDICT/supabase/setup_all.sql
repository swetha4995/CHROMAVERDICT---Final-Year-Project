-- CHROMAVERDICT: complete database setup for ONE Supabase project (zjulfmqougbngpffoldk).
-- Supabase -> SQL Editor -> New query -> paste this WHOLE file -> Run. Safe to run again.
-- Success = the result grid at the bottom shows 'CHROMAVERDICT setup complete'.
-- If a red error appears instead, nothing was saved: copy the error text and fix/report it.

-- ===================== 001 database/schema.sql =====================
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
exception
  when duplicate_object then null;
  when others then raise warning 'realtime not enabled for readings (%): enable it in Database -> Publications', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- Register the ESP32 device. Only the SHA-256 HASH of its token is stored;
-- the token itself lives in CHROMAVERDICT/bridge/.env (never committed).
-- ---------------------------------------------------------------------------
insert into public.devices (device_id, name, token_hash)
values ('chromaverdict-esp32-01', 'CHROMAVERDICT Lab Unit',
        '6f3a9be946a548beeee8db220b6557a9d9b7fcf4e1355b279eba147d8a19a91b')
on conflict (device_id) do update set token_hash = excluded.token_hash;

-- ===================== 002_sessions.sql =====================
-- 002_sessions.sql: sessions, images, strip types, env context, analysis results, thresholds.
-- Does NOT touch devices / readings. Run after schema.sql.
create table if not exists public.strip_types (
  id text primary key, label text not null, analysis_supported boolean not null default false,
  notes text, created_at timestamptz not null default now());
insert into public.strip_types (id, label, analysis_supported, notes) values
  ('ph', 'pH strip (1-14)', false, 'Enabled only after a calibrated reference chart is loaded in the pipeline')
on conflict (id) do nothing;

create table if not exists public.test_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  strip_type text not null references public.strip_types(id),
  device_id text,
  lot_number text, item_description text,
  status text not null default 'open' check (status in ('open','captured','analysed','reported')),
  server_created_at timestamptz not null default now());

create table if not exists public.test_images (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.test_sessions(id) on delete restrict,
  user_id uuid not null default auth.uid() references auth.users(id),
  kind text not null check (kind in ('original','roi','screenshot')),
  step text, storage_path text not null unique, sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  captured_at_device timestamptz, server_created_at timestamptz not null default now());

create table if not exists public.session_env_context (
  session_id uuid primary key references public.test_sessions(id) on delete restrict,
  user_id uuid not null default auth.uid() references auth.users(id),
  sync_status text not null check (sync_status in ('fresh','stale','missing')),
  reading_time timestamptz, capture_time timestamptz, delta_s numeric,
  temperature_c numeric, humidity_pct numeric, lux numeric, lux_source text check (lux_source in ('REAL','SIM','HOLD')),
  max_interval_s numeric not null, warnings jsonb not null default '[]');

create table if not exists public.analysis_results (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.test_sessions(id) on delete restrict,
  user_id uuid not null default auth.uid() references auth.users(id),
  status text not null, model_version text, result jsonb not null, quality jsonb, features jsonb,
  pipeline_version text, server_created_at timestamptz not null default now());

create table if not exists public.quality_thresholds (
  key text primary key, value numeric not null, status text not null default 'uncalibrated defaults');
insert into public.quality_thresholds (key, value) values
  ('min_sharpness',100),('min_exposure',60),('max_exposure',200),('max_glare_ratio',0.02),
  ('min_coverage',0.05),('max_coverage',0.9),('min_roi_visible',0.85),('sync_max_interval_s',10),('stale_after_s',30)
on conflict (key) do nothing;

alter table public.strip_types enable row level security;
alter table public.test_sessions enable row level security;
alter table public.test_images enable row level security;
alter table public.session_env_context enable row level security;
alter table public.analysis_results enable row level security;
alter table public.quality_thresholds enable row level security;

drop policy if exists strip_types_read on public.strip_types;
create policy strip_types_read on public.strip_types for select to authenticated using (true);
drop policy if exists thresholds_read on public.quality_thresholds;
create policy thresholds_read on public.quality_thresholds for select to authenticated using (true);
drop policy if exists sessions_own on public.test_sessions;
create policy sessions_own on public.test_sessions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists images_own on public.test_images;
create policy images_own on public.test_images for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists env_own on public.session_env_context;
create policy env_own on public.session_env_context for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists results_own on public.analysis_results;
create policy results_own on public.analysis_results for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Evidence images are immutable once stored.
create or replace function public.block_mutation() returns trigger language plpgsql as $$
begin raise exception '% on % is not allowed (append-only)', tg_op, tg_table_name; end $$;
drop trigger if exists test_images_immutable on public.test_images;
create trigger test_images_immutable before update or delete on public.test_images for each row execute function public.block_mutation();

-- Private bucket; path convention: <user_id>/<session_id>/<file>
do $storage$
begin
  insert into storage.buckets (id, name, public) values ('evidence','evidence', false) on conflict (id) do update set public = false;
  drop policy if exists evidence_rw_own on storage.objects;
    create policy evidence_rw_own on storage.objects for insert to authenticated
    with check (bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists evidence_read_own on storage.objects;
    create policy evidence_read_own on storage.objects for select to authenticated
    using (bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text);
exception when others then
  raise warning 'evidence bucket/policies not created (%): create bucket "evidence" (private) in Storage', sqlerrm;
end $storage$;
-- No update/delete policies on storage.objects: evidence files cannot be overwritten or removed by users.

-- ===================== 003_evidence.sql =====================
-- 003_evidence.sql: locations, evidence files, append-only audit, report signatures, shares, verification RPC.
create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  label text not null check (length(label) between 1 and 120), address text,
  address_source text check (address_source in ('typed','reverse_geocoded')),
  created_at timestamptz not null default now());

create table if not exists public.session_evidence (
  session_id uuid primary key references public.test_sessions(id) on delete restrict,
  user_id uuid not null default auth.uid() references auth.users(id),
  location_id uuid references public.locations(id),
  gps_lat double precision check (gps_lat between -90 and 90), gps_lon double precision check (gps_lon between -180 and 180),
  gps_accuracy_m real, gps_permission text not null default 'not_requested' check (gps_permission in ('granted','denied','not_requested')),
  phone_model text, app_version text, operator_name text,
  why jsonb not null default '{}',  -- purpose, case_ref, requester, basis
  server_time timestamptz not null default now());

create table if not exists public.report_signatures (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.test_sessions(id) on delete restrict,
  user_id uuid not null default auth.uid() references auth.users(id),
  report_sha256 text not null check (report_sha256 ~ '^[0-9a-f]{64}$'),
  report_path text not null,
  signer_label text not null, signed_at timestamptz not null,
  server_signature text not null, server_algorithm text not null default 'Ed25519',
  operator_binding_hash text not null, operator_signature_path text not null,
  status text not null default 'valid' check (status in ('valid','revoked')),
  created_at timestamptz not null default now());

create table if not exists public.evidence_audit (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.test_sessions(id),
  user_id uuid not null default auth.uid(),
  event text not null check (event in ('capture','analysis','view','export','share','sign')),
  detail jsonb not null default '{}', server_time timestamptz not null default now());

create table if not exists public.report_shares (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.test_sessions(id),
  user_id uuid not null default auth.uid(),
  shared_with uuid references auth.users(id),
  expires_at timestamptz not null, created_at timestamptz not null default now());

alter table public.locations enable row level security;
alter table public.session_evidence enable row level security;
alter table public.report_signatures enable row level security;
alter table public.evidence_audit enable row level security;
alter table public.report_shares enable row level security;

drop policy if exists loc_own on public.locations;
create policy loc_own on public.locations for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists ev_own on public.session_evidence;
create policy ev_own on public.session_evidence for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists sig_read on public.report_signatures;
create policy sig_read on public.report_signatures for select to authenticated using (
  user_id = auth.uid() or exists (select 1 from public.report_shares s where s.session_id = report_signatures.session_id and s.shared_with = auth.uid() and s.expires_at > now()));
drop policy if exists sig_insert on public.report_signatures;
create policy sig_insert on public.report_signatures for insert to authenticated with check (user_id = auth.uid());
drop policy if exists audit_read on public.evidence_audit;
create policy audit_read on public.evidence_audit for select to authenticated using (user_id = auth.uid());
drop policy if exists audit_insert on public.evidence_audit;
create policy audit_insert on public.evidence_audit for insert to authenticated with check (
  user_id = auth.uid() and exists (select 1 from public.test_sessions t where t.id = session_id and t.user_id = auth.uid()));
drop policy if exists share_own on public.report_shares;
create policy share_own on public.report_shares for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and expires_at <= now() + interval '30 days');

-- Append-only: block UPDATE/DELETE for everyone (including owners) on audit + signatures.
drop trigger if exists audit_append_only on public.evidence_audit;
create trigger audit_append_only before update or delete on public.evidence_audit for each row execute function public.block_mutation();
drop trigger if exists sig_no_delete on public.report_signatures;
create trigger sig_no_delete before delete on public.report_signatures for each row execute function public.block_mutation();
revoke update, delete on public.evidence_audit from anon, authenticated;

-- Public verification: returns ONLY match flag, signer label and time. No images, no personal data.
create or replace function public.verify_report(p_session uuid, p_sha256 text)
returns table (result text, signer_label text, signed_at timestamptz, status text)
language sql security definer set search_path = public as $$
  select case when s.report_sha256 = lower(p_sha256) and s.status = 'valid' then 'MATCH' else 'NO MATCH' end,
         s.signer_label, s.signed_at, s.status
  from report_signatures s where s.session_id = p_session order by s.created_at desc limit 1;
$$;
revoke all on function public.verify_report(uuid, text) from public;
grant execute on function public.verify_report(uuid, text) to anon, authenticated;

-- Refresh the API so the new tables are visible immediately.
notify pgrst, 'reload schema';

select 'CHROMAVERDICT setup complete' as status,
       (select count(*) from public.devices) as devices,
       (select count(*) from public.strip_types) as strip_types,
       exists (select 1 from storage.buckets where id = 'evidence') as evidence_bucket;
