-- Supabase SQL Editor에 이 파일 전체를 붙여 넣어 실행한다.

-- 자동 노출(똑딱이) 카메라와 띠에 쓸 카메라 스펙. 기존 카메라는 자동 노출 꺼짐·스펙 없음이 된다.
alter table public.cameras add column if not exists auto_exposure boolean not null default false;
alter table public.cameras add column if not exists aperture_spec text not null default '';
alter table public.cameras add column if not exists shutter_spec text not null default '';
