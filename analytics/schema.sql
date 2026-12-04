-- Portfolio analytics — Supabase schema
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run.
-- Visitors (anonymous key) may only INSERT events. Only accounts listed in
-- public.admins may READ them. Nobody can update or delete through the API.

create table if not exists public.events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  visitor_id  text not null check (char_length(visitor_id) <= 64),
  session_id  text not null check (char_length(session_id) <= 64),
  type        text not null check (type in (
                'session_start','page_view','engagement','click',
                'scroll','outbound','download','contact','video_play')),
  page        text check (char_length(page) <= 300),
  title       text check (char_length(title) <= 300),
  -- Context, filled on session_start only
  referrer    text check (char_length(referrer) <= 500),
  utm_source  text check (char_length(utm_source) <= 120),
  utm_medium  text check (char_length(utm_medium) <= 120),
  utm_campaign text check (char_length(utm_campaign) <= 120),
  country     text check (char_length(country) <= 80),
  country_code text check (char_length(country_code) <= 4),
  region      text check (char_length(region) <= 120),
  city        text check (char_length(city) <= 120),
  timezone    text check (char_length(timezone) <= 80),
  language    text check (char_length(language) <= 40),
  device_type text check (char_length(device_type) <= 20),
  os          text check (char_length(os) <= 40),
  browser     text check (char_length(browser) <= 40),
  screen      text check (char_length(screen) <= 20),
  -- Event details (click target, engagement ms, scroll %, …)
  data        jsonb check (pg_column_size(data) <= 4000)
);

create index if not exists events_created_at_idx on public.events (created_at desc);
create index if not exists events_session_idx    on public.events (session_id);

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.events enable row level security;
alter table public.admins enable row level security;

-- Visitors: insert only, and only "now" (cannot backdate rows)
drop policy if exists "anyone can insert events" on public.events;
create policy "anyone can insert events" on public.events
  for insert to anon, authenticated
  with check (created_at > now() - interval '1 minute' and created_at < now() + interval '1 minute');

-- Admins: read everything
drop policy if exists "admins can read events" on public.events;
create policy "admins can read events" on public.events
  for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

drop policy if exists "admins can see themselves" on public.admins;
create policy "admins can see themselves" on public.admins
  for select to authenticated
  using (user_id = auth.uid());

grant insert on public.events to anon, authenticated;
grant select on public.events to authenticated;
grant select on public.admins to authenticated;

-- After creating your admin user (Authentication → Users → Add user),
-- make it an admin by running (replace the e-mail):
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'you@example.com';
