-- 마이그레이션 아님(적용용 아님). 0008을 적용한 뒤 Supabase SQL Editor에 전체를 붙여 한 번에 실행하는 확인 쿼리.
-- 아무것도 쓰지 않는다: 확인은 트랜잭션 안에서 set local role anon으로 하고, 결과는 세션 설정값에 담아 마지막 select 한 번으로 보여 준다.
-- 트랜잭션 끝이 rollback이 아니라 commit인 이유는 0004_verify.sql과 같다(결과를 담은 세션 설정값이 되돌아가지 않게). DB에 쓰는 문장은 없다.
-- 마지막 결과 표의 ok 칸이 모두 true면 기대대로다(해당 데이터가 없으면 skip으로 건너뜀).

begin;

-- postgres로 기준값 준비(역할을 바꾸기 전)
select set_config('verify.home_slug', coalesce((select slug from public.profiles where is_home), ''), false);
-- (f) 홈 프로필: 정확히 1행
select set_config('verify.f', 'rows=' || (select count(*) from public.profiles where is_home), false);
-- (c)용: 홈 프로필 주인의 비공개 사진
select set_config('verify.private_id', coalesce((
  select p.id::text from public.photos p join public.profiles pr on pr.user_id = p.user_id and pr.is_home
  where not p.is_public limit 1
), ''), false);
-- (h)용: 홈 프로필 주인이 아닌 계정의 공개 사진
select set_config('verify.foreign_id', coalesce((
  select p.id::text from public.photos p
  where p.is_public and p.user_id is distinct from (select pr.user_id from public.profiles pr where pr.is_home) limit 1
), ''), false);
-- (k)용: 홈 프로필 주인의 공개 사진
select set_config('verify.public_id', coalesce((
  select p.id::text from public.photos p join public.profiles pr on pr.user_id = p.user_id and pr.is_home
  where p.is_public limit 1
), ''), false);
select set_config('verify.expected_page', (
  select least(count(*), 60)::text from public.photos p join public.profiles pr on pr.user_id = p.user_id and pr.is_home
  where p.is_public
), false);
-- (r) 자기 user_id 폴더 밖을 가리키는 키(사진 3칸·로고): 0행이어야 한다(제약이 막는다).
--     0이 아니면 이 쿼리로 행을 본다:
--     select 'photo' as kind, id, user_id from public.photos where not (starts_with(original_key, user_id::text || '/') and starts_with(rendered_key, user_id::text || '/') and starts_with(thumbnail_key, user_id::text || '/'))
--     union all select 'logo', id, user_id from public.logos where not starts_with(storage_key, user_id::text || '/');
select set_config('verify.r', 'rows=' || (
  (select count(*) from public.photos p where not (starts_with(p.original_key, p.user_id::text || '/') and starts_with(p.rendered_key, p.user_id::text || '/') and starts_with(p.thumbnail_key, p.user_id::text || '/')))
  + (select count(*) from public.logos l where not starts_with(l.storage_key, l.user_id::text || '/'))
), false);
-- (s) 키 제약 2개가 있는지
select set_config('verify.s', 'rows=' || (select count(*) from pg_constraint where conname in ('photos_keys_own_folder', 'logos_key_own_folder') and convalidated), false);
-- (l) album_owner가 지워졌는지
select set_config('verify.l', case when to_regclass('public.album_owner') is null then 'dropped' else 'exists' end, false);

set local role anon;

do $$
declare
  n bigint;
  home text := current_setting('verify.home_slug');
begin
  -- (a) profiles 직접 읽기: 거부돼야 한다
  begin
    select count(*) into n from public.profiles;
    perform set_config('verify.a', 'allowed rows=' || n, false);
  exception when insufficient_privilege then
    perform set_config('verify.a', 'denied', false);
  end;

  -- (b) photos 직접 읽기: 거부 또는 0행
  begin
    select count(*) into n from public.photos;
    perform set_config('verify.b', 'rows=' || n, false);
  exception when insufficient_privilege then
    perform set_config('verify.b', 'denied', false);
  end;

  -- (c) 홈 slug로 비공개 사진 썸네일 키 요청: 0행
  if current_setting('verify.private_id') = '' then
    perform set_config('verify.c', 'skip — 비공개 사진 없음', false);
  else
    select count(*) into n from public.public_photo_keys(home, array[current_setting('verify.private_id')::uuid], 'thumbnail');
    perform set_config('verify.c', 'rows=' || n, false);
  end if;

  -- (h) 홈 slug로 다른 계정의 공개 사진 키 요청: 0행
  if current_setting('verify.foreign_id') = '' then
    perform set_config('verify.h', 'skip — 해당 행 없음', false);
  else
    select count(*) into n from public.public_photo_keys(home, array[current_setting('verify.foreign_id')::uuid], 'thumbnail');
    perform set_config('verify.h', 'rows=' || n, false);
  end if;

  -- (k) 홈 사진 id를 없는 slug로 요청: 0행 / original 종류: 0행 / 홈 slug·thumbnail: 1행
  if current_setting('verify.public_id') = '' then
    perform set_config('verify.k', 'skip — 공개 사진 없음', false);
    perform set_config('verify.d', 'skip — 공개 사진 없음', false);
    perform set_config('verify.m', 'skip — 공개 사진 없음', false);
  else
    select count(*) into n from public.public_photo_keys('no-such-slug-0008', array[current_setting('verify.public_id')::uuid], 'thumbnail');
    perform set_config('verify.k', 'rows=' || n, false);
    select count(*) into n from public.public_photo_keys(home, array[current_setting('verify.public_id')::uuid], 'original');
    perform set_config('verify.d', 'rows=' || n, false);
    select count(*) into n from public.public_photo_keys(home, array[current_setting('verify.public_id')::uuid], 'thumbnail');
    perform set_config('verify.m', 'rows=' || n, false);
  end if;

  -- (e) 홈 slug 공개 목록 첫 페이지: postgres로 센 수와 같아야 한다
  select count(*) into n from public.public_album_page(home, 0, 60);
  perform set_config('verify.e', 'rows=' || n, false);

  -- (n) 없는 slug·null slug 공개 목록: 0행
  select count(*) into n from public.public_album_page('no-such-slug-0008', 0, 60);
  perform set_config('verify.n', 'rows=' || n, false);
  select count(*) into n from public.public_album_page(null, 0, 60);
  perform set_config('verify.o', 'rows=' || n, false);

  -- (p) public_profile: 홈(null)은 홈 slug 1행, 없는 slug는 0행
  perform set_config('verify.p', coalesce((select pp.slug || '/' || pp.is_home from public.public_profile(null) pp), 'none'), false);
  select count(*) into n from public.public_profile('no-such-slug-0008');
  perform set_config('verify.q', 'rows=' || n, false);

  -- (g) 용: anon이 받은 공개 목록 id를 담아 두고, commit 뒤 postgres로 대조한다
  perform set_config('verify.page_ids', coalesce((select string_agg(p.id::text, ',') from public.public_album_page(home, 0, 60) p), ''), false);
