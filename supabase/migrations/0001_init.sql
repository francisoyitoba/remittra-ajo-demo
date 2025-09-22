-- supabase/migrations/0001_init.sql
-- One-shot schema for Remittra Wallet + Ajo demo

-- ============= EXTENSIONS =============
create extension if not exists pgcrypto; -- for gen_random_uuid()

-- ============= ENUMS =============
do $$
begin
  if not exists (select 1 from pg_type where typname = 'kyc_status') then
    create type kyc_status as enum ('unverified','pending','verified');
  end if;
  if not exists (select 1 from pg_type where typname = 'freq') then
    create type freq as enum ('daily','weekly');
  end if;
end$$;

-- ============= TABLES =============
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text default '',
  phone text,
  country text default 'NG',
  kyc kyc_status not null default 'unverified',
  created_at timestamptz not null default now()
);

create table if not exists public.wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance numeric not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('credit','debit')),
  amount numeric not null check (amount > 0),
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.ajo_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  contribution_amount numeric not null check (contribution_amount > 0),
  frequency freq not null,
  start_date date not null,
  started boolean not null default false,
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.ajo_members (
  group_id uuid not null references public.ajo_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  position int, -- unique per group
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- unique rotation spots
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ajo_members_unique_pos') then
    alter table public.ajo_members
      add constraint ajo_members_unique_pos unique (group_id, position);
  end if;
end$$;

create table if not exists public.ajo_cycles (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.ajo_groups(id) on delete cascade,
  cycle_number int not null,
  payout_user_id uuid not null references auth.users(id) on delete cascade,
  paid_out boolean not null default false,
  unique (group_id, cycle_number)
);

create table if not exists public.ajo_ledger (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.ajo_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  movement text not null check (movement in ('contribution','payout')),
  amount numeric not null check (amount >= 0),
  cycle_number int not null,
  created_at timestamptz not null default now()
);

-- one row per (group, cycle, user, movement) allows us to block double contributions and duplicate payouts
alter table public.ajo_ledger
  drop constraint if exists uq_ledger_user_cycle_movement,
  add constraint uq_ledger_user_cycle_movement unique (group_id, cycle_number, user_id, movement);

-- ============= TRIGGER: init profile + wallet on signup =============
create or replace function public.init_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles(id, full_name, country)
  values (new.id, '', 'NG')
  on conflict (id) do nothing;

  insert into public.wallets(user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.init_profile();

-- ============= RLS =============
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.transactions enable row level security;
alter table public.ajo_groups enable row level security;
alter table public.ajo_members enable row level security;
alter table public.ajo_cycles enable row level security;
alter table public.ajo_ledger enable row level security;

-- helper to avoid recursive policies
create or replace function public.can_view_group(p_group uuid)
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  return exists (select 1 from public.ajo_groups g where g.id = p_group and g.owner_id = uid)
      or exists (select 1 from public.ajo_members m where m.group_id = p_group and m.user_id = uid);
end;
$$;

-- profiles
drop policy if exists "profiles self select" on public.profiles;
create policy "profiles self select" on public.profiles
  for select using (id = auth.uid());

drop policy if exists "profiles self update" on public.profiles;
create policy "profiles self update" on public.profiles
  for update using (id = auth.uid());

-- wallets
drop policy if exists "wallets self select" on public.wallets;
create policy "wallets self select" on public.wallets
  for select using (user_id = auth.uid());

drop policy if exists "wallets self update" on public.wallets;
create policy "wallets self update" on public.wallets
  for update using (user_id = auth.uid());

-- transactions
drop policy if exists "transactions self select" on public.transactions;
create policy "transactions self select" on public.transactions
  for select using (user_id = auth.uid());

-- groups/members/cycles/ledger visibility via helper
drop policy if exists "groups visible via helper" on public.ajo_groups;
create policy "groups visible via helper" on public.ajo_groups
  for select using (public.can_view_group(id));

drop policy if exists "members visible via helper" on public.ajo_members;
create policy "members visible via helper" on public.ajo_members
  for select using (public.can_view_group(group_id));

drop policy if exists "cycles visible via helper" on public.ajo_cycles;
create policy "cycles visible via helper" on public.ajo_cycles
  for select using (public.can_view_group(group_id));

drop policy if exists "ledger visible via helper" on public.ajo_ledger;
create policy "ledger visible via helper" on public.ajo_ledger
  for select using (public.can_view_group(group_id));

-- ============= ADMIN / DEMO RPCs =============
-- KYC list (pending)
create or replace function public.admin_list_pending_kyc()
returns table (
  id uuid, email text, kyc kyc_status, full_name text, phone text, created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select p.id, u.email, p.kyc, p.full_name, p.phone, p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.kyc = 'pending'
  order by p.created_at desc;
$$;

-- KYC set (verified/pending/unverified)
create or replace function public.admin_set_kyc(p_user uuid, p_status kyc_status)
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles set kyc = p_status where id = p_user;
$$;

-- advance cycle (demo)
create or replace function public.admin_advance_cycle(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  amt numeric;
  cur int;
  member_count int;
  payout_user uuid;
begin
  select contribution_amount into amt from public.ajo_groups where id = p_group;
  select cycle_number into cur from public.ajo_cycles
   where group_id = p_group and paid_out = false
   order by cycle_number asc limit 1
   for update;
  if cur is null then
    insert into public.ajo_cycles(group_id, cycle_number, payout_user_id, paid_out)
    values (p_group, 1, (select user_id from public.ajo_members where group_id = p_group and position = 1), false);
    cur := 1;
  end if;

  select count(*) into member_count from public.ajo_members where group_id = p_group;
  select payout_user_id into payout_user from public.ajo_cycles where group_id = p_group and cycle_number = cur for update;

  update public.wallets set balance = balance + (amt * member_count) where user_id = payout_user;
  insert into public.transactions(user_id, type, amount, description)
    values (payout_user, 'credit', amt * member_count, 'Ajo payout (admin)');

  insert into public.ajo_ledger(group_id, user_id, cycle_number, movement, amount)
    values (p_group, payout_user, cur, 'payout', amt * member_count);

  update public.ajo_cycles set paid_out = true where group_id = p_group and cycle_number = cur;

  if cur = member_count then
    update public.ajo_groups set started = false where id = p_group;
  else
    insert into public.ajo_cycles(group_id, cycle_number, payout_user_id, paid_out)
    values (
      p_group,
      cur + 1,
      (select user_id from public.ajo_members where group_id = p_group and position = ((cur) % member_count) + 1),
      false
    );
  end if;
end;
$$;

-- ============= AJO RPCs =============
-- Invite validation + create
create or replace function public.ajo_create(
  p_title text,
  p_amount numeric,
  p_frequency freq,
  p_start date,
  p_member_emails text[] default '{}'
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  gid uuid;
  pos int := 1;
  norm_emails text[];
  existing_emails text[];
  missing_emails text[];
  rec record;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  if (select kyc from public.profiles where id = uid) <> 'verified' then
    raise exception 'KYC required to create group';
  end if;

  select coalesce(array_agg(lower(btrim(e))), '{}') into norm_emails
  from unnest(coalesce(p_member_emails, '{}')) e
  where e is not null and btrim(e) <> '';

  if array_length(norm_emails, 1) is not null then
    select coalesce(array_agg(lower(u.email)), '{}')
      into existing_emails
    from auth.users u
    where lower(u.email) = any(norm_emails);

    with all_invites as (select unnest(norm_emails) as email),
    all_existing as (select unnest(existing_emails) as email)
    select coalesce(array_agg(i.email), '{}')
      into missing_emails
    from all_invites i
    where not exists (select 1 from all_existing e where e.email = i.email);

    if array_length(missing_emails, 1) is not null then
      raise exception 'These emails are not registered: %', array_to_string(missing_emails, ', ');
    end if;
  end if;

  insert into public.ajo_groups(owner_id, title, contribution_amount, frequency, start_date, started)
  values (uid, p_title, p_amount, p_frequency, p_start, false)
  returning id into gid;

  insert into public.ajo_members(group_id, user_id, position) values (gid, uid, pos);
  pos := pos + 1;

  if array_length(norm_emails, 1) is not null then
    for rec in
      select id as user_id
      from auth.users
      where lower(email) = any(norm_emails)
    loop
      if rec.user_id <> uid then
        insert into public.ajo_members(group_id, user_id, position)
        values (gid, rec.user_id, pos)
        on conflict do nothing;
        pos := pos + 1;
      end if;
    end loop;
  end if;

  insert into public.ajo_cycles(group_id, cycle_number, payout_user_id, paid_out)
  values (gid, 1, (select user_id from public.ajo_members where group_id = gid and position = 1), false);

  return gid;
end;
$$;

-- Join (locked if started)
create or replace function public.ajo_join(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  maxpos int;
  is_started boolean;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  if (select kyc from public.profiles where id = uid) <> 'verified' then
    raise exception 'KYC required to join';
  end if;

  select started into is_started from public.ajo_groups where id = p_group;
  if is_started is null then raise exception 'Group not found'; end if;
  if is_started then raise exception 'Group already started (membership locked)'; end if;

  select coalesce(max(position),0) into maxpos from public.ajo_members where group_id = p_group;
  insert into public.ajo_members(group_id, user_id, position) values (p_group, uid, maxpos + 1)
  on conflict do nothing;
end;
$$;

-- Choose payout order
create or replace function public.ajo_choose_position(p_group uuid, p_position int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid();
declare is_started boolean;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.ajo_members where group_id = p_group and user_id = uid)
     then raise exception 'Not a member'; end if;

  select started into is_started from public.ajo_groups where id = p_group;
  if is_started then raise exception 'Group already started'; end if;

  if p_position < 1 or p_position > (select count(*) from public.ajo_members where group_id = p_group)
     then raise exception 'Invalid position'; end if;

  update public.ajo_members
     set position = p_position
   where group_id = p_group and user_id = uid;
exception when unique_violation then
  raise exception 'Position % already taken', p_position;
end;
$$;

-- Start (auto-assign remaining spots, then lock)
create or replace function public.ajo_start(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  owner uuid;
  member_count int;
  missing_positions int[];
  rec record; next_pos int;
begin
  if uid is null then raise exception 'Not authenticated'; end if;

  select owner_id into owner from public.ajo_groups where id = p_group;
  if owner is null then raise exception 'Group not found'; end if;
  if owner <> uid then raise exception 'Only owner can start the group'; end if;

  select count(*) into member_count from public.ajo_members where group_id = p_group;

  select coalesce(array_agg(pos), '{}') into missing_positions
  from (
    select gs.pos
    from generate_series(1, member_count) gs(pos)
    left join public.ajo_members m on m.group_id = p_group and m.position = gs.pos
    where m.user_id is null
  ) holes;

  if array_length(missing_positions,1) is not null then
    for rec in
      select user_id
      from public.ajo_members
      where group_id = p_group and position is null
      order by joined_at asc
    loop
      select min(p) into next_pos from unnest(missing_positions) p;
      if next_pos is null then exit; end if;

      update public.ajo_members set position = next_pos
      where group_id = p_group and user_id = rec.user_id;

      select array_remove(missing_positions, next_pos) into missing_positions;
    end loop;
  end if;

  if exists (select 1 from public.ajo_members where group_id = p_group and position is null)
  then raise exception 'Some members have no position selected';
  end if;

  update public.ajo_groups set started = true where id = p_group;
end;
$$;

-- Contribute (1x per cycle; auto-payout; rotate; stop after last)
create or replace function public.ajo_contribute(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  amt numeric;
  cur_cycle int;
  member_count int;
  contributed_count int;
  payout_user uuid;
  inserted int;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.ajo_members where group_id = p_group and user_id = uid)
  then raise exception 'Not a member'; end if;
  if (select kyc from public.profiles where id = uid) <> 'verified'
  then raise exception 'KYC required'; end if;
  if (select started from public.ajo_groups where id = p_group) is not true
  then raise exception 'Group not started yet'; end if;

  select contribution_amount into amt from public.ajo_groups where id = p_group;

  select cycle_number into cur_cycle
  from public.ajo_cycles
  where group_id = p_group and paid_out = false
  order by cycle_number asc
  limit 1
  for update;

  if cur_cycle is null then
    insert into public.ajo_cycles(group_id, cycle_number, payout_user_id, paid_out)
    values (p_group, 1, (select user_id from public.ajo_members where group_id = p_group and position = 1), false);
    cur_cycle := 1;
  end if;

  insert into public.ajo_ledger(group_id, user_id, movement, amount, cycle_number)
  values (p_group, uid, 'contribution', amt, cur_cycle)
  on conflict on constraint uq_ledger_user_cycle_movement do nothing;

  GET DIAGNOSTICS inserted = ROW_COUNT;
  if inserted = 0 then
    raise exception 'You have already contributed for this cycle';
  end if;

  update public.wallets set balance = balance - amt
  where user_id = uid and balance >= amt;
  if not found then raise exception 'Insufficient wallet balance'; end if;

  insert into public.transactions(user_id, type, amount, description)
  values (uid, 'debit', amt, 'Ajo contribution');

  select count(*) into member_count from public.ajo_members where group_id = p_group;

  select count(distinct user_id) into contributed_count
  from public.ajo_ledger
  where group_id = p_group and cycle_number = cur_cycle and movement = 'contribution';

  if contributed_count = member_count then
    select payout_user_id into payout_user
    from public.ajo_cycles
    where group_id = p_group and cycle_number = cur_cycle
    for update;

    update public.wallets set balance = balance + (amt * member_count) where user_id = payout_user;

    insert into public.transactions(user_id, type, amount, description)
    values (payout_user, 'credit', amt * member_count, 'Ajo payout');

    insert into public.ajo_ledger(group_id, user_id, cycle_number, movement, amount)
    values (p_group, payout_user, cur_cycle, 'payout', amt * member_count);

    update public.ajo_cycles set paid_out = true where group_id = p_group and cycle_number = cur_cycle;

    if cur_cycle = member_count then
      update public.ajo_groups set started = false where id = p_group;
    else
      insert into public.ajo_cycles(group_id, cycle_number, payout_user_id, paid_out)
      values (
        p_group, cur_cycle + 1,
        (select user_id from public.ajo_members
         where group_id = p_group
           and position = ((cur_cycle) % member_count) + 1),
        false
      );
    end if;
  end if;
end;
$$;

-- Members with emails
create or replace function public.ajo_members_with_emails(p_group uuid)
returns table(user_id uuid, user_email text, member_position int)
language sql
security definer
set search_path = public
as $$
  select m.user_id, u.email as user_email, m.position as member_position
  from public.ajo_members m
  join auth.users u on u.id = m.user_id
  where m.group_id = p_group
  order by m.position asc;
$$;

-- Ledger with emails
create or replace function public.ajo_ledger_with_emails(p_group uuid)
returns table (
  id uuid, user_id uuid, user_email text, movement text,
  amount numeric, cycle_number int, created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select l.id, l.user_id, u.email as user_email, l.movement::text,
         l.amount, l.cycle_number, l.created_at
  from public.ajo_ledger l
  join auth.users u on u.id = l.user_id
  where l.group_id = p_group
  order by l.created_at desc
  limit 100;
$$;

-- Remove member (owner/admin), not when started; never remove owner
create or replace function public.ajo_member_remove(p_group uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid();
declare owner uuid; declare is_started boolean;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  select owner_id, started into owner, is_started from public.ajo_groups where id = p_group;
  if owner is null then raise exception 'Group not found'; end if;
  if is_started then raise exception 'Group already started (cannot remove members)'; end if;
  if uid <> owner then raise exception 'Only owner can remove members'; end if;
  if p_user = owner then raise exception 'Owner cannot be removed. Delete the group instead.'; end if;

  delete from public.ajo_members where group_id = p_group and user_id = p_user;

  with ordered as (
    select user_id, row_number() over (order by position asc) as newpos
    from public.ajo_members where group_id = p_group
  )
  update public.ajo_members m
     set position = o.newpos
    from ordered o
   where m.group_id = p_group and m.user_id = o.user_id;
end;
$$;

create or replace function public.admin_member_remove(p_group uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare owner uuid; declare is_started boolean;
begin
  select owner_id, started into owner, is_started from public.ajo_groups where id = p_group;
  if owner is null then raise exception 'Group not found'; end if;
  if is_started then raise exception 'Group already started (cannot remove members)'; end if;
  if p_user = owner then raise exception 'Owner cannot be removed. Delete the group instead.'; end if;

  delete from public.ajo_members where group_id = p_group and user_id = p_user;

  with ordered as (
    select user_id, row_number() over (order by position asc) as newpos
    from public.ajo_members where group_id = p_group
  )
  update public.ajo_members m
     set position = o.newpos
    from ordered o
   where m.group_id = p_group and m.user_id = o.user_id;
end;
$$;

-- Soft-delete group (owner/admin), not when started
create or replace function public.ajo_group_soft_delete(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); declare owner uuid; declare is_started boolean;
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  select owner_id, started into owner, is_started from public.ajo_groups where id = p_group for update;
  if owner is null then raise exception 'Group not found'; end if;
  if is_started then raise exception 'Group already started (cannot delete)'; end if;
  if uid <> owner then raise exception 'Only owner can delete group'; end if;

  update public.ajo_groups set deleted_at = now(), deleted_by = uid where id = p_group;
end;
$$;

create or replace function public.admin_group_soft_delete(p_group uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.ajo_groups set deleted_at = now(), deleted_by = auth.uid() where id = p_group;
$$;
