-- VISTEC Virtual Run — fill profiles.avatar_bg for everyone (from 0013) in one go.
-- When an admin opens the Admin page, the app asks for the chibi avatars that still have no
-- background colour, reads the colour from each picture in the browser, and saves them all.
-- One-off cost: the pictures are downloaded once (~2 MB). Afterwards the leaderboard stays light.
-- Run once in the Supabase SQL editor (safe to re-run). Requires 0013.

create or replace function public.admin_avatar_bg_todo()
returns table (id uuid, avatar_url text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
    select p.id, p.avatar_url from public.profiles p
    where p.avatar_chibi is not null and p.avatar_bg is null and p.avatar_url like 'data:%';
end;
$$;

-- p_items: [{"id": "<uuid>", "bg": "#rrggbb"}, ...]. Invalid entries are skipped. Returns rows updated.
create or replace function public.admin_set_avatar_bgs(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  perform public.assert_admin();
  update public.profiles p set avatar_bg = lower(x.bg)
  from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as x(id uuid, bg text)
  where p.id = x.id and lower(x.bg) ~ '^#[0-9a-f]{6}$';
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.admin_avatar_bg_todo() from public, anon;
revoke execute on function public.admin_set_avatar_bgs(jsonb) from public, anon;
grant execute on function public.admin_avatar_bg_todo() to authenticated;
grant execute on function public.admin_set_avatar_bgs(jsonb) to authenticated;

notify pgrst, 'reload schema';
