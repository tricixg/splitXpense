-- Expenses and payments in more than one currency.
--
-- * groups.currency is the group's base currency. Each expense and payment has its own currency,
--   which is the base currency unless someone picks another one.
-- * Balances are kept per currency, so nobody has to agree on an exchange rate while the trip is
--   on. Each currency's balances still add up to zero.
-- * When settling up, a member can convert what everyone has in one currency into the base
--   currency at a rate they enter. That is saved as a conversion (one line per person) and can be
--   undone like a payment.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
alter table public.expenses add column currency text;
update public.expenses e set currency = g.currency from public.groups g where g.id = e.group_id;
alter table public.expenses alter column currency set not null,
  add constraint expenses_currency_check check (currency ~ '^[A-Z]{3}$');

alter table public.settlements add column currency text;
update public.settlements s set currency = g.currency from public.groups g where g.id = s.group_id;
alter table public.settlements alter column currency set not null,
  add constraint settlements_currency_check check (currency ~ '^[A-Z]{3}$');

create table public.conversions (
  id uuid primary key,
  group_id uuid not null references public.groups (id) on delete cascade,
  from_currency text not null check (from_currency ~ '^[A-Z]{3}$'),
  to_currency text not null check (to_currency ~ '^[A-Z]{3}$'),
  -- As typed: 1 unit of from_currency = rate units of to_currency.
  rate numeric not null check (rate > 0),
  converted_on date not null,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check (from_currency <> to_currency)
);
create index conversions_group_idx on public.conversions (group_id, converted_on desc, created_at desc, id);

-- Each person's balance in from_currency at the time (moved out) and what it became (moved in).
create table public.conversion_lines (
  conversion_id uuid not null references public.conversions (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  from_amount bigint not null,
  to_amount bigint not null,
  primary key (conversion_id, user_id)
);
create index conversion_lines_user_idx on public.conversion_lines (user_id);

-- ---------------------------------------------------------------------------
-- Balances
-- ---------------------------------------------------------------------------
-- Every non-zero balance in the group, per person and currency. Positive = the group owes them.
create function private.balances(p_group uuid)
returns table (user_id uuid, currency text, net bigint)
language sql stable security definer set search_path = '' as $$
  select t.user_id, t.currency, sum(t.amount)::bigint
  from (
    select paid_by as user_id, currency, amount from public.expenses where group_id = p_group
    union all
    select s.user_id, e.currency, -s.amount
    from public.expense_splits s join public.expenses e on e.id = s.expense_id
    where e.group_id = p_group
    union all
    select from_user, currency, amount from public.settlements where group_id = p_group
    union all
    select to_user, currency, -amount from public.settlements where group_id = p_group
    union all
    select l.user_id, c.from_currency, -l.from_amount
    from public.conversion_lines l join public.conversions c on c.id = l.conversion_id
    where c.group_id = p_group
    union all
    select l.user_id, c.to_currency, l.to_amount
    from public.conversion_lines l join public.conversions c on c.id = l.conversion_id
    where c.group_id = p_group
  ) t
  group by t.user_id, t.currency
  having sum(t.amount) <> 0;
$$;

-- {"SGD": 1250, "USD": -300}: only the currencies where this person has a balance.
create function private.balance_map(p_group uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(b.currency, b.net), '{}'::jsonb)
  from private.balances(p_group) b where b.user_id = p_user;
$$;

-- The balance in one currency; the base currency when p_currency is left out.
drop function private.net_balance(uuid, uuid);
create function private.net_balance(p_group uuid, p_user uuid, p_currency text default null)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select b.net from private.balances(p_group) b
    where b.user_id = p_user and b.currency = coalesce(
      p_currency, (select g.currency from public.groups g where g.id = p_group))
  ), 0)::bigint;
$$;

revoke execute on function private.balances(uuid) from public;
revoke execute on function private.balance_map(uuid, uuid) from public;
revoke execute on function private.net_balance(uuid, uuid, text) from public;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
create function private.can_read_conversion(p_conversion uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversions c where c.id = p_conversion and private.is_member(c.group_id)
  );