end;
$$;

commit;

-- (g) postgres로 대조: anon 공개 목록 중 홈 주인이 아니거나 비공개인 사진 수(0이어야 한다)
select set_config('verify.g', 'rows=' || (
  select count(*) from public.photos p
  where p.id = any (string_to_array(nullif(current_setting('verify.page_ids', true), ''), ',')::uuid[])
    and (p.user_id is distinct from (select pr.user_id from public.profiles pr where pr.is_home) or not p.is_public)
), false);

select '(a) anon profiles 읽기' as check_name, current_setting('verify.a', true) as result, 'denied' as expected,
       current_setting('verify.a', true) = 'denied' as ok
union all
select '(b) anon photos 읽기', current_setting('verify.b', true), 'denied 또는 rows=0',
       current_setting('verify.b', true) in ('denied', 'rows=0')
union all
select '(c) 홈 slug·비공개 id 썸네일 키', current_setting('verify.c', true), 'rows=0',
       current_setting('verify.c', true) in ('rows=0', 'skip — 비공개 사진 없음')
union all
select '(d) original 종류 키', current_setting('verify.d', true), 'rows=0',
       current_setting('verify.d', true) in ('rows=0', 'skip — 공개 사진 없음')
union all
select '(e) 홈 공개 목록 행 수', current_setting('verify.e', true), 'rows=' || current_setting('verify.expected_page', true),
       current_setting('verify.e', true) = 'rows=' || current_setting('verify.expected_page', true)
union all
select '(f) 홈 프로필 행 수(postgres)', current_setting('verify.f', true), 'rows=1',
       current_setting('verify.f', true) = 'rows=1'
union all
select '(g) 홈 공개 목록 중 주인 아님·비공개 사진', current_setting('verify.g', true), 'rows=0',
       current_setting('verify.g', true) = 'rows=0'
union all
select '(h) 홈 slug·다른 계정 공개 사진 키', current_setting('verify.h', true), 'rows=0',
       current_setting('verify.h', true) in ('rows=0', 'skip — 해당 행 없음')
union all
select '(k) 없는 slug·홈 공개 사진 키', current_setting('verify.k', true), 'rows=0',
       current_setting('verify.k', true) in ('rows=0', 'skip — 공개 사진 없음')
union all
select '(m) 홈 slug·홈 공개 사진 키', current_setting('verify.m', true), 'rows=1',
       current_setting('verify.m', true) in ('rows=1', 'skip — 공개 사진 없음')
union all
select '(n) 없는 slug 공개 목록', current_setting('verify.n', true), 'rows=0',
       current_setting('verify.n', true) = 'rows=0'
union all
select '(o) null slug 공개 목록', current_setting('verify.o', true), 'rows=0',
       current_setting('verify.o', true) = 'rows=0'
union all
select '(p) public_profile(null)', current_setting('verify.p', true), current_setting('verify.home_slug', true) || '/true',
       current_setting('verify.p', true) = current_setting('verify.home_slug', true) || '/true'
union all
select '(q) public_profile 없는 slug', current_setting('verify.q', true), 'rows=0',
       current_setting('verify.q', true) = 'rows=0'
union all
select '(r) 주인 폴더 밖 키(postgres)', current_setting('verify.r', true), 'rows=0',
       current_setting('verify.r', true) = 'rows=0'
union all
select '(s) 키 제약(검증됨)', current_setting('verify.s', true), 'rows=2',
       current_setting('verify.s', true) = 'rows=2'
union all
select '(l) album_owner 삭제(postgres)', current_setting('verify.l', true), 'dropped',
       current_setting('verify.l', true) = 'dropped';
