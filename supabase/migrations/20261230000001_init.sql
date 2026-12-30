-- SplitXpense schema.
--
-- * Money is stored as integers in the currency's minor unit (cents for SGD, yen for JPY).
-- * Clients can only read tables, and RLS limits them to groups they belong to.
-- * Every write to shared data goes through a function below. Each one checks membership and
--   locks the group row, so an expense and its shares are saved together and balances cannot
--   change halfway through "leave group" or "remove member".
-- * Functions raise P0001 for messages that are safe to show to the user.

create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(btrim(display_name)) between 1 and 60),
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  emoji text not null default '🧾' check (char_length(emoji) between 1 and 16),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  join_code text not null unique,
  created_at timestamptz not null default now()
);

-- Rows are kept when someone leaves (left_at is set) so old expenses still show their name.
create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

create table public.expenses (
  id uuid primary key,
  group_id uuid not null references public.groups (id) on delete cascade,
  description text not null check (char_length(btrim(description)) between 1 and 120),
  category text not null default 'other' check (char_length(category) between 1 and 40),
  amount bigint not null check (amount between 1 and 1000000000000),
  paid_by uuid not null,
  split_mode text not null check (split_mode in ('equal', 'exact', 'percent', 'shares')),
  spent_on date not null,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (group_id, paid_by) references public.group_members (group_id, user_id)
);
create index expenses_group_idx on public.expenses (group_id, spent_on desc, created_at desc, id);

create table public.expense_splits (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  amount bigint not null check (amount >= 0),
  -- What the user typed for percent / shares splits, so the form can be edited later.
  weight numeric check (weight >= 0),
  primary key (expense_id, user_id)
);
create index expense_splits_user_idx on public.expense_splits (user_id);

create table public.settlements (
  id uuid primary key,
  group_id uuid not null references public.groups (id) on delete cascade,
  from_user uuid not null,
  to_user uuid not null,
  amount bigint not null check (amount between 1 and 1000000000000),
  paid_on date not null,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check (from_user <> to_user),
  foreign key (group_id, from_user) references public.group_members (group_id, user_id),
  foreign key (group_id, to_user) references public.group_members (group_id, user_id)
);
create index settlements_group_idx on public.settlements (group_id, paid_on desc, created_at desc, id);

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------
create function private.is_member(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members
    where group_id = p_group and user_id = (select auth.uid()) and left_at is null
  );
$$;

create function private.shares_group(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.group_members me
    join public.group_members them on them.group_id = me.group_id
    where me.user_id = (select auth.uid()) and me.left_at is null and them.user_id = p_user
  );
$$;

create function private.can_read_expense(p_expense uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.expenses e where e.id = p_expense and private.is_member(e.group_id)
  );
$$;

-- 8 characters from an alphabet without look-alikes (0/O, 1/I/L): 31^8 ≈ 850 billion codes.
create function private.new_join_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  bytes bytea;
  result text := '';
  b int;
begin
  while char_length(result) < 8 loop
    -- gen_random_uuid() is cryptographically random; bytes 6 and 8 hold fixed version bits.
    bytes := uuid_send(gen_random_uuid());
    for i in 0..15 loop
      continue when i in (6, 8);
      b := get_byte(bytes, i);
      continue when b >= 248; -- 248 = 31 * 8, keeps every character equally likely
      result := result || substr(alphabet, b % 31 + 1, 1);
      exit when char_length(result) = 8;
    end loop;
  end loop;
  return result;
end;
$$;

-- Locks the group and checks that the caller is an active member. Returns their role.
create function private.lock_group(p_group uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  perform 1 from public.groups where id = p_group for update;
  select role into v_role from public.group_members
  where group_id = p_group and user_id = auth.uid() and left_at is null;
  if v_role is null then
    raise exception 'You are not a member of this group' using errcode = 'P0001';
  end if;
  return v_role;
end;
$$;

create function private.net_balance(p_group uuid, p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select (
    coalesce((select sum(amount) from public.expenses
              where group_id = p_group and paid_by = p_user), 0)
    - coalesce((select sum(s.amount) from public.expense_splits s
                join public.expenses e on e.id = s.expense_id
                where e.group_id = p_group and s.user_id = p_user), 0)
    + coalesce((select sum(amount) from public.settlements
                where group_id = p_group and from_user = p_user), 0)
    - coalesce((select sum(amount) from public.settlements
                where group_id = p_group and to_user = p_user), 0)
  )::bigint;
$$;

-- Not callable by users: only the security definer functions below use these.
revoke execute on function private.lock_group(uuid) from public;
revoke execute on function private.net_balance(uuid, uuid) from public;
revoke execute on function private.new_join_code() from public;

-- ---------------------------------------------------------------------------
-- New users get a profile. The name comes from sign-up; magic-link users are asked for it.
-- ---------------------------------------------------------------------------
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'display_name'), 60)), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke execute on function private.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row level security: read-only access for members
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;