$$;

alter table public.conversions enable row level security;
alter table public.conversion_lines enable row level security;
revoke all on public.conversions, public.conversion_lines from anon, authenticated;
grant select on public.conversions, public.conversion_lines to authenticated;
create policy "members read conversions" on public.conversions for select to authenticated
  using (private.is_member(group_id));
create policy "members read conversion lines" on public.conversion_lines for select to authenticated
  using (private.can_read_conversion(conversion_id));

-- ---------------------------------------------------------------------------
-- Reads: `net` stays the base-currency balance, `nets` has every currency.
-- ---------------------------------------------------------------------------
drop function public.my_groups();
create function public.my_groups()
returns table (id uuid, name text, emoji text, currency text, member_count int, net bigint, nets jsonb)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, g.emoji, g.currency,
    (select count(*)::int from public.group_members x
     where x.group_id = g.id and x.left_at is null),
    private.net_balance(g.id, m.user_id),
    private.balance_map(g.id, m.user_id)
  from public.group_members m
  join public.groups g on g.id = m.group_id
  where m.user_id = auth.uid() and m.left_at is null
  order by g.created_at desc, g.id;
$$;

drop function public.group_balances(uuid);
create function public.group_balances(p_group uuid)
returns table (user_id uuid, display_name text, role text, active boolean, net bigint, nets jsonb)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(p.display_name, 'Someone'), m.role, m.left_at is null,
    private.net_balance(m.group_id, m.user_id),
    private.balance_map(m.group_id, m.user_id)
  from public.group_members m
  join public.profiles p on p.id = m.user_id
  where m.group_id = p_group and private.is_member(p_group)
  order by m.joined_at, m.user_id;
$$;

