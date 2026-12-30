-- Receipts that people claim items on.
--
-- * A receipt always belongs to a group. One that is split on its own gets a small group of its
--   own (groups.kind = 'receipt'), so its join code, members, balances and payments work the same.
-- * While a receipt is open, anyone in the group can claim items. Finishing it saves an ordinary
--   expense with everyone's share. Deleting that expense opens the receipt again.
-- * receipts.version goes up with every change, so a receipt can only be finished with shares that
--   were worked out from its current claims.

alter table public.groups add column kind text not null default 'group'
  check (kind in ('group', 'receipt'));

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.receipts (
  id uuid primary key,
  group_id uuid not null references public.groups (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  category text not null default 'food' check (char_length(category) between 1 and 40),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  paid_by uuid not null references public.profiles (id),
  spent_on date not null,
  -- Charges on the whole receipt, shared in proportion to what each person had.
  service bigint not null default 0 check (service between 0 and 1000000000000),
  tax bigint not null default 0 check (tax between 0 and 1000000000000),
  discount bigint not null default 0 check (discount between 0 and 1000000000000),
  rounding bigint not null default 0 check (rounding between -1000000000000 and 1000000000000),
  version int not null default 1,
  -- Set once finished.
  expense_id uuid unique references public.expenses (id) on delete set null,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index receipts_group_idx on public.receipts (group_id, created_at desc, id);

create table public.receipt_items (
  id uuid primary key,
  receipt_id uuid not null references public.receipts (id) on delete cascade,
  position int not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  quantity int not null check (quantity between 1 and 999),
  -- The price of the whole line, not of one.
  amount bigint not null check (amount between 0 and 1000000000000)
);
create index receipt_items_receipt_idx on public.receipt_items (receipt_id, position);

-- How many of the item someone had: 1, 2, or part of one such as 0.5. If the claims come to more
-- than the quantity, the item is shared in proportion to them.
create table public.receipt_claims (
  item_id uuid not null references public.receipt_items (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  shares numeric(8, 4) not null check (shares > 0 and shares <= 999),
  primary key (item_id, user_id)
);
create index receipt_claims_user_idx on public.receipt_claims (user_id);

-- One row per photo read, to limit how many each person can have read a day.
create table public.receipt_scans (
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index receipt_scans_user_idx on public.receipt_scans (user_id, created_at);

-- ---------------------------------------------------------------------------
-- Row level security: read-only access for members, as for everything else
-- ---------------------------------------------------------------------------
create function private.can_read_receipt(p_receipt uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.receipts r where r.id = p_receipt and private.is_member(r.group_id)
  );
$$;
create function private.can_read_receipt_item(p_item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.receipt_items i where i.id = p_item and private.can_read_receipt(i.receipt_id)
  );
$$;

alter table public.receipts enable row level security;
alter table public.receipt_items enable row level security;
alter table public.receipt_claims enable row level security;
alter table public.receipt_scans enable row level security;
revoke all on public.receipts, public.receipt_items, public.receipt_claims, public.receipt_scans
  from anon, authenticated;
grant select on public.receipts, public.receipt_items, public.receipt_claims to authenticated;
create policy "members read receipts" on public.receipts for select to authenticated
  using (private.is_member(group_id));
create policy "members read receipt items" on public.receipt_items for select to authenticated
  using (private.can_read_receipt(receipt_id));
create policy "members read receipt claims" on public.receipt_claims for select to authenticated
  using (private.can_read_receipt_item(item_id));

-- ---------------------------------------------------------------------------
-- Reads: the same as before, plus what kind of group it is and how many receipts are open
-- ---------------------------------------------------------------------------
drop function public.my_groups();
create function public.my_groups()
returns table (id uuid, name text, emoji text, currency text, member_count int, net bigint, nets jsonb, kind text, open_receipts int)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, g.emoji, g.currency,
    (select count(*)::int from public.group_members x
     where x.group_id = g.id and x.left_at is null),
    private.net_balance(g.id, m.user_id),
    private.balance_map(g.id, m.user_id),
    g.kind,
    (select count(*)::int from public.receipts r where r.group_id = g.id and r.expense_id is null)
  from public.group_members m
  join public.groups g on g.id = m.group_id
  where m.user_id = auth.uid() and m.left_at is null
  order by g.created_at desc, g.id;
$$;

drop function public.preview_group(text);
create function public.preview_group(p_code text)
returns table (id uuid, name text, emoji text, currency text, member_count int, already_member boolean, kind text)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, g.emoji, g.currency,
    (select count(*)::int from public.group_members x
     where x.group_id = g.id and x.left_at is null),
    private.is_member(g.id),
    g.kind
  from public.groups g
  where g.join_code = upper(p_code) and auth.uid() is not null;
$$;

-- ---------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------
-- Locks the receipt's group, checks membership and returns the receipt as it is after locking.
create function private.lock_receipt(p_receipt uuid) returns public.receipts
language plpgsql security definer set search_path = '' as $$
declare
  v_receipt public.receipts;
  v_group uuid;
begin
  select group_id into v_group from public.receipts where id = p_receipt;
  if v_group is null or not private.is_member(v_group) then
    raise exception 'This receipt was deleted, or you are not part of it' using errcode = 'P0001';
  end if;
  perform private.lock_group(v_group);
  select * into v_receipt from public.receipts where id = p_receipt;
  if v_receipt.id is null then
    raise exception 'This receipt was deleted, or you are not part of it' using errcode = 'P0001';
  end if;
  return v_receipt;
end;
$$;
revoke execute on function private.lock_receipt(uuid) from public;

-- Adds or edits a receipt. A new one without a group gets a group of its own.
-- p_items: [{"id": uuid, "name": text, "quantity": int, "amount": int}, ...] in receipt order.
-- Items keep their claims as long as they keep their id.
create function public.save_receipt(
  p_group uuid, p_id uuid, p_is_new boolean, p_title text, p_category text, p_currency text,
  p_paid_by uuid, p_spent_on date, p_service bigint, p_tax bigint, p_discount bigint,
  p_rounding bigint, p_items jsonb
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
      select 1 from public.groups where id = p_group and kind = 'receipt'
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
      (id, group_id, title, category, currency, paid_by, spent_on, service, tax, discount, rounding, created_by)
    values (p_id, v_group, btrim(p_title), p_category, p_currency, p_paid_by, p_spent_on,
      p_service, p_tax, p_discount, p_rounding, auth.uid());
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

-- Sets how much of an item each of these people had; 0 takes their claim away. Members can do
-- this for each other, for when someone's phone is flat.
create function public.claim_item(p_receipt uuid, p_item uuid, p_users uuid[], p_shares numeric)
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
    insert into public.receipt_claims (item_id, user_id, shares)
    select p_item, person.id, p_shares from (select distinct unnest(p_users) as id) person
    on conflict (item_id, user_id) do update set shares = excluded.shares;
  end if;
  update public.receipts set version = version + 1 where id = p_receipt;
end;
$$;

-- Saves the receipt as an expense. p_splits as in save_expense, worked out from version p_version.
create function public.finish_receipt(p_receipt uuid, p_version int, p_splits jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_receipt public.receipts := private.lock_receipt(p_receipt);
  v_expense uuid := gen_random_uuid();
  v_subtotal bigint;
begin
  if v_receipt.expense_id is not null then
    return; -- finished by an earlier submit, or by someone else just now
  end if;
  if v_receipt.version <> p_version then
    raise exception 'Someone just changed this receipt. Check the shares and try again.' using errcode = 'P0001';
  end if;
  select sum(amount) into v_subtotal from public.receipt_items where receipt_id = p_receipt;
  -- Checks that the shares add up and that everyone is still in the group.
  perform public.save_expense(v_receipt.group_id, v_expense, true, v_receipt.title, v_receipt.category,
    v_subtotal + v_receipt.service + v_receipt.tax - v_receipt.discount + v_receipt.rounding,
    v_receipt.currency, v_receipt.paid_by, 'exact', v_receipt.spent_on, p_splits);
  update public.receipts set expense_id = v_expense, version = version + 1 where id = p_receipt;
end;
$$;

create function public.reopen_receipt(p_receipt uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_receipt public.receipts := private.lock_receipt(p_receipt);
begin
  delete from public.expenses where id = v_receipt.expense_id;
end;
$$;

-- Deletes a receipt and its expense. A receipt on its own goes with its group: owner only.
create function public.delete_receipt(p_receipt uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_receipt public.receipts := private.lock_receipt(p_receipt);
begin
  if exists (select 1 from public.groups where id = v_receipt.group_id and kind = 'receipt') then
    perform public.delete_group(v_receipt.group_id);
  else
    delete from public.expenses where id = v_receipt.expense_id;
    delete from public.receipts where id = p_receipt;
  end if;
end;
$$;

-- Someone who leaves takes their claims on open receipts with them, and can't leave while an
-- open receipt says they paid.
create function private.member_left() returns trigger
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
  return null;
end;
$$;
revoke execute on function private.member_left() from public;
create trigger on_member_left after update of left_at on public.group_members
  for each row when (old.left_at is null and new.left_at is not null)
  execute function private.member_left();

-- Reading a photo costs money, so each person gets 20 a day.
create function public.start_receipt_scan() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  delete from public.receipt_scans where user_id = auth.uid() and created_at < now() - interval '1 day';
  if (select count(*) from public.receipt_scans where user_id = auth.uid()) >= 20 then
    raise exception 'You have scanned 20 receipts today. Type the items in, or try again tomorrow.'
      using errcode = 'P0001';
  end if;
  insert into public.receipt_scans (user_id) values (auth.uid());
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
      'my_groups', 'preview_group', 'save_receipt', 'claim_item', 'finish_receipt',
      'reopen_receipt', 'delete_receipt', 'start_receipt_scan')
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
