-- 친구 앨범: 허용한 사람마다 링크(/u/<slug>)와 촬영자 기본값을 둔다. album_owner(게스트 앨범 소유자 한 명)를 대신한다.
-- Supabase CLI(db push)는 파일 하나를 한 트랜잭션으로 적용하므로 중간 실패 시 전체가 롤백된다.
-- SQL Editor로 직접 실행할 때는 파일 전체를 한 번에 실행할 것(문장 단위 실행 금지).
-- 트리거 함수 update_photo_updated_at(0007)은 건드리지 않는다.

-- 사람별 프로필. 행은 관리자가 SQL로 넣는다(앱에는 쓰기 경로가 없다).
--   slug: 링크 이름(/u/<slug>). 영문 소문자·숫자로 시작, 소문자·숫자·_·- 2~30자(점 금지).
--   photographer: 편집기 촬영자 이름 기본값.
--   mode: 필름/디지털(이번에는 화면에서 쓰지 않는다 — 디지털 모드 작업에서 읽는다).
--   is_home: `/`에 붙는 홈 프로필(최대 한 명).
create table if not exists public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9_-]{1,29}$'),
  photographer text not null default '',
  mode text not null default 'film' check (mode in ('film', 'digital')),
  is_home boolean not null default false
);
create unique index if not exists profiles_one_home_idx on public.profiles (is_home) where is_home;

alter table public.profiles enable row level security;
-- 로그인한 사람은 자기 행만 읽는다. 쓰기 정책은 두지 않는다. anon은 직접 읽지 못한다(아래 security definer 함수만).
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (user_id = (select auth.uid()));

-- 객체 키는 자기 user_id 폴더 안만 가리키게 한다. 다른 허용 계정이 남의 키를 자기 공개 사진 행에 적어
-- 공개 서명 라우트로 남의 사진을 받아 가는 길을 막는다. NOT VALID 없이 추가해 기존 행이 어기면 마이그레이션 전체가 실패(롤백)한다.
alter table public.photos drop constraint if exists photos_keys_own_folder;
alter table public.photos add constraint photos_keys_own_folder check (
  starts_with(original_key, user_id::text || '/')
  and starts_with(rendered_key, user_id::text || '/')
  and starts_with(thumbnail_key, user_id::text || '/')
);
alter table public.logos drop constraint if exists logos_key_own_folder;
alter table public.logos add constraint logos_key_own_folder check (starts_with(storage_key, user_id::text || '/'));

-- 기존 게스트 앨범 소유자를 홈 프로필로 옮긴다.
insert into public.profiles (user_id, slug, photographer, is_home)
select o.user_id, 'thewronghand', 'thewronghand', true from public.album_owner o
on conflict do nothing;

-- 공개 RPC를 slug 기준으로 바꾼다. 옛 함수는 album_owner를 읽으므로 테이블보다 먼저 지운다.
drop function if exists public.public_album_page(integer, integer);
drop function if exists public.public_photo_keys(uuid[], text);
drop table if exists public.album_owner;

-- 공개 사진의 표시용 칸만 돌려준다(키·user_id·원본 정보·파일명 없음). 조건·정렬·한도는 0007과 같고 소유자만 slug로 고른다.
-- 없는 slug는 빈 결과 — 비공개·없는 사진과 똑같이 존재 여부를 드러내지 않는다.
create function public.public_album_page(p_slug text, p_offset integer, p_limit integer)
returns table (
  id uuid,
  updated_at timestamptz,
  taken_on date,
  thumbnail_width integer,
  thumbnail_height integer,
  rendered_width integer,
  rendered_height integer,
  placeholder text,
  glow jsonb
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.updated_at, p.taken_on, p.thumbnail_width, p.thumbnail_height, p.rendered_width, p.rendered_height, p.placeholder, p.glow
  from public.photos p
  where p.is_public and p.user_id = (select pr.user_id from public.profiles pr where pr.slug = p_slug)
    -- 키가 주인 폴더 밖이면 빼낸다(제약과 이중 방어)
    and starts_with(p.thumbnail_key, p.user_id::text || '/') and starts_with(p.rendered_key, p.user_id::text || '/')
  order by p.updated_at desc, p.id desc
  limit least(greatest(coalesce(p_limit, 1), 1), 60)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- 공개 사진의 썸네일·완성본 키만 돌려준다. 원본·로고 키와 비공개·없는 id·다른 사람 사진·없는 slug는 똑같이 빠진다.
-- 받아들인 노출(0004와 같음): anon이 직접 부르면 공개 사진의 썸네일·완성본 키 문자열(소유자 user_id 포함)이 보인다.
create function public.public_photo_keys(p_slug text, p_ids uuid[], p_kind text)
returns table (id uuid, object_key text)
language sql stable security definer set search_path = '' as $$
  select p.id, case p_kind when 'thumbnail' then p.thumbnail_key else p.rendered_key end
  from public.photos p
  where p_kind in ('thumbnail', 'rendered')
    and coalesce(cardinality(p_ids), 0) between 1 and 100
    and p.id = any (p_ids)
    and p.is_public and p.user_id = (select pr.user_id from public.profiles pr where pr.slug = p_slug)
    -- 돌려줄 키가 주인 폴더 밖이면 빼낸다(제약과 이중 방어)
    and starts_with(case p_kind when 'thumbnail' then p.thumbnail_key else p.rendered_key end, p.user_id::text || '/');
$$;

-- 페이지 판정용: slug(없으면 홈 프로필)의 slug와 홈 여부만 돌려준다(user_id·이메일·촬영자 없음).
-- 링크가 있는지는 페이지 404 여부로 어차피 드러나므로 받아들인 노출이다.
create function public.public_profile(p_slug text)
returns table (slug text, is_home boolean)
language sql stable security definer set search_path = '' as $$
  select pr.slug, pr.is_home
  from public.profiles pr
  where (p_slug is null and pr.is_home) or pr.slug = p_slug
  limit 1;
$$;

revoke all on function public.public_album_page(text, integer, integer) from public;
revoke all on function public.public_photo_keys(text, uuid[], text) from public;
revoke all on function public.public_profile(text) from public;
grant execute on function public.public_album_page(text, integer, integer) to anon, authenticated;
grant execute on function public.public_photo_keys(text, uuid[], text) to anon, authenticated;
grant execute on function public.public_profile(text) to anon, authenticated;

-- 친구 등록(그 사람이 Google로 한 번 로그인해 auth.users에 행이 생긴 뒤, 이메일·slug를 바꿔 SQL Editor에서 실행):
-- insert into public.profiles (user_id, slug, photographer) select id, '<slug>', '<촬영자 이름>' from auth.users where email = '<gmail 주소>';
