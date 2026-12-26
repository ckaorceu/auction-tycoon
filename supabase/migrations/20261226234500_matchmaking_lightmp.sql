-- ============================================================
-- 拍卖大亨：公共快速匹配队列 + 轻联机挑战排行榜（依赖第一份 multiplayer 迁移先执行）
-- ============================================================

-- ---------------- 1. 匹配队列表与原子 RPC ----------------

create table if not exists public.mp_match_queue (
  uid uuid primary key,
  venue text not null check (venue in ('mass', 'nouveau', 'tycoon')),
  nickname text not null,
  status text not null default 'queued' check (status in ('queued', 'matching', 'matched')),
  room_id uuid,
  claim_token uuid,
  queued_at bigint not null,
  updated_at bigint not null
);

create index if not exists mp_match_queue_claim_idx on public.mp_match_queue (venue, status, queued_at);

alter table public.mp_match_queue enable row level security;
alter table public.mp_match_queue force row level security;
revoke all on public.mp_match_queue from public, anon, authenticated;
-- 队列不授予任何客户端直读/直写权限，一律由 Edge Function（service_role）操作。

create or replace function public.mp_queue_claim(
  p_venue text,
  p_max_count integer,
  p_now_ms bigint,
  p_max_wait_ms bigint,
  p_group_ms bigint,
  p_claim_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cnt integer;
  v_min bigint;
  v_rows jsonb;
begin
  -- 清理超过 30 秒未完成建房写入的孤儿认领
  update public.mp_match_queue
  set status = 'queued', claim_token = null, updated_at = p_now_ms
  where status = 'matching' and (p_now_ms - updated_at) > 30000;

  -- 锁定该场次最早的一批排队行（SKIP LOCKED 保证并发匹配调用互不抢同一批人）
  select count(*), min(q.queued_at)
    into v_cnt, v_min
  from (
    select uid, queued_at from public.mp_match_queue
    where venue = p_venue and status = 'queued'
    order by queued_at asc
    limit p_max_count
    for update skip locked
  ) q;

  if coalesce(v_cnt, 0) = 0 then
    return '[]'::jsonb;
  end if;

  -- 成团条件：满员（4人）立即开；≥2 人等满 group_ms 成团；不足 2 人尾批等满 max_wait_ms 兜底 AI 补位
  if not (v_cnt >= p_max_count or (v_cnt >= 2 and (p_now_ms - v_min) >= p_group_ms) or (p_now_ms - v_min) >= p_max_wait_ms) then
    return '[]'::jsonb;
  end if;

  update public.mp_match_queue q
  set status = 'matching', claim_token = p_claim_token, updated_at = p_now_ms
  from (
    select uid from public.mp_match_queue
    where venue = p_venue and status = 'queued'
    order by queued_at asc
    limit p_max_count
    for update skip locked
  ) t
  where q.uid = t.uid and q.status = 'queued';

  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb)
    into v_rows
  from public.mp_match_queue q
  where q.claim_token = p_claim_token and q.status = 'matching';

  return v_rows;
end;
$$;

