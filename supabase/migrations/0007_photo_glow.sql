-- 0001·0003을 다시 실행했다면 이 파일(0007)도 다시 실행한다 — 트리거 함수 update_photo_updated_at이 그 파일 것으로 돌아가 glow 백필이 앨범 순서를 바꾸게 된다.
-- 0004를 다시 실행하려면 0007 적용 뒤에는 반환 타입이 달라 create or replace가 42P13으로 실패한다:
-- 먼저 `drop function public.public_album_page(integer, integer);`를 실행한 뒤 0004를 실행하고, 이어서 0007을 다시 실행한다.
-- 사진 칸 로딩 효과(색 번짐) 데이터. 앱이 저장할 때 브라우저에서 계산해 넣고, 기존 사진은 내 앨범을 볼 때 백필한다.
-- 형식: { "v": 1, "base": "#rrggbb", "blobs": [{ "c": "#rrggbb", "x", "y", "rx", "ry", "a" }] } — 앱(src/lib/glow.ts parseGlow)이 읽을 때 다시 검사한다.
alter table public.photos add column if not exists glow jsonb;

-- 작은 객체만 허용한다(번짐 5개 약 300~500바이트)
alter table public.photos drop constraint if exists photos_glow_format;
alter table public.photos add constraint photos_glow_format
  check (glow is null or (jsonb_typeof(glow) = 'object' and octet_length(glow::text) <= 1024));

-- glow 백필도 사진 수정으로 취급하지 않아 앨범 정렬을 유지한다(0004 함수에 glow만 더함).
create or replace function public.update_photo_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - 'placeholder' - 'is_public' - 'glow' - 'updated_at') = (to_jsonb(old) - 'placeholder' - 'is_public' - 'glow' - 'updated_at') then
    new.updated_at = old.updated_at;
  else
    new.updated_at = now();
  end if;
  return new;
end;
$$;

-- 공개 사진 목록에 glow를 더한다. 반환 타입이 바뀌므로 지우고 다시 만든다(조건·권한은 0004와 같다).
-- Supabase CLI(db push)는 파일 하나를 한 트랜잭션으로 적용하므로 drop~grant 중간 실패 시 전체가 롤백된다.
-- SQL Editor로 직접 실행할 때는 파일 전체를 한 번에 실행할 것(문장 단위 실행 금지).
drop function if exists public.public_album_page(integer, integer);
create function public.public_album_page(p_offset integer, p_limit integer)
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
  where p.is_public and p.user_id = (select o.user_id from public.album_owner o)
  order by p.updated_at desc, p.id desc
  limit least(greatest(coalesce(p_limit, 1), 1), 60)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.public_album_page(integer, integer) from public;
grant execute on function public.public_album_page(integer, integer) to anon, authenticated;
