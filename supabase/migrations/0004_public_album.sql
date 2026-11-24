-- Supabase SQL Editor에 이 파일 전체를 붙여 넣어 실행한다. 0001을 다시 실행했다면 0003·0004도 다시 실행한다(트리거 함수가 0001 것으로 돌아가므로).

-- 사진마다 게스트 공개 여부. 기존 사진은 기본값으로 모두 공개가 된다.
alter table public.photos add column if not exists is_public boolean not null default true;

-- 앨범 목록 정렬(소유자 목록·공개 목록 모두 updated_at desc, id desc)용 인덱스
create index if not exists photos_user_updated_at_idx on public.photos (user_id, updated_at desc, id desc);

-- placeholder·is_public·updated_at 외의 칸이 그대로면 사진 수정으로 취급하지 않아 앨범 정렬을 유지한다
-- (자리 표시 채우기, 공개 여부 전환, 같은 값으로 다시 쓰기).
create or replace function public.update_photo_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - 'placeholder' - 'is_public' - 'updated_at') = (to_jsonb(old) - 'placeholder' - 'is_public' - 'updated_at') then
    new.updated_at = old.updated_at;
  else
    new.updated_at = now();
  end if;
  return new;
end;
$$;

-- 게스트 앨범에 보일 소유자 한 명. 다른 로그인 계정이 넣은 행이 게스트 앨범에 섞이지 않게 한다.
create table if not exists public.album_owner (
  id boolean primary key default true check (id),
  user_id uuid not null references auth.users on delete cascade
);
alter table public.album_owner enable row level security;
-- 정책을 두지 않고 권한도 주지 않는다: 아래 security definer 함수만 읽는다.
revoke all on table public.album_owner from public, anon, authenticated;

-- 소유자 등록(이메일을 바꿔 SQL Editor에서 한 번 실행):
-- insert into public.album_owner (user_id) select id from auth.users where email = '본인 이메일' on conflict (id) do update set user_id = excluded.user_id;

-- 공개 사진의 표시용 칸만 돌려준다(키·user_id·원본 정보·파일명 없음).
create or replace function public.public_album_page(p_offset integer, p_limit integer)
returns table (
  id uuid,
  updated_at timestamptz,
  taken_on date,
  thumbnail_width integer,
  thumbnail_height integer,
  rendered_width integer,
  rendered_height integer,
  placeholder text
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.updated_at, p.taken_on, p.thumbnail_width, p.thumbnail_height, p.rendered_width, p.rendered_height, p.placeholder
  from public.photos p
  where p.is_public and p.user_id = (select o.user_id from public.album_owner o)
  order by p.updated_at desc, p.id desc
  limit least(greatest(coalesce(p_limit, 1), 1), 60)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- 공개 사진의 썸네일·완성본 키만 돌려준다. 원본·로고 키와 비공개·없는 id는 똑같이 빠진다.
-- 받아들인 노출: anon이 이 RPC를 직접 부르면 공개 사진의 썸네일·완성본 키 문자열(소유자 user_id 포함)이 보인다.
-- 버킷이 비공개라 키만으로는 객체를 받을 수 없고(서명 URL은 서버 라우트만 발급), 비공개 사진·원본 키는 나오지 않는다.
create or replace function public.public_photo_keys(p_ids uuid[], p_kind text)
returns table (id uuid, object_key text)
language sql stable security definer set search_path = '' as $$
  select p.id, case p_kind when 'thumbnail' then p.thumbnail_key else p.rendered_key end
  from public.photos p
  where p_kind in ('thumbnail', 'rendered')
    and coalesce(cardinality(p_ids), 0) between 1 and 100
    and p.id = any (p_ids)
    and p.is_public and p.user_id = (select o.user_id from public.album_owner o);
$$;

revoke all on function public.public_album_page(integer, integer) from public;
revoke all on function public.public_photo_keys(uuid[], text) from public;
grant execute on function public.public_album_page(integer, integer) to anon, authenticated;
grant execute on function public.public_photo_keys(uuid[], text) to anon, authenticated;