create or replace function public.mp_queue_bind_room(p_uids uuid[], p_claim_token uuid, p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.mp_match_queue
  set status = 'matched', room_id = p_room_id, claim_token = null
  where uid = any(p_uids) and claim_token = p_claim_token;
end;
$$;

create or replace function public.mp_queue_release_claim(p_uids uuid[], p_claim_token uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.mp_match_queue
  set status = 'queued', claim_token = null
  where uid = any(p_uids) and claim_token = p_claim_token;
end;
$$;

-- ---------------- 2. 轻联机挑战与排行榜 ----------------

create table if not exists public.mp_challenges (
  id text primary key,
  code text not null unique,
  kind text not null check (kind in ('custom', 'daily')),
  venue text not null check (venue in ('mass', 'nouveau', 'tycoon')),
  seed bigint not null,
  created_by text not null,
  created_at bigint not null
);

create table if not exists public.mp_challenge_scores (
  challenge_id text not null references public.mp_challenges(id) on delete cascade,
  user_uid uuid not null,
  nickname text not null,
  net bigint not null,
  price_paid bigint not null,
  box_value bigint not null,
  winner boolean not null,
  decision_count integer not null,
  updated_at bigint not null,
  primary key (challenge_id, user_uid)
);

create index if not exists mp_challenge_scores_board_idx on public.mp_challenge_scores (challenge_id, net desc);

alter table public.mp_challenges enable row level security;
alter table public.mp_challenge_scores enable row level security;

revoke all on public.mp_challenges from public, anon, authenticated;
revoke all on public.mp_challenge_scores from public, anon, authenticated;

-- 允许正式登录用户直接读取公开挑战信息与排行榜（成绩表零写权限！）
grant select on public.mp_challenges to authenticated;
grant select on public.mp_challenge_scores to authenticated;

drop policy if exists mp_challenges_select_auth on public.mp_challenges;
create policy mp_challenges_select_auth on public.mp_challenges
  for select to authenticated using (true);

drop policy if exists mp_scores_select_auth on public.mp_challenge_scores;
create policy mp_scores_select_auth on public.mp_challenge_scores
  for select to authenticated using (true);

-- 成绩唯一写入入口：仅 service_role 可调（由 Edge Function 重放校验通过后调用）
create or replace function public.mp_record_challenge_score(
  p_challenge_id text,
  p_uid uuid,
  p_nickname text,
  p_net bigint,
  p_price_paid bigint,
  p_box_value bigint,
  p_winner boolean,
  p_decisions integer,
  p_now_ms bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_returned_net bigint;
  v_best_net bigint;
  v_is_new_best boolean;
begin
  with ins as (
    insert into public.mp_challenge_scores (
      challenge_id, user_uid, nickname, net, price_paid, box_value, winner, decision_count, updated_at
    ) values (
      p_challenge_id, p_uid, left(p_nickname, 12), p_net, p_price_paid, p_box_value, p_winner, p_decisions, p_now_ms
    )
    on conflict (challenge_id, user_uid) do update
      set nickname = excluded.nickname,
          net = excluded.net,
          price_paid = excluded.price_paid,
          box_value = excluded.box_value,
          winner = excluded.winner,
          decision_count = excluded.decision_count,
          updated_at = excluded.updated_at
      where public.mp_challenge_scores.net < excluded.net
    returning net
  )
  select net into v_returned_net from ins;

  if v_returned_net is not null then
    v_best_net := v_returned_net;
    v_is_new_best := true;
  else
    select s.net into v_best_net
    from public.mp_challenge_scores s
    where s.challenge_id = p_challenge_id and s.user_uid = p_uid;
    v_is_new_best := false;
  end if;

  return jsonb_build_object('bestNet', v_best_net, 'isNewBest', v_is_new_best);
end;
$$;

revoke execute on function public.mp_queue_claim(text, integer, bigint, bigint, bigint, uuid) from public, anon, authenticated;
revoke execute on function public.mp_queue_bind_room(uuid[], uuid, uuid) from public, anon, authenticated;
revoke execute on function public.mp_queue_release_claim(uuid[], uuid) from public, anon, authenticated;
revoke execute on function public.mp_record_challenge_score(text, uuid, text, bigint, bigint, bigint, boolean, integer, bigint) from public, anon, authenticated;

grant execute on function public.mp_queue_claim(text, integer, bigint, bigint, bigint, uuid) to service_role;
grant execute on function public.mp_queue_bind_room(uuid[], uuid, uuid) to service_role;
grant execute on function public.mp_queue_release_claim(uuid[], uuid) to service_role;
grant execute on function public.mp_record_challenge_score(text, uuid, text, bigint, bigint, bigint, boolean, integer, bigint) to service_role;
