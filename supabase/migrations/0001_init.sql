-- Supabase SQL Editor에 이 파일 전체를 붙여 넣어 실행한다.

-- 프리셋과 로고의 ID는 기존 IndexedDB 및 백업의 문자열 ID를 보존한다.
create table if not exists public.logos (
  id text not null default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  storage_key text not null,
  mime text not null,
  bytes bigint not null check (bytes > 0),
  width integer check (width > 0),
  height integer check (height > 0),
  source_url text not null,
  title text not null,
  primary key (user_id, id)
);

create table if not exists public.cameras (
  id text not null default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  brand text not null,
  model text not null,
  lens text not null default '',
  logo_id text,
  primary key (user_id, id),
  foreign key (user_id, logo_id) references public.logos (user_id, id) on delete set null (logo_id)
);

create table if not exists public.films (
  id text not null default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  brand text not null,
  name text not null,
  iso integer not null check (iso > 0 and iso <= 1000000),
  logo_id text,
  primary key (user_id, id),
  foreign key (user_id, logo_id) references public.logos (user_id, id) on delete set null (logo_id)
);

create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  taken_on date,
  camera_id text,
  film_id text,
  iso text not null default '',
  aperture text not null default '',
  shutter text not null default '',
  photographer text not null default '',
  slot_overrides jsonb not null default '{}'::jsonb check (jsonb_typeof(slot_overrides) = 'object'),
  original_key text not null,
  original_width integer not null check (original_width > 0),
  original_height integer not null check (original_height > 0),
  original_mime text not null,
  original_bytes bigint not null check (original_bytes > 0),
  rendered_key text not null,
  rendered_width integer not null check (rendered_width > 0),
  rendered_height integer not null check (rendered_height > 0),
  rendered_format text not null,
  thumbnail_key text not null,
  thumbnail_width integer not null check (thumbnail_width > 0),
  thumbnail_height integer not null check (thumbnail_height > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, camera_id) references public.cameras (user_id, id) on delete set null (camera_id),
  foreign key (user_id, film_id) references public.films (user_id, id) on delete set null (film_id)
);

create index if not exists photos_user_created_at_idx on public.photos (user_id, created_at desc);
create index if not exists photos_user_camera_id_idx on public.photos (user_id, camera_id);
create index if not exists photos_user_film_id_idx on public.photos (user_id, film_id);

create or replace function public.update_photo_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists photos_update_updated_at on public.photos;
create trigger photos_update_updated_at before update on public.photos
for each row execute function public.update_photo_updated_at();

alter table public.cameras enable row level security;
alter table public.films enable row level security;
alter table public.logos enable row level security;
alter table public.photos enable row level security;

drop policy if exists cameras_select on public.cameras;
create policy cameras_select on public.cameras for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists cameras_insert on public.cameras;
create policy cameras_insert on public.cameras for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists cameras_update on public.cameras;
create policy cameras_update on public.cameras for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists cameras_delete on public.cameras;
create policy cameras_delete on public.cameras for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists films_select on public.films;
create policy films_select on public.films for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists films_insert on public.films;
create policy films_insert on public.films for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists films_update on public.films;
create policy films_update on public.films for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists films_delete on public.films;
create policy films_delete on public.films for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists logos_select on public.logos;
create policy logos_select on public.logos for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists logos_insert on public.logos;
create policy logos_insert on public.logos for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists logos_update on public.logos;
create policy logos_update on public.logos for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists logos_delete on public.logos;
create policy logos_delete on public.logos for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists photos_select on public.photos;
create policy photos_select on public.photos for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists photos_insert on public.photos;
create policy photos_insert on public.photos for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists photos_update on public.photos;
create policy photos_update on public.photos for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists photos_delete on public.photos;
create policy photos_delete on public.photos for delete to authenticated using (user_id = (select auth.uid()));
