-- VISTEC Virtual Run — cut leaderboard egress.
-- Avatars made from a chibi preset are stored as ~20 KB data: URLs. leaderboard_individual sent
-- every runner's picture on every load (~2 MB per view). Now, for a chibi avatar it sends only the
-- preset id + background colour; the app draws /avatars/chibi-N.png (served by GitHub Pages).
-- avatar_url is still sent for avatars that are not a preset (uploaded photos).
--
-- profiles.avatar_bg is filled in by the app from each runner's own picture the next time they
-- open it; until then the leaderboard shows the default background behind their chibi.
-- Deploy the app version that understands avatar_chibi BEFORE running this.
-- Run once in the Supabase SQL editor (safe to re-run). Requires 0005, 0006.

alter table public.profiles add column if not exists avatar_bg text;
do $$ begin
  alter table public.profiles add constraint profiles_avatar_bg_hex check (avatar_bg is null or avatar_bg ~ '^#[0-9a-f]{6}$');
exception when duplicate_object then null; end $$;

-- Return type changes (two new columns), so drop and recreate.
drop function if exists public.leaderboard_individual();
create function public.leaderboard_individual()
returns table (rank bigint, user_id uuid, display_name text, avatar_url text, team text, is_me boolean,
               total_km numeric, avatar_chibi text, avatar_bg text)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select p.id, p.display_name, p.avatar_url, p.avatar_chibi, p.avatar_bg, p.team, coalesce(k.km, 0) as km
    from public.profiles p
    left join public.ranked_km_by_user() k on k.user_id = p.id
    where p.registered_at is not null
  )
  select rank() over (order by t.km desc), t.id, t.display_name,
         case when t.avatar_chibi is null then t.avatar_url end,
         t.team, t.id = auth.uid(),
         case when public.can_see_distances() then t.km end,
         t.avatar_chibi, t.avatar_bg
  from t
  where auth.uid() is not null
  order by t.km desc, t.display_name;
$$;
revoke execute on function public.leaderboard_individual() from public, anon;
grant execute on function public.leaderboard_individual() to authenticated;

notify pgrst, 'reload schema';
