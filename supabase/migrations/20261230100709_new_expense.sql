-- One "New expense" page: an amount can be split without a group, and a receipt in a group can be
-- for some of its people.
--
-- * An amount split on its own gets a small group of its own (groups.kind = 'expense'), like a
--   receipt does. Its price per person is fixed when it is saved: each person who joins takes the
--   next open place. Until then, the share of an open place stays with whoever paid.
-- * receipts.people is who can claim items; null means everyone in the group.

alter table public.groups drop constraint groups_kind_check;
alter table public.groups add constraint groups_kind_check check (kind in ('group', 'receipt', 'expense'));

alter table public.receipts add column people uuid[] check (cardinality(people) > 0);

create table public.expense_places (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  place int not null check (place between 1 and 100),
  amount bigint not null check (amount > 0),
  -- Null while the place is open.
  user_id uuid references public.profiles (id),
  primary key (expense_id, place),
  unique (expense_id, user_id)
);
create index expense_places_user_idx on public.expense_places (user_id);

alter table public.expense_places enable row level security;
revoke all on public.expense_places from anon, authenticated;
grant select on public.expense_places to authenticated;
create policy "members read places" on public.expense_places for select to authenticated
  using (private.can_read_expense(expense_id));

-- ---------------------------------------------------------------------------
-- Places
-- ---------------------------------------------------------------------------
-- Sets an expense's shares from its places. The group must be locked.
create function private.split_places(p_expense uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.expense_splits where expense_id = p_expense;
  insert into public.expense_splits (expense_id, user_id, amount)
  select e.id, coalesce(p.user_id, e.paid_by), sum(p.amount)
  from public.expense_places p join public.expenses e on e.id = p.expense_id
  where e.id = p_expense
  group by e.id, coalesce(p.user_id, e.paid_by);
end;
$$;
revoke execute on function private.split_places(uuid) from public;

-- Whoever joins, by code or added by a friend, takes the next open place.
create function private.member_joined() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_expense uuid;
begin
  select p.expense_id into v_expense
  from public.expense_places p join public.expenses e on e.id = p.expense_id
  where e.group_id = new.group_id limit 1;
  if v_expense is null or exists (
    select 1 from public.expense_places where expense_id = v_expense and user_id = new.user_id
  ) then
    return null;
  end if;
  update public.expense_places set user_id = new.user_id
  where expense_id = v_expense and place = (
    select min(place) from public.expense_places where expense_id = v_expense and user_id is null
  );
  if not found then
    raise exception 'Every place in this expense is taken. Ask for another one to be added.' using errcode = 'P0001';
  end if;
  perform private.split_places(v_expense);
  return null;
end;
$$;
revoke execute on function private.member_joined() from public;
create trigger on_member_joined after insert on public.group_members
  for each row execute function private.member_joined();
create trigger on_member_rejoined after update of left_at on public.group_members
  for each row when (old.left_at is not null and new.left_at is null)
  execute function private.member_joined();

-- Adds or edits an amount split without a group, and returns its group.
-- p_places: what each place costs, adding up to p_amount. People keep their places when it is edited.
create function public.save_open_expense(
  p_id uuid, p_is_new boolean, p_description text, p_category text, p_amount bigint,
  p_currency text, p_paid_by uuid, p_spent_on date, p_places bigint[]
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_group uuid;
  v_taken uuid[] := array[auth.uid()];
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  if cardinality(p_places) not between 2 and 100 or p_places is null then
    raise exception 'Choose between 2 and 100 people' using errcode = 'P0001';
  end if;
  if 0 >= any (p_places) or p_amount is distinct from (select sum(place) from unnest(p_places) as place) then
    raise exception 'The shares do not add up to the total' using errcode = 'P0001';
  end if;

  if p_is_new then
    -- A double submit waits here, then finds the expense already saved.
    perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
    select group_id into v_group from public.expenses where id = p_id;
    if v_group is not null then
      perform private.lock_group(v_group);
      return v_group;
    end if;
    insert into public.groups (name, emoji, currency, join_code, kind)
    values (btrim(left(btrim(p_description), 80)), '🧾', p_currency, private.new_join_code(), 'expense')
    returning id into v_group;
    insert into public.group_members (group_id, user_id, role) values (v_group, auth.uid(), 'owner');
  else
    select group_id into v_group from public.expenses where id = p_id;
    perform private.lock_group(v_group);
    select array_agg(user_id order by place) into v_taken
    from public.expense_places where expense_id = p_id and user_id is not null;
    if v_taken is null then
      raise exception 'This expense was just changed. Reload the page and try again.' using errcode = 'P0001';
    end if;
    if cardinality(p_places) < cardinality(v_taken) then
      raise exception '% people have already joined', cardinality(v_taken) using errcode = 'P0001';
    end if;
    update public.groups set name = btrim(left(btrim(p_description), 80)), currency = p_currency
    where id = v_group;
  end if;

  -- Checks who paid and writes the expense; its shares are replaced below.
  perform public.save_expense(v_group, p_id, p_is_new, p_description, p_category, p_amount, p_currency,
    p_paid_by, 'equal', p_spent_on,
    jsonb_build_array(jsonb_build_object('user_id', p_paid_by, 'amount', p_amount)));
  insert into public.expense_places (expense_id, place, amount, user_id)
  select p_id, p.place, p.amount, v_taken[p.place]
  from unnest(p_places) with ordinality as p(amount, place);
  perform private.split_places(p_id);
  return v_group;
end;
$$;

-- Saving other shares by hand ends the places: from then on it is an ordinary expense.
create function private.shares_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.expense_places where expense_id = new.id;
  return null;
end;
$$;
revoke execute on function private.shares_changed() from public;
create trigger on_expense_changed after update on public.expenses
  for each row execute function private.shares_changed();

-- ---------------------------------------------------------------------------
-- Leaving
-- ---------------------------------------------------------------------------
-- As before, and an owner can take someone out of a place they should not have, which would
-- otherwise leave them with a balance. Not once they have paid.
create or replace function public.remove_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := private.lock_group(p_group);
  v_self boolean := p_user = auth.uid();
  v_expense uuid;
begin
  if not v_self and v_role <> 'owner' then
    raise exception 'Only the group owner can do that' using errcode = 'P0001';
  end if;
  if not v_self and not exists (
    select 1 from public.settlements where group_id = p_group and p_user in (from_user, to_user)
  ) and not exists (select 1 from public.conversions where group_id = p_group) then
    update public.expense_places p set user_id = null
    from public.expenses e
    where e.id = p.expense_id and e.group_id = p_group and p.user_id = p_user and e.paid_by <> p_user
    returning p.expense_id into v_expense;
    if v_expense is not null then
      perform private.split_places(v_expense);
    end if;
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

-- As before. Someone who leaves is also no longer one of a receipt's people, and if they paid,
-- the places still open close: nobody should come to owe a person who is gone.
create or replace function private.member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.receipts
    where group_id = new.group_id and paid_by = new.user_id and expense_id is null
  ) then
    raise exception 'Finish or delete the open receipts first: one of them was paid by this person'
      using errcode = 'P0001';
  end if;
  with gone as (
    delete from public.receipt_claims c
    using public.receipt_items i, public.receipts r
    where c.item_id = i.id and i.receipt_id = r.id and c.user_id = new.user_id
      and r.group_id = new.group_id and r.expense_id is null
    returning r.id
  )
  update public.receipts set version = version + 1 where id in (select id from gone);
  update public.receipts set people = nullif(array_remove(people, new.user_id), '{}'), version = version + 1
  where group_id = new.group_id and expense_id is null and new.user_id = any (people);
  delete from public.expense_places p using public.expenses e
  where e.id = p.expense_id and e.group_id = new.group_id and e.paid_by = new.user_id and p.user_id is null;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- A receipt's people
-- ---------------------------------------------------------------------------
-- Null when that is everyone. The group must be locked.
create function private.check_people(p_group uuid, p_people uuid[]) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_people uuid[];
begin
  if p_people is null then
    return null;
  end if;
  select array_agg(distinct id) into v_people from unnest(p_people) as person(id);
  if v_people is null then
    raise exception 'Choose at least one person' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_people) as person(id) where not exists (
      select 1 from public.group_members m
      where m.group_id = p_group and m.user_id = person.id and m.left_at is null
    )
  ) then
    raise exception 'Someone you chose is no longer in the group' using errcode = 'P0001';
  end if;
  return v_people;
