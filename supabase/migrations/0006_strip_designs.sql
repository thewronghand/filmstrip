-- 띠 디자인 프리셋(내 디자인). 내장 4종(기본·필름 중심·카메라 중심·촬영자 강조)은 코드에 있고 여기엔 저장하지 않는다.
-- 사진은 slot_overrides.design에 디자인 스냅숏을 따로 남기므로, 이 행을 고치거나 지워도 예전 사진의 띠는 바뀌지 않는다.
create table if not exists public.strip_designs (
  id text not null default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  design jsonb not null check (jsonb_typeof(design) = 'object'),
  sort_order integer not null default 0,
  primary key (user_id, id)
);

alter table public.strip_designs enable row level security;

drop policy if exists strip_designs_select on public.strip_designs;
create policy strip_designs_select on public.strip_designs for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists strip_designs_insert on public.strip_designs;
create policy strip_designs_insert on public.strip_designs for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists strip_designs_update on public.strip_designs;
create policy strip_designs_update on public.strip_designs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists strip_designs_delete on public.strip_designs;
create policy strip_designs_delete on public.strip_designs for delete to authenticated using (user_id = (select auth.uid()));
