-- Reading photos costs money, so besides 20 a day per person there is a limit for everyone together.
-- Otherwise someone with many accounts could run up the bill.
create index receipt_scans_created_idx on public.receipt_scans (created_at);

create or replace function public.start_receipt_scan() returns void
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
  -- One at a time, so scans started together cannot slip past the limit.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('receipt_scans'));
  if (select count(*) from public.receipt_scans where created_at >= now() - interval '1 day') >= 500 then
    raise exception 'Too many receipts have been scanned today. Type the items in, or try again later.'
      using errcode = 'P0001';
  end if;
  insert into public.receipt_scans (user_id) values (auth.uid());
end;
$$;