-- ---------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------
create or replace function public.delete_group(p_group uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.lock_group(p_group) <> 'owner' then
    raise exception 'Only the group owner can do that' using errcode = 'P0001';
  end if;
  -- Children first: expenses and settlements reference group_members without a cascade.
  delete from public.expenses where group_id = p_group;
  delete from public.settlements where group_id = p_group;
  delete from public.conversions where group_id = p_group;
  delete from public.groups where id = p_group;
end;
$$;

-- Same as before, except that every currency has to be settled, not only the base one.
create or replace function public.remove_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := private.lock_group(p_group);
  v_self boolean := p_user = auth.uid();
begin
  if not v_self and v_role <> 'owner' then
    raise exception 'Only the group owner can do that' using errcode = 'P0001';
  end if;
  if exists (select 1 from private.balances(p_group) b where b.user_id = p_user) then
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

-- p_splits: [{"user_id": uuid, "amount": int, "weight": number|null}, ...], in p_currency.
-- The client picks p_id, so submitting the same new expense twice saves it once.
drop function public.save_expense(uuid, uuid, boolean, text, text, bigint, uuid, text, date, jsonb);
create function public.save_expense(
  p_group uuid, p_id uuid, p_is_new boolean, p_description text, p_category text,
  p_amount bigint, p_currency text, p_paid_by uuid, p_split_mode text, p_spent_on date,
  p_splits jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
  v_people uuid[];
begin
  perform private.lock_group(p_group);

  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception 'Choose a currency' using errcode = 'P0001';
  end if;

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
      (id, group_id, description, category, amount, currency, paid_by, split_mode, spent_on, created_by)
    values (p_id, p_group, btrim(p_description), p_category, p_amount, p_currency, p_paid_by,
      p_split_mode, p_spent_on, auth.uid())
    on conflict (id) do nothing;
    if not found then
      return; -- already saved by an earlier submit
    end if;
  else
    update public.expenses set description = btrim(p_description), category = p_category,
      amount = p_amount, currency = p_currency, paid_by = p_paid_by, split_mode = p_split_mode,
      spent_on = p_spent_on, updated_at = now()
    where id = p_id and group_id = p_group;
    delete from public.expense_splits where expense_id = p_id;
  end if;

  insert into public.expense_splits (expense_id, user_id, amount, weight)
  select p_id, s.user_id, s.amount, s.weight
  from jsonb_to_recordset(p_splits) as s(user_id uuid, amount bigint, weight numeric);
end;
$$;

drop function public.record_settlement(uuid, uuid, uuid, uuid, bigint, date);
create function public.record_settlement(
  p_group uuid, p_id uuid, p_from uuid, p_to uuid, p_amount bigint, p_currency text, p_paid_on date
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_group(p_group);
  if p_from = p_to then
    raise exception 'Choose two different people' using errcode = 'P0001';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception 'Choose a currency' using errcode = 'P0001';
  end if;
  -- People who left may still settle an old balance, so any past member is allowed here.
  insert into public.settlements (id, group_id, from_user, to_user, amount, currency, paid_on, created_by)
  values (p_id, p_group, p_from, p_to, p_amount, p_currency, p_paid_on, auth.uid())
  on conflict (id) do nothing;
end;
$$;

-- Moves everyone's p_from balance into the base currency: 1 p_from = p_rate base.
-- p_scale is (base decimals - p_from decimals), so minor units convert at p_rate * 10^p_scale.
-- Amounts are rounded down, then the leftover units go to the largest fractions, so the new
-- balances still add up to exactly zero.
create function public.convert_balances(
  p_group uuid, p_id uuid, p_from text, p_rate numeric, p_scale int, p_on date
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_base text;
  v_factor numeric;
  v_people int;
  v_largest numeric;
begin
  perform private.lock_group(p_group);
  if exists (select 1 from public.conversions where id = p_id) then
    return; -- already saved by an earlier submit
  end if;
  select currency into v_base from public.groups where id = p_group;
  if p_from is null or p_from !~ '^[A-Z]{3}$' or p_from = v_base then
    raise exception 'Choose a currency other than %', v_base using errcode = 'P0001';
  end if;
  if p_rate is null or p_rate <= 0 or p_rate > 1000000000 then
    raise exception 'Enter an exchange rate above zero' using errcode = 'P0001';
  end if;
  if p_scale is null or p_scale not between -4 and 4 then
    raise exception 'Something went wrong. Please try again.' using errcode = 'P0001';
  end if;
  v_factor := p_rate * power(10::numeric, p_scale);

  select count(*), max(abs(b.net * v_factor)) into v_people, v_largest
  from private.balances(p_group) b where b.currency = p_from;
  if v_people = 0 then
    raise exception 'Nobody has a % balance to convert', p_from using errcode = 'P0001';
  end if;
  if v_largest > 1000000000000 then
    raise exception 'That rate makes the amounts too large' using errcode = 'P0001';
  end if;

  insert into public.conversions (id, group_id, from_currency, to_currency, rate, converted_on, created_by)
  values (p_id, p_group, p_from, v_base, p_rate, p_on, auth.uid());

  -- The raw amounts add up to zero, so the rounded-down ones fall short by fewer units than
  -- there are people.
  insert into public.conversion_lines (conversion_id, user_id, from_amount, to_amount)
  select p_id, r.user_id, r.net,
    (floor(r.raw) + case when r.place <= r.short then 1 else 0 end)::bigint
  from (
    select b.user_id, b.net, b.net * v_factor as raw,
      row_number() over (order by b.net * v_factor - floor(b.net * v_factor) desc, b.user_id) as place,
      -sum(floor(b.net * v_factor)) over () as short
    from private.balances(p_group) b where b.currency = p_from
  ) r;
end;
$$;

create function public.delete_conversion(p_group uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_group(p_group);
  delete from public.conversions where id = p_id and group_id = p_group;
end;
$$;

-- Signed-in users only, as in the first migration.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'my_groups', 'group_balances', 'delete_group', 'remove_member', 'save_expense',
      'record_settlement', 'convert_balances', 'delete_conversion')
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