revoke all on public.profiles, public.groups, public.group_members, public.expenses,
  public.expense_splits, public.settlements from anon, authenticated;
grant select on public.profiles, public.groups, public.group_members, public.expenses,
  public.expense_splits, public.settlements to authenticated;

create policy "read own and group-mates' profiles" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.shares_group(id));
create policy "members read groups" on public.groups for select to authenticated
  using (private.is_member(id));
create policy "members read memberships" on public.group_members for select to authenticated
  using (private.is_member(group_id));
create policy "members read expenses" on public.expenses for select to authenticated
  using (private.is_member(group_id));
create policy "members read splits" on public.expense_splits for select to authenticated
  using (private.can_read_expense(expense_id));
create policy "members read settlements" on public.settlements for select to authenticated
  using (private.is_member(group_id));

-- ---------------------------------------------------------------------------
-- Reads
-- ---------------------------------------------------------------------------
create function public.my_groups()
returns table (id uuid, name text, emoji text, currency text, member_count int, net bigint)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, g.emoji, g.currency,
    (select count(*)::int from public.group_members x
     where x.group_id = g.id and x.left_at is null),
    private.net_balance(g.id, m.user_id)
  from public.group_members m
  join public.groups g on g.id = m.group_id
  where m.user_id = auth.uid() and m.left_at is null
  order by g.created_at desc, g.id;
$$;

-- Everyone who is or was in the group. Positive net = the group owes them.
create function public.group_balances(p_group uuid)
returns table (user_id uuid, display_name text, role text, active boolean, net bigint)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(p.display_name, 'Someone'), m.role, m.left_at is null,
    private.net_balance(m.group_id, m.user_id)
  from public.group_members m
  join public.profiles p on p.id = m.user_id
  where m.group_id = p_group and private.is_member(p_group)
  order by m.joined_at, m.user_id;
$$;

