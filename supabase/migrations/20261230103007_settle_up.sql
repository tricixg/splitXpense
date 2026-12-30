-- Settling several debts at once, and paying a debt in another currency.
--
-- * `amount` and `currency` stay the debt that was cleared, so balances work as before.
-- * When the money was handed over in another currency, paid_amount, paid_currency and paid_rate
--   say what was paid: 1 unit of currency = paid_rate units of paid_currency. Only the two people
--   are affected, unlike a conversion, which moves everyone's balance.

alter table public.settlements
  add column paid_amount bigint check (paid_amount > 0 and paid_amount <= 1000000000000),
  add column paid_currency text check (paid_currency ~ '^[A-Z]{3}$' and paid_currency <> currency),
  add column paid_rate numeric check (paid_rate > 0),
  add constraint settlements_paid_check check (num_nonnulls(paid_amount, paid_currency, paid_rate) in (0, 3));

-- p_payments: [{"id": uuid, "from": uuid, "to": uuid, "amount": int, "currency": text,
--   "paid_amount": int|null, "paid_currency": text|null, "paid_rate": number|null}, ...]
-- All are saved or none. The client picks the ids, so submitting twice saves them once.
create function public.record_settlements(p_group uuid, p_payments jsonb, p_paid_on date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_group(p_group);
  if p_payments is null or jsonb_typeof(p_payments) <> 'array'
    or jsonb_array_length(p_payments) not between 1 and 100 then
    raise exception 'Tick at least one payment' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_payments) as p("from" uuid, "to" uuid) where p."from" = p."to"
  ) then
    raise exception 'Choose two different people' using errcode = 'P0001';
  end if;
  -- People who left may still settle an old balance, so any past member is allowed here.
  insert into public.settlements (id, group_id, from_user, to_user, amount, currency,
    paid_amount, paid_currency, paid_rate, paid_on, created_by)
  select p.id, p_group, p."from", p."to", p.amount, p.currency,
    p.paid_amount, p.paid_currency, p.paid_rate, p_paid_on, auth.uid()
  from jsonb_to_recordset(p_payments) as p(id uuid, "from" uuid, "to" uuid, amount bigint, currency text,
    paid_amount bigint, paid_currency text, paid_rate numeric)
  on conflict (id) do nothing;
end;
$$;

revoke execute on function public.record_settlements(uuid, jsonb, date) from public, anon;
grant execute on function public.record_settlements(uuid, jsonb, date) to authenticated;
