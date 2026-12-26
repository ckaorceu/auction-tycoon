-- ============================================================
-- 拍卖大亨：多人实时联机数据库迁移（mp_* 前缀，与任何单机/其他项目表零冲突）
-- 安全模型：
--  1) mp_room_secrets 存放全量盲盒真值与私线索，客户端（anon/authenticated）零 SELECT 权限；
--  2) 所有写入都经过 SECURITY DEFINER 且仅授权给 service_role 的 RPC（由 Edge Function 调用）；
--  3) 客户端只允许 Realtime 订阅 mp_rooms 公开元数据（版本号、状态、公开座位信息）；
--  4) 进入对局需 Supabase Auth 正式账号 JWT（Edge Function 内拒绝 is_anonymous）。
-- ============================================================

create table if not exists public.mp_rooms (
  id uuid primary key,
  code text not null unique check (char_length(code) = 6),
  venue text not null check (venue in ('mass', 'nouveau', 'tycoon')),
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'settled', 'closed')),
  phase text not null default 'MATCH',
  host_uid uuid not null,
  version bigint not null default 0,
  seats_public jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mp_rooms_updated_idx on public.mp_rooms (updated_at desc);

create table if not exists public.mp_room_secrets (
  room_id uuid primary key references public.mp_rooms(id) on delete cascade,
  version bigint not null default 0,
  doc jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.mp_room_members (
  room_id uuid not null references public.mp_rooms(id) on delete cascade,
  user_uid uuid not null,
  seat integer not null check (seat between 1 and 4),
  primary key (room_id, user_uid),
  unique (room_id, seat)
);

create index if not exists mp_room_members_uid_idx on public.mp_room_members (user_uid);

-- ---------------- RLS 与最小权限 ----------------

alter table public.mp_rooms enable row level security;
alter table public.mp_room_secrets enable row level security;
alter table public.mp_room_members enable row level security;

-- 强制表所有者也受 RLS 约束（service_role 自带 BYPASSRLS，Edge Function 不受影响）
alter table public.mp_rooms force row level security;
alter table public.mp_room_secrets force row level security;
alter table public.mp_room_members force row level security;

revoke all on public.mp_rooms from public, anon, authenticated;
revoke all on public.mp_room_secrets from public, anon, authenticated;
revoke all on public.mp_room_members from public, anon, authenticated;

grant select on public.mp_rooms to authenticated;
grant select on public.mp_room_members to authenticated;

drop policy if exists mp_rooms_select_members on public.mp_rooms;
create policy mp_rooms_select_members on public.mp_rooms
  for select to authenticated
  using (
    exists (
      select 1 from public.mp_room_members m
      where m.room_id = mp_rooms.id and m.user_uid = auth.uid()
    )
  );

drop policy if exists mp_members_select_own on public.mp_room_members;
create policy mp_members_select_own on public.mp_room_members
  for select to authenticated
  using (user_uid = auth.uid());

-- mp_room_secrets 不授予任何 select 权限，也不建任何客户端 policy：彻底隔离真值。

-- ---------------- service_role 专用事务 RPC ----------------

create or replace function public.mp_create_room_tx(p_doc jsonb, p_meta jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := (p_meta->>'id')::uuid;
  v_seats jsonb := coalesce(p_meta->'seats_public', '[]'::jsonb);
begin
  insert into public.mp_rooms (id, code, venue, status, phase, host_uid, version, seats_public)
  values (
    v_id,
    p_meta->>'code',
    p_meta->>'venue',
    coalesce(p_meta->>'status', 'waiting'),
    coalesce(p_meta->>'phase', 'MATCH'),
    (p_meta->>'host_uid')::uuid,
    0,
    v_seats
  );
  insert into public.mp_room_secrets (room_id, version, doc)
  values (v_id, 0, jsonb_set(p_doc, '{version}', '0'::jsonb));

  insert into public.mp_room_members (room_id, user_uid, seat)
  select v_id, (s->>'uid')::uuid, (s->>'seat')::integer
  from jsonb_array_elements(p_doc->'seats') s
  where s->>'uid' is not null;

  return v_id;
end;
$$;

create or replace function public.mp_commit_room_state(p_room_id uuid, p_expected_version bigint, p_doc jsonb, p_meta jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next bigint := p_expected_version + 1;
begin
  update public.mp_room_secrets
  set doc = jsonb_set(p_doc, '{version}', to_jsonb(v_next)),
      version = v_next,
      updated_at = now()
  where room_id = p_room_id and version = p_expected_version;

  if not found then
    return -1;
  end if;

  update public.mp_rooms
  set code = coalesce(p_meta->>'code', code),
      venue = coalesce(p_meta->>'venue', venue),
      status = coalesce(p_meta->>'status', status),
      phase = coalesce(p_meta->>'phase', phase),
      host_uid = coalesce((p_meta->>'host_uid')::uuid, host_uid),
      version = v_next,
      seats_public = coalesce(p_meta->'seats_public', seats_public),
      updated_at = now()
  where id = p_room_id;

  delete from public.mp_room_members where room_id = p_room_id;
  insert into public.mp_room_members (room_id, user_uid, seat)
  select p_room_id, (s->>'uid')::uuid, (s->>'seat')::integer
  from jsonb_array_elements(p_doc->'seats') s
  where s->>'uid' is not null;

  return v_next;
end;
$$;

create or replace function public.mp_read_room_doc(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_doc jsonb;
begin
  select jsonb_set(s.doc, '{version}', to_jsonb(s.version))
    into v_doc
  from public.mp_room_secrets s
  where s.room_id = p_room_id;
  return v_doc;
end;
$$;

create or replace function public.mp_find_room_by_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_doc jsonb;
begin
  select jsonb_set(s.doc, '{version}', to_jsonb(s.version))
    into v_doc
  from public.mp_room_secrets s
  join public.mp_rooms r on r.id = s.room_id
  where upper(r.code) = upper(p_code)
  limit 1;
  return v_doc;
end;
$$;

create or replace function public.mp_touch_heartbeat(p_room_id uuid, p_seat integer, p_now bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.mp_room_secrets s
  set doc = jsonb_set(s.doc, '{seats}', (
    select coalesce(jsonb_agg(
      case when (el->>'seat')::integer = p_seat
           then jsonb_set(el, '{lastSeenAt}', to_jsonb(p_now))
           else el end
    ), '[]'::jsonb)
    from jsonb_array_elements(s.doc->'seats') el
  ), true)
  where s.room_id = p_room_id;
end;
$$;

-- 收紧 RPC 执行权：只准 service_role 调用
revoke execute on function public.mp_create_room_tx(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.mp_commit_room_state(uuid, bigint, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.mp_read_room_doc(uuid) from public, anon, authenticated;
revoke execute on function public.mp_find_room_by_code(text) from public, anon, authenticated;
revoke execute on function public.mp_touch_heartbeat(uuid, integer, bigint) from public, anon, authenticated;

grant execute on function public.mp_create_room_tx(jsonb, jsonb) to service_role;
grant execute on function public.mp_commit_room_state(uuid, bigint, jsonb, jsonb) to service_role;
grant execute on function public.mp_read_room_doc(uuid) to service_role;
grant execute on function public.mp_find_room_by_code(text) to service_role;
grant execute on function public.mp_touch_heartbeat(uuid, integer, bigint) to service_role;

-- 允许 Realtime 向成员推送 mp_rooms 公开行的变更
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'mp_rooms'
  ) then
    alter publication supabase_realtime add table public.mp_rooms;
  end if;
end $$;
