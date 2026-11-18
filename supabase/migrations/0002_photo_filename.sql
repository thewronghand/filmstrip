-- Supabase SQL Editor에 이 파일 전체를 붙여 넣어 실행한다.
alter table public.photos add column if not exists original_filename text;
