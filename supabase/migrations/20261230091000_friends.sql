-- Friends, who can be put in a group without sending them its invite.
--
-- * Everyone has a friend code. Using someone's code makes both people friends at once: giving out
--   the code is the consent, as with a group's invite.
-- * Codes are kept out of profiles, because group-mates can read those.
-- * Clients cannot read these tables. Everything goes through the functions below.

create table public.friend_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null unique
);

-- One row per pair, with the smaller id first.
create table public.friendships (
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
create index friendships_user_b_idx on public.friendships (user_b);

alter table public.friend_codes enable row level security;
alter table public.friendships enable row level security;
revoke all on public.friend_codes, public.friendships from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------
create function private.is_friend(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships
    where user_a = least(p_user, auth.uid()) and user_b = greatest(p_user, auth.uid())
  );
$$;

-- Puts friends of the caller in a group. The caller must have been checked and the group locked.
create function private.add_friends(p_group uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from unnest(p_users) as u(id) where not coalesce(private.is_friend(u.id), false)) then
    raise exception 'You can only add people from your friends list' using errcode = 'P0001';
  end if;
  insert into public.group_members as m (group_id, user_id)
  select distinct p_group, u.id from unnest(p_users) as u(id)
  on conflict (group_id, user_id) do update set left_at = null, role = 'member', joined_at = now()
    where m.left_at is not null;
  if (select count(*) from public.group_members where group_id = p_group and left_at is null) > 100 then
    raise exception 'A group can have up to 100 people' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function private.is_friend(uuid) from public;
revoke execute on function private.add_friends(uuid, uuid[]) from public;

-- ---------------------------------------------------------------------------
-- Friend codes
-- ---------------------------------------------------------------------------
-- The caller's code, made the first time it is asked for.
create function public.my_friend_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  insert into public.friend_codes (user_id, code) values (auth.uid(), private.new_join_code())
  on conflict (user_id) do nothing;
  select code into v_code from public.friend_codes where user_id = auth.uid();
  return v_code;
end;
$$;

create function public.rotate_friend_code() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  insert into public.friend_codes (user_id, code) values (auth.uid(), private.new_join_code())
  on conflict (user_id) do update set code = excluded.code;
end;
$$;

-- What someone holding a code may see before adding its owner.
create function public.preview_friend(p_code text)
returns table (display_name text, is_me boolean, already_friend boolean)
language sql stable security definer set search_path = '' as $$
  select coalesce(p.display_name, 'Someone'), p.id = auth.uid(), private.is_friend(p.id)
  from public.friend_codes c
  join public.profiles p on p.id = c.user_id
  where c.code = upper(p_code) and auth.uid() is not null;
$$;

-- ---------------------------------------------------------------------------
-- Friends
-- ---------------------------------------------------------------------------
create function public.my_friends()
returns table (user_id uuid, display_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(p.display_name, 'Someone')
  from public.friendships f
  join public.profiles p on p.id = case when f.user_a = auth.uid() then f.user_b else f.user_a end
  where auth.uid() in (f.user_a, f.user_b)
  order by lower(p.display_name), p.id;
$$;

create function public.add_friend(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  if auth.uid() is null then
    raise exception 'Please sign in' using errcode = 'P0001';
  end if;
  select user_id into v_user from public.friend_codes where code = upper(p_code);
  if v_user is null then
    raise exception 'That code does not match anyone. Ask for a new one.' using errcode = 'P0001';
  end if;
  if v_user = auth.uid() then
    raise exception 'That is your own code' using errcode = 'P0001';
  end if;
  insert into public.friendships (user_a, user_b)
  values (least(v_user, auth.uid()), greatest(v_user, auth.uid()))
  on conflict do nothing;
end;
$$;

-- Ends it for both. Groups they share stay as they are.
create function public.remove_friend(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.friendships
  where user_a = least(p_user, auth.uid()) and user_b = greatest(p_user, auth.uid())
    and auth.uid() is not null;
$$;

-- ---------------------------------------------------------------------------
-- Friends in groups
-- ---------------------------------------------------------------------------
-- Any member can do this, as any member can already pass on the invite.
create function public.add_friends_to_group(p_group uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_group(p_group);
  perform private.add_friends(p_group, p_users);
end;
$$;

-- Takes friends too, so a group and its people are saved together.
drop function public.create_group(text, text, text);
create function public.create_group(
  p_name text, p_emoji text, p_currency text, p_friends uuid[] default '{}'
) returns uuid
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
  perform private.add_friends(v_id, p_friends);
  return v_id;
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
      'my_friend_code', 'rotate_friend_code', 'preview_friend', 'my_friends', 'add_friend',
      'remove_friend', 'add_friends_to_group', 'create_group')
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