-- What someone holding a code may see before joining.
create function public.preview_group(p_code text)
returns table (id uuid, name text, emoji text, currency text, member_count int, already_member boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, g.emoji, g.currency,
    (select count(*)::int from public.group_members x
     where x.group_id = g.id and x.left_at is null),
    private.is_member(g.id)
  from public.groups g
  where g.join_code = upper(p_code) and auth.uid() is not null;
$$;

-- ---------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------
create function public.set_display_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 60 then
    raise exception 'Enter a name of up to 60 characters' using errcode = 'P0001';
  end if;
  insert into public.profiles (id, display_name) values (auth.uid(), btrim(p_name))
  on conflict (id) do update set display_name = excluded.display_name;
end;
$$;

create function public.create_group(p_name text, p_emoji text, p_currency text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  insert into public.groups (name, emoji, currency, join_code)
  values (btrim(p_name), p_emoji, p_currency, private.new_join_code())
  returning id into v_id;
  insert into public.group_members (group_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end;
$$;

create function public.join_group(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  select id into v_id from public.groups where join_code = upper(p_code) for update;
  if v_id is null then
    raise exception 'That code does not match a group. Ask for a new link.' using errcode = 'P0001';
  end if;
  if private.is_member(v_id) then
    return v_id;
  end if;
  if (select count(*) from public.group_members where group_id = v_id and left_at is null) >= 100 then
    raise exception 'This group is full' using errcode = 'P0001';
  end if;
  insert into public.group_members (group_id, user_id) values (v_id, auth.uid())
  on conflict (group_id, user_id) do update set left_at = null, role = 'member', joined_at = now();
  return v_id;
end;
$$;

create function public.update_group(p_group uuid, p_name text, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.lock_group(p_group) <> 'owner' then
    raise exception 'Only the group owner can do that' using errcode = 'P0001';
  end if;
  update public.groups set name = btrim(p_name), emoji = p_emoji where id = p_group;
end;
$$;

create function public.rotate_join_code(p_group uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.lock_group(p_group) <> 'owner' then
    raise exception 'Only the group owner can do that' using errcode = 'P0001';
  end if;
  update public.groups set join_code = private.new_join_code() where id = p_group;
end;
$$;

create function public.delete_group(p_group uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.lock_group(p_group) <> 'owner' then
    raise exception 'Only the group owner can do that' using errcode = 'P0001';
  end if;
  -- Children first: expenses and settlements reference group_members without a cascade.
  delete from public.expenses where group_id = p_group;
  delete from public.settlements where group_id = p_group;
  delete from public.groups where id = p_group;
end;
$$;

-- Leaves the group (p_user = caller) or, for owners, removes somebody else.
create function public.remove_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := private.lock_group(p_group);
  v_self boolean := p_user = auth.uid();
begin
  if not v_self and v_role <> 'owner' then
    raise exception 'Only the group owner can do that' using errcode = 'P0001';
  end if;
  if private.net_balance(p_group, p_user) <> 0 then
    raise exception 'Settle up first: % still has a balance in this group',
      case when v_self then 'your account' else 'this person' end using errcode = 'P0001';
  end if;
  if v_self and not exists (
    select 1 from public.group_members
    where group_id = p_group and user_id <> p_user and left_at is null
  ) then
    raise exception 'You are the last member. Delete the group instead.' using errcode = 'P0001';
  end if;

  update public.group_members set left_at = now(), role = 'member'
  where group_id = p_group and user_id = p_user and left_at is null;

  -- A group always has an owner: hand over to whoever has been in it longest.
  if v_self and v_role = 'owner' then
    update public.group_members set role = 'owner'
    where group_id = p_group and user_id = (
      select user_id from public.group_members
      where group_id = p_group and left_at is null
      order by joined_at, user_id limit 1
    );
  end if;
end;
$$;

-- p_splits: [{"user_id": uuid, "amount": int, "weight": number|null}, ...]
-- The client picks p_id, so submitting the same new expense twice saves it once.
create function public.save_expense(
  p_group uuid, p_id uuid, p_is_new boolean, p_description text, p_category text,
  p_amount bigint, p_paid_by uuid, p_split_mode text, p_spent_on date, p_splits jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
  v_people uuid[];
begin
  perform private.lock_group(p_group);

  select coalesce(sum(s.amount), 0), array_agg(s.user_id) into v_total, v_people
  from jsonb_to_recordset(p_splits) as s(user_id uuid, amount bigint);
  if v_people is null then
    raise exception 'Choose at least one person to split with' using errcode = 'P0001';
  end if;
  if v_total <> p_amount then
    raise exception 'The shares do not add up to the total' using errcode = 'P0001';
  end if;

  if not p_is_new and not exists (
    select 1 from public.expenses where id = p_id and group_id = p_group
  ) then
    raise exception 'This expense was deleted by someone in the group' using errcode = 'P0001';
  end if;

  -- Everyone involved must be an active member, or already part of the expense being edited.
  if exists (
    select 1 from unnest(v_people || p_paid_by) as person(id)
    where not exists (
      select 1 from public.group_members m
      where m.group_id = p_group and m.user_id = person.id and m.left_at is null
    ) and (p_is_new or not exists (
      select 1 from public.expenses e
      where e.id = p_id and (e.paid_by = person.id or exists (
        select 1 from public.expense_splits s where s.expense_id = e.id and s.user_id = person.id
      ))
    ))
  ) then
    raise exception 'Someone in this expense is no longer in the group' using errcode = 'P0001';
  end if;

  if p_is_new then
    insert into public.expenses
      (id, group_id, description, category, amount, paid_by, split_mode, spent_on, created_by)
    values (p_id, p_group, btrim(p_description), p_category, p_amount, p_paid_by, p_split_mode,
      p_spent_on, auth.uid())
    on conflict (id) do nothing;
    if not found then
      return; -- already saved by an earlier submit
    end if;
  else
    update public.expenses set description = btrim(p_description), category = p_category,
      amount = p_amount, paid_by = p_paid_by, split_mode = p_split_mode, spent_on = p_spent_on,
      updated_at = now()
    where id = p_id and group_id = p_group;
    delete from public.expense_splits where expense_id = p_id;
  end if;

  insert into public.expense_splits (expense_id, user_id, amount, weight)
  select p_id, s.user_id, s.amount, s.weight
  from jsonb_to_recordset(p_splits) as s(user_id uuid, amount bigint, weight numeric);
end;
$$;

create function public.delete_expense(p_group uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_group(p_group);
  delete from public.expenses where id = p_id and group_id = p_group;
end;
$$;

create function public.record_settlement(
  p_group uuid, p_id uuid, p_from uuid, p_to uuid, p_amount bigint, p_paid_on date
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_group(p_group);
  if p_from = p_to then
    raise exception 'Choose two different people' using errcode = 'P0001';
  end if;
  -- People who left may still settle an old balance, so any past member is allowed here.
  insert into public.settlements (id, group_id, from_user, to_user, amount, paid_on, created_by)
  values (p_id, p_group, p_from, p_to, p_amount, p_paid_on, auth.uid())
  on conflict (id) do nothing;
end;
$$;

create function public.delete_settlement(p_group uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_group(p_group);
  delete from public.settlements where id = p_id and group_id = p_group;
end;
$$;

-- Signed-in users only. Postgres grants EXECUTE to everyone by default, and Supabase to anon.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'my_groups', 'group_balances', 'preview_group', 'set_display_name', 'create_group',
      'join_group', 'update_group', 'rotate_join_code', 'delete_group', 'remove_member',
      'save_expense', 'delete_expense', 'record_settlement', 'delete_settlement')
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
