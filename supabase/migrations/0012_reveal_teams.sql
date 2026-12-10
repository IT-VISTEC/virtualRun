-- VISTEC Virtual Run — reveal TEAM distances on their own (individual and group km stay hidden).
-- app_settings.reveal_teams: when true, leaderboard_teams returns total_km to everyone.
--
-- While individual distances are hidden (reveal_distances = false), team km:
--   * count runs up to yesterday only (Bangkok), for everyone including admins, so the number
--     moves once a day and runners and admins see the same figure;
--   * are rounded to whole km, so a single approved/edited run is hard to read off a change;
--   * are hidden ('–') for a team with fewer than 3 registered members, whose total would
--     reveal one person's km.
-- reveal_distances (0005) still reveals everything exactly, teams included.
-- Note: moving a runner to another team while reveal_teams is on shifts their km between teams.
-- Run once in the Supabase SQL editor (safe to re-run). Requires 0005.

alter table public.app_settings add column if not exists reveal_teams boolean not null default false;

create or replace function public.leaderboard_teams()
returns table (rank bigint, team text, member_count bigint, is_mine boolean, total_km numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select * from public.app_settings where id = 1),
  teams(code) as (values ('MSE'), ('ESE'), ('BSE'), ('IST'), ('STAFF')),
  -- Same rule for ranking and for the number shown: today's runs join after midnight until full reveal.
  k as (
    select r.user_id, sum(r.distance_km) as km
    from public.runs r, s
    where r.status = 'counted' and r.ran_on between s.event_start and s.event_end
      and (s.reveal_distances or r.ran_on < public.bkk_today())
    group by r.user_id
  ),
  t as (
    select tm.code, count(p.id) as n, coalesce(sum(k.km), 0) as km
    from teams tm
    left join public.profiles p on p.team = tm.code and p.registered_at is not null
    left join k on k.user_id = p.id
    group by tm.code
  )
  select rank() over (order by t.km desc), t.code, t.n,
         coalesce(t.code = (select p.team from public.profiles p where p.id = auth.uid()), false),
         case
           when (select reveal_distances from s) or public.is_admin() then t.km
           when (select reveal_teams from s) and t.n >= 3 then round(t.km)
         end
  from t
  where auth.uid() is not null
  order by t.km desc, t.code;
$$;

create or replace function public.admin_set_reveal_teams(p_reveal boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare old boolean;
begin
  perform public.assert_admin();
  select s.reveal_teams into old from public.app_settings s where s.id = 1;
  update public.app_settings s set reveal_teams = coalesce(p_reveal, false) where s.id = 1;
  perform public.audit('settings.reveal_teams', null,
    jsonb_build_object('reveal_teams', old), jsonb_build_object('reveal_teams', coalesce(p_reveal, false)));
end;
$$;
revoke execute on function public.admin_set_reveal_teams(boolean) from public, anon;
grant execute on function public.admin_set_reveal_teams(boolean) to authenticated;

notify pgrst, 'reload schema';
