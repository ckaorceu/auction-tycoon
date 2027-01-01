-- 精确排行榜：无论成绩表多大，都只返回前 50 条展示数据，同时由数据库计算全量名次与人数。
create or replace function public.mp_challenge_leaderboard(
  p_challenge_id text,
  p_uid uuid
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with mine as (
    select s.net, s.updated_at
    from public.mp_challenge_scores s
    where s.challenge_id = p_challenge_id
      and s.user_uid = p_uid
    limit 1
  ),
  ranked as (
    select case
      when exists (select 1 from mine) then
        1 + (
          select count(*)::integer
          from public.mp_challenge_scores s
          cross join mine m
          where s.challenge_id = p_challenge_id
            and (
              s.net > m.net
              or (s.net = m.net and s.updated_at < m.updated_at)
              or (s.net = m.net and s.updated_at = m.updated_at and s.user_uid < p_uid)
            )
        )
      else null
    end as my_rank
  ),
  top_rows as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'challengeId', t.challenge_id,
          'uid', t.user_uid,
          'nickname', t.nickname,
          'net', t.net,
          'pricePaid', t.price_paid,
          'boxValue', t.box_value,
          'winner', t.winner,
          'decisionCount', t.decision_count,
          'updatedAt', t.updated_at
        )
        order by t.net desc, t.updated_at asc, t.user_uid asc
      ),
      '[]'::jsonb
    ) as rows
    from (
      select *
      from public.mp_challenge_scores
      where challenge_id = p_challenge_id
      order by net desc, updated_at asc, user_uid asc
      limit 50
    ) t
  ),
  summary as (
    select count(*)::integer as total_count
    from public.mp_challenge_scores
    where challenge_id = p_challenge_id
  )
  select jsonb_build_object(
    'rows', top_rows.rows,
    'totalCount', summary.total_count,
    'myBestNet', (select net from mine),
    'myRank', (select my_rank from ranked)
  )
  from top_rows, summary;
$$;

revoke execute on function public.mp_challenge_leaderboard(text, uuid) from public, anon, authenticated;
grant execute on function public.mp_challenge_leaderboard(text, uuid) to service_role;
