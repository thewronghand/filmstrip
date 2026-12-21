-- 마이그레이션 아님(적용용 아님). 0004를 적용한 뒤 Supabase SQL Editor에 전체를 붙여 한 번에 실행하는 확인 쿼리.
-- 0008 적용 뒤에는 album_owner와 이 파일이 부르는 옛 RPC가 없어 실행되지 않는다 — 0008_verify.sql을 쓴다.
-- 아무것도 쓰지 않는다: 확인은 트랜잭션 안에서 set local role anon으로 하고, 결과는 세션 설정값에 담아 마지막 select 한 번으로 보여 준다.
-- 트랜잭션 끝은 rollback 대신 commit이다 — rollback하면 결과를 담은 세션 설정값까지 되돌아가 마지막 표가 비기 때문. DB에 쓰는 문장이 없어 commit해도 바뀌는 것은 없다.
-- 마지막 결과 표의 ok 칸이 모두 true면 기대대로다(비공개 사진이 없으면 c는 '비공개 사진 없음'으로 건너뜀).
-- 트리거(updated_at 유지) 확인은 데이터를 바꿔야 해서 넣지 않았다.

begin;

-- postgres로 기준값 준비(역할을 바꾸기 전)
-- (c)용 비공개 사진: 소유자의 비공개 사진을 우선, 없으면 아무 비공개 사진
select set_config('verify.private_id', coalesce((
  select p.id::text from public.photos p where not p.is_public
  order by (p.user_id = (select o.user_id from public.album_owner o)) is true desc limit 1
), ''), false);
-- (j)용 공개 사진: 소유자의 공개 사진을 우선, 없으면 아무 공개 사진
select set_config('verify.public_id', coalesce((
  select p.id::text from public.photos p where p.is_public
  order by (p.user_id = (select o.user_id from public.album_owner o)) is true desc limit 1
), ''), false);
-- (h)용: 소유자가 아닌 계정의 공개 사진
select set_config('verify.foreign_id', coalesce((
  select p.id::text from public.photos p
  where p.is_public and p.user_id is distinct from (select o.user_id from public.album_owner o) limit 1
), ''), false);
select set_config('verify.any_id', coalesce((select id::text from public.photos limit 1), ''), false);
select set_config('verify.expected_page', (
  select least(count(*), 60)::text from public.photos p
  where p.is_public and p.user_id = (select o.user_id from public.album_owner o)
), false);
-- (f) 소유자 등록: 정확히 1행이어야 한다
select set_config('verify.f', 'rows=' || (select count(*) from public.album_owner), false);

set local role anon;

do $$
declare
  n bigint;
begin
  -- (a) album_owner 직접 읽기: 거부돼야 한다
  begin
    select count(*) into n from public.album_owner;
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

  -- (c) 비공개 사진 id로 썸네일 키 요청: 0행
  if current_setting('verify.private_id') = '' then
    perform set_config('verify.c', '비공개 사진 없음', false);
  else
    select count(*) into n from public.public_photo_keys(array[current_setting('verify.private_id')::uuid], 'thumbnail');
    perform set_config('verify.c', 'rows=' || n, false);
  end if;

  -- (i) 비공개 사진 id로 완성본 키 요청: 0행
  if current_setting('verify.private_id') = '' then
    perform set_config('verify.i', '비공개 사진 없음', false);
  else
    select count(*) into n from public.public_photo_keys(array[current_setting('verify.private_id')::uuid], 'rendered');
    perform set_config('verify.i', 'rows=' || n, false);
  end if;

  -- (j) 공개 사진 id로 logo 종류 요청: 0행
  if current_setting('verify.public_id') = '' then
    perform set_config('verify.j', '공개 사진 없음', false);
  else
    select count(*) into n from public.public_photo_keys(array[current_setting('verify.public_id')::uuid], 'logo');
    perform set_config('verify.j', 'rows=' || n, false);
  end if;

  -- (d) original 종류 요청: 0행
  if current_setting('verify.any_id') = '' then
    perform set_config('verify.d', '사진 없음', false);
  else
    select count(*) into n from public.public_photo_keys(array[current_setting('verify.any_id')::uuid], 'original');
    perform set_config('verify.d', 'rows=' || n, false);
  end if;

  -- (h) 소유자가 아닌 계정의 공개 사진 id로 썸네일 키 요청: 0행
  if current_setting('verify.foreign_id') = '' then
    perform set_config('verify.h', 'skip — 해당 행 없음', false);
  else
    select count(*) into n from public.public_photo_keys(array[current_setting('verify.foreign_id')::uuid], 'thumbnail');
    perform set_config('verify.h', 'rows=' || n, false);
  end if;

  -- (e) 공개 목록 첫 페이지(최대 60): postgres로 센 공개+소유자 사진 수와 같아야 한다
  select count(*) into n from public.public_album_page(0, 60);
  perform set_config('verify.e', 'rows=' || n, false);

  -- (g) 용: anon이 받은 공개 목록 id를 담아 두고, commit 뒤 postgres로 소유자 사진인지 대조한다
  perform set_config('verify.page_ids', coalesce((select string_agg(p.id::text, ',') from public.public_album_page(0, 60) p), ''), false);
end;
$$;

-- 쓰기 없음. set local role anon은 여기서 끝난다.
commit;

-- (g) postgres로 대조: anon 공개 목록 중 소유자가 아니거나 비공개인 사진 수(0이어야 한다)
select set_config('verify.g', 'rows=' || (
  select count(*) from public.photos p
  where p.id = any (string_to_array(nullif(current_setting('verify.page_ids', true), ''), ',')::uuid[])
    and (p.user_id is distinct from (select o.user_id from public.album_owner o) or not p.is_public)
), false);

select '(a) anon album_owner 읽기' as check_name, current_setting('verify.a', true) as result, 'denied' as expected,
       current_setting('verify.a', true) = 'denied' as ok
union all
select '(b) anon photos 읽기', current_setting('verify.b', true), 'denied 또는 rows=0',
       current_setting('verify.b', true) in ('denied', 'rows=0')
union all
select '(c) 비공개 id 썸네일 키', current_setting('verify.c', true), 'rows=0',
       current_setting('verify.c', true) in ('rows=0', '비공개 사진 없음')
union all
select '(d) original 종류 키', current_setting('verify.d', true), 'rows=0',
       current_setting('verify.d', true) in ('rows=0', '사진 없음')
union all
select '(e) 공개 목록 행 수', current_setting('verify.e', true), 'rows=' || current_setting('verify.expected_page', true),
       current_setting('verify.e', true) = 'rows=' || current_setting('verify.expected_page', true)
union all
select '(f) album_owner 행 수(postgres)', current_setting('verify.f', true), 'rows=1',
       current_setting('verify.f', true) = 'rows=1'
union all
select '(g) 공개 목록 중 소유자 아님·비공개 사진', current_setting('verify.g', true), 'rows=0',
       current_setting('verify.g', true) = 'rows=0'
union all
select '(h) 소유자 아닌 계정의 공개 사진 키', current_setting('verify.h', true), 'rows=0',
       current_setting('verify.h', true) in ('rows=0', 'skip — 해당 행 없음')
union all
select '(i) 비공개 id 완성본 키', current_setting('verify.i', true), 'rows=0',
       current_setting('verify.i', true) in ('rows=0', '비공개 사진 없음')
union all
select '(j) 공개 id logo 종류 키', current_setting('verify.j', true), 'rows=0',
       current_setting('verify.j', true) in ('rows=0', '공개 사진 없음');
