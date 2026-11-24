-- Supabase SQL Editor에 이 파일 전체를 붙여 넣어 실행한다. 0004 적용 후 이 파일을 다시 실행했다면 0004도 다시 실행한다(트리거 함수가 0003 것으로 돌아가므로).
-- 0003 이후 0001을 다시 실행했다면 0003도 다시 실행한다(아래 트리거 함수가 0001 것으로 돌아가므로).
alter table public.photos add column if not exists placeholder text;

-- 앱이 외부 주소를 그리지 않도록 작은 JPEG data URL만 허용한다
alter table public.photos drop constraint if exists photos_placeholder_format;
alter table public.photos add constraint photos_placeholder_format
  check (placeholder is null or (placeholder like 'data:image/jpeg;base64,%' and length(placeholder) <= 4096));

-- 자리 표시만 채우는 작업은 사진 수정으로 취급하지 않아 앨범 정렬을 유지한다.
create or replace function public.update_photo_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.placeholder is distinct from old.placeholder
     and (to_jsonb(new) - 'placeholder' - 'updated_at') = (to_jsonb(old) - 'placeholder' - 'updated_at') then
    new.updated_at = old.updated_at;
  else
    new.updated_at = now();
  end if;
  return new;
end;
$$;
