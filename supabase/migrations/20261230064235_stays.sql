-- Accommodation split by the nights each person stays.
--
-- * A stay is an ordinary expense, checking in on expenses.spent_on, plus who was there on which
--   nights. Balances only look at the expense.
-- * stays.version goes up with every change, so shares are only saved if they were worked out from
--   the nights as they are now.

create table public.stays (
  expense_id uuid primary key references public.expenses (id) on delete cascade,
  nights int not null check (nights between 1 and 60),
  -- night: each night is shared by whoever is there. rate: one price per person per night.
  split text not null check (split in ('night', 'rate', 'equal')),
  -- The part of the total that everyone staying shares equally, such as cleaning.
  fee bigint not null default 0 check (fee between 0 and 1000000000000),
  -- What each night costs, or null if they all cost the same.
  prices bigint[] check (cardinality(prices) = nights and 0 <= all (prices)),
  version int not null default 1
);

create table public.stay_guests (
  expense_id uuid not null references public.stays (expense_id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  -- 0 is the first night.
  nights int[] not null check (cardinality(nights) between 1 and 60 and 0 <= all (nights)),
  primary key (expense_id, user_id)
);
create index stay_guests_user_idx on public.stay_guests (user_id);

alter table public.stays enable row level security;
alter table public.stay_guests enable row level security;
revoke all on public.stays, public.stay_guests from anon, authenticated;
grant select on public.stays, public.stay_guests to authenticated;
create policy "members read stays" on public.stays for select to authenticated
  using (private.can_read_expense(expense_id));
create policy "members read stay guests" on public.stay_guests for select to authenticated
  using (private.can_read_expense(expense_id));

-- Adds or edits a stay and its expense.
-- p_splits as in save_expense. p_guests: [{"user_id": uuid, "nights": [int, ...]}, ...], the same
-- people as in p_splits. p_version is the version being changed; ignored for a new stay.
create function public.save_stay(
  p_group uuid, p_id uuid, p_is_new boolean, p_version int, p_description text, p_amount bigint,
  p_currency text, p_paid_by uuid, p_check_in date, p_nights int, p_split text, p_fee bigint,
  p_prices bigint[], p_guests jsonb, p_splits jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_version int;
begin
  perform private.lock_group(p_group);

  if p_is_new then
    if exists (select 1 from public.expenses where id = p_id) then
      return; -- already saved by an earlier submit
    end if;
  else
    select s.version into v_version
    from public.stays s join public.expenses e on e.id = s.expense_id
    where s.expense_id = p_id and e.group_id = p_group;
    if v_version is null then
      raise exception 'This stay was deleted by someone in the group' using errcode = 'P0001';
    end if;
    if v_version is distinct from p_version then
      raise exception 'Someone just changed this stay. Reload the page and try again.' using errcode = 'P0001';
    end if;
  end if;

  if p_fee > p_amount or (
    p_prices is not null and p_amount - p_fee <> (select sum(price) from unnest(p_prices) as price)
  ) then
    raise exception 'The nightly prices and fees do not add up to the total' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_guests) as g(user_id uuid, nights int[])
    where not p_nights > all (g.nights)
      or cardinality(g.nights) <> (select count(distinct night) from unnest(g.nights) as night)
  ) then
    raise exception 'Check the nights' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_guests) as g(user_id uuid)
    full join jsonb_to_recordset(p_splits) as s(user_id uuid) on s.user_id = g.user_id
    where g.user_id is null or s.user_id is null
  ) then
    raise exception 'The shares do not match who is staying' using errcode = 'P0001';
  end if;

  -- Checks that the shares add up and that everyone is still in the group.
  perform public.save_expense(p_group, p_id, p_is_new, p_description, 'travel', p_amount, p_currency,
    p_paid_by, 'exact', p_check_in, p_splits);

  if p_is_new then
    insert into public.stays (expense_id, nights, split, fee, prices)
    values (p_id, p_nights, p_split, p_fee, p_prices);
  else
    update public.stays set nights = p_nights, split = p_split, fee = p_fee, prices = p_prices,
      version = version + 1
    where expense_id = p_id;
    delete from public.stay_guests where expense_id = p_id;
  end if;
  insert into public.stay_guests (expense_id, user_id, nights)
  select p_id, g.user_id, g.nights
  from jsonb_to_recordset(p_guests) as g(user_id uuid, nights int[]);
end;
$$;

-- Signed-in users only, as in the first migration.
revoke execute on function public.save_stay(uuid, uuid, boolean, int, text, bigint, text, uuid, date,
  int, text, bigint, bigint[], jsonb, jsonb) from public, anon;
grant execute on function public.save_stay(uuid, uuid, boolean, int, text, bigint, text, uuid, date,
  int, text, bigint, bigint[], jsonb, jsonb) to authenticated;