end;
$$;
revoke execute on function private.check_people(uuid, uuid[]) from public;

-- Changes who can claim items; people taken out lose what they claimed.
create function public.set_receipt_people(p_receipt uuid, p_people uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_receipt public.receipts := private.lock_receipt(p_receipt);
  v_people uuid[] := private.check_people(v_receipt.group_id, p_people);
begin
  if v_receipt.expense_id is not null then
    raise exception 'This receipt is finished. Reopen it to change it.' using errcode = 'P0001';
  end if;
  update public.receipts set people = v_people, version = version + 1 where id = p_receipt;
  if v_people is not null then
    delete from public.receipt_claims c using public.receipt_items i
    where i.id = c.item_id and i.receipt_id = p_receipt and c.user_id <> all (v_people);
  end if;
end;
$$;

-- As before, with p_people for a new receipt. Editing leaves its people as they are.
drop function public.save_receipt(uuid, uuid, boolean, text, text, text, uuid, date, bigint, bigint, bigint,
  bigint, jsonb);
create function public.save_receipt(
  p_group uuid, p_id uuid, p_is_new boolean, p_title text, p_category text, p_currency text,
  p_paid_by uuid, p_spent_on date, p_service bigint, p_tax bigint, p_discount bigint,
  p_rounding bigint, p_items jsonb, p_people uuid[] default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_receipt public.receipts;
  v_group uuid := p_group;
  v_subtotal numeric;
  v_count int;
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  select coalesce(sum(i.amount), 0), count(*) into v_subtotal, v_count
  from jsonb_to_recordset(p_items) as i(amount bigint);
  if v_count = 0 or v_subtotal <= 0 then
    raise exception 'Add at least one item with a price' using errcode = 'P0001';
  end if;
  if v_count > 200 then
    raise exception 'A receipt can have up to 200 items' using errcode = 'P0001';
  end if;
  if p_discount > v_subtotal then
    raise exception 'The discount is more than the items cost' using errcode = 'P0001';
  end if;
  if v_subtotal + p_service + p_tax - p_discount + p_rounding not between 1 and 1000000000000 then
    raise exception 'Check the amounts: the total has to be more than zero' using errcode = 'P0001';
  end if;

  if p_is_new then
    -- A double submit waits here, then finds the receipt already saved.
    perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
    if exists (select 1 from public.receipts where id = p_id) then
      return;
    end if;
    if v_group is null then
      insert into public.groups (name, emoji, currency, join_code, kind)
      values (btrim(p_title), '🧾', p_currency, private.new_join_code(), 'receipt')
      returning id into v_group;
      insert into public.group_members (group_id, user_id, role) values (v_group, auth.uid(), 'owner');
    end if;
    perform private.lock_group(v_group);
    if p_group is not null and exists (
      select 1 from public.groups where id = p_group and kind <> 'group'
    ) then
      raise exception 'Start a new receipt instead of adding one here' using errcode = 'P0001';
    end if;
  else
    v_receipt := private.lock_receipt(p_id);
    v_group := v_receipt.group_id;
    if v_receipt.expense_id is not null then
      raise exception 'This receipt is finished. Reopen it to change it.' using errcode = 'P0001';
    end if;
  end if;

  if not exists (
    select 1 from public.group_members
    where group_id = v_group and user_id = p_paid_by and left_at is null
  ) then
    raise exception 'Whoever paid is no longer in the group' using errcode = 'P0001';
  end if;

  if p_is_new then
    insert into public.receipts
      (id, group_id, title, category, currency, paid_by, spent_on, service, tax, discount, rounding, people, created_by)
    values (p_id, v_group, btrim(p_title), p_category, p_currency, p_paid_by, p_spent_on,
      p_service, p_tax, p_discount, p_rounding, private.check_people(v_group, p_people), auth.uid());
  else
    update public.receipts set title = btrim(p_title), category = p_category, currency = p_currency,
      paid_by = p_paid_by, spent_on = p_spent_on, service = p_service, tax = p_tax,
      discount = p_discount, rounding = p_rounding, version = version + 1
    where id = p_id;
    update public.groups set name = btrim(p_title), currency = p_currency
    where id = v_group and kind = 'receipt';
    delete from public.receipt_items where receipt_id = p_id and id not in (
      select i.id from jsonb_to_recordset(p_items) as i(id uuid)
    );
  end if;

  insert into public.receipt_items as existing (id, receipt_id, position, name, quantity, amount)
  select (i.item ->> 'id')::uuid, p_id, i.place, btrim(i.item ->> 'name'),
    (i.item ->> 'quantity')::int, (i.item ->> 'amount')::bigint
  from jsonb_array_elements(p_items) with ordinality as i(item, place)
  on conflict (id) do update set position = excluded.position, name = excluded.name,
    quantity = excluded.quantity, amount = excluded.amount
  where existing.receipt_id = p_id;
end;
$$;

-- As before, and only for the receipt's people.
create or replace function public.claim_item(p_receipt uuid, p_item uuid, p_users uuid[], p_shares numeric)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_receipt public.receipts := private.lock_receipt(p_receipt);
begin
  if v_receipt.expense_id is not null then
    raise exception 'This receipt is finished. Reopen it to change it.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.receipt_items where id = p_item and receipt_id = p_receipt) then
    raise exception 'That item was removed from the receipt' using errcode = 'P0001';
  end if;
  if p_shares = 0 then
    delete from public.receipt_claims where item_id = p_item and user_id = any (p_users);
  else
    if exists (
      select 1 from unnest(p_users) as person(id) where not exists (
        select 1 from public.group_members m
        where m.group_id = v_receipt.group_id and m.user_id = person.id and m.left_at is null
      )
    ) then
      raise exception 'That person is not on this receipt' using errcode = 'P0001';
    end if;
    if v_receipt.people is not null and not p_users <@ v_receipt.people then
      raise exception 'That person is not on this receipt' using errcode = 'P0001';
    end if;
    insert into public.receipt_claims (item_id, user_id, shares)
    select p_item, person.id, p_shares from (select distinct unnest(p_users) as id) person
    on conflict (item_id, user_id) do update set shares = excluded.shares;
  end if;
  update public.receipts set version = version + 1 where id = p_receipt;
end;
$$;

-- ---------------------------------------------------------------------------
-- What someone holding a code may see before joining. For a receipt or an amount split on its own,
-- also who paid how much, and for an amount what they would pay; null if no place is open.
-- ---------------------------------------------------------------------------
drop function public.preview_group(text);
create function public.preview_group(p_code text)
returns table (id uuid, name text, emoji text, currency text, member_count int, already_member boolean,
  kind text, payer text, total bigint, share bigint)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, g.emoji, g.currency,
    (select count(*)::int from public.group_members x
     where x.group_id = g.id and x.left_at is null),
    private.is_member(g.id),
    g.kind,
    (select p.display_name from public.profiles p where p.id = coalesce(r.paid_by, e.paid_by)),
    coalesce(r.total, e.amount),
    e.share
  from public.groups g
  left join lateral (
    select x.paid_by, (x.service + x.tax - x.discount + x.rounding
      + (select sum(i.amount) from public.receipt_items i where i.receipt_id = x.id))::bigint as total
    from public.receipts x where x.group_id = g.id and g.kind = 'receipt' limit 1
  ) r on true
  left join lateral (
    select x.paid_by, x.amount, (
      select p.amount from public.expense_places p
      where p.expense_id = x.id and p.user_id is null order by p.place limit 1
    ) as share
    from public.expenses x where x.group_id = g.id and g.kind = 'expense' order by x.created_at limit 1
  ) e on true
  where g.join_code = upper(p_code) and auth.uid() is not null;
$$;

-- Signed-in users only, as in the first migration.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'save_open_expense', 'set_receipt_people', 'save_receipt', 'preview_group')
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
