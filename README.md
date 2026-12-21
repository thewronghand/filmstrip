# filmstrip

필름 스캔본에 촬영 정보 캡션 띠(날짜·설정·카메라·필름·로고)를 붙여 원본 해상도로 내보내는 개인용 웹앱입니다.

배포 주소: https://filmstrip-beryl.vercel.app

![캡션 띠를 붙인 완성본 예시](docs/images/sample-photo.jpg)

캡션 띠를 붙인 완성본 예시 — Minolta Capios 140, Kodak Ultramax

![게스트 앨범 화면](docs/images/main-screen.jpg)

메인 화면(게스트 앨범 격자)

- 게스트(비로그인)는 공개로 설정된 사진의 앨범을 열람만 할 수 있습니다.
- 편집·저장·프리셋 관리 같은 관리 기능은 허용된 Google 계정으로 로그인해야 쓸 수 있습니다.

## 주요 기능

- **캡션 띠 편집**: JPG·PNG·WebP 사진에 날짜, 노출 설정(ISO·조리개·셔터), 카메라, 필름, 촬영자, 로고를 담은 띠를 붙입니다. 칸마다 직접 수정하거나 자동 값으로 되돌릴 수 있고, 사진을 회전·좌우 반전할 수 있습니다. 출력의 사진 부분은 원본 해상도를 유지합니다.
- **카메라·필름 프리셋**: 카메라(렌즈, 자동 노출 카메라의 조리개·셔터 스펙 포함)와 필름(ISO 포함)을 저장해 두고 고릅니다. 필름을 고르면 ISO가 채워집니다. JSON 백업을 가져와 프리셋을 교체할 수 있습니다.
- **로고**: Wikimedia Commons에서 브랜드 로고를 검색해 출처와 함께 저장하거나, 이미지 파일·클립보드에서 직접 넣을 수 있습니다.
- **띠 디자인 프리셋**: 내장 디자인 4종(기본·필름 중심·카메라 중심·촬영자 강조)과 직접 만든 디자인을 고를 수 있습니다. 사진에는 저장 시점의 디자인이 함께 남아, 디자인을 고치거나 지워도 예전 사진의 띠는 바뀌지 않습니다.
- **일괄 처리**: 여러 장을 한 번에 불러와 같은 정보로 편집하고, 앨범 저장과 파일 내보내기를 함께 처리합니다. 실패한 장만 다시 시도할 수 있습니다.
- **클라우드 앨범**: 저장한 사진을 격자 보기·목록 보기로 모아 보고, 다시 편집하거나 내보내고 삭제합니다. 목록 보기에서는 여러 장을 골라 다운로드·삭제할 수 있습니다.
- **공개/비공개**: 사진마다 게스트 앨범에 보일지 정합니다.
- **모바일 저장·공유**: 데스크톱은 여러 장을 ZIP으로 받고, 폰에서는 ZIP 없이 JPEG를 한 장씩 저장하거나 공유 시트로 넘깁니다. Android는 저장과 공유를 나눠 제공합니다.

## 저장 방식

- 사진의 원본·완성본·썸네일과 로고 이미지는 Cloudflare R2 비공개 버킷에 저장되고, 촬영 정보·프리셋·띠 디자인은 Supabase Postgres에 저장됩니다.
- 업로드와 다운로드는 서버 라우트가 발급한 presigned URL로 브라우저가 R2와 직접 주고받습니다.
- 게스트에게는 공개 사진의 완성본·썸네일만 서명 URL로 제공합니다. 원본과 비공개 사진은 게스트에게 제공하지 않습니다.
- 데이터베이스 테이블은 RLS로 로그인한 사용자 본인의 행만 다룰 수 있습니다.

## 스택

- Next.js (App Router)
- Astryx (`@astryxdesign/core`)
- Supabase (Auth: Google 로그인, Postgres + RLS)
- Cloudflare R2 (비공개 버킷, presigned URL)
- Vercel

## 로컬 실행

Node.js 20.9 이상과 pnpm을 준비합니다.

### 환경변수

`.env.local`에 아래 변수를 설정합니다.

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `ALLOWED_EMAILS` — 로그인을 허용할 계정 이메일 목록(쉼표 구분). Google로 로그인하고 이메일이 확인된 이 계정들만 허용됩니다. 없으면 예전 `ALLOWED_EMAIL`(하나)을 씁니다.
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`

Supabase 프로젝트에서 Google 로그인 공급자를 켜야 하고, R2 버킷에는 앱 주소에서 오는 PUT 요청을 허용하는 CORS 설정이 필요합니다. `bash scripts/check-cloud.sh [Origin]`으로 Supabase·R2 연결과 CORS를 확인할 수 있습니다(비밀 값은 출력하지 않습니다).

### 데이터베이스 마이그레이션

`supabase/migrations/`의 SQL 파일을 번호 순서대로(0001 → 0008) 적용합니다. Supabase CLI(devDependency)로 프로젝트를 link했다면 `pnpm exec supabase db push --dry-run`으로 적용될 내용을 확인한 뒤 `pnpm exec supabase db push`로 적용합니다. CLI 없이 Supabase SQL Editor에 파일을 순서대로 붙여 넣어 실행해도 됩니다. 일부 파일은 트리거 함수를 다시 정의하므로, 앞 번호 파일을 다시 실행했다면 각 파일 머리말의 안내대로 뒤 번호 파일도 다시 실행합니다.

사람마다 앨범 링크(`/u/<slug>`)가 있습니다. `/`는 홈 프로필(0008이 예전 게스트 앨범 소유자를 옮김)의 앨범입니다. 사람을 더하려면 `ALLOWED_EMAILS`에 이메일을 넣고, 그 사람이 한 번 로그인한 뒤 `0008_profiles.sql` 끝 주석의 등록 SQL을 실행합니다.

### 실행

```sh
pnpm install
pnpm dev
```

개발 서버는 http://localhost:3000 에서 열립니다. 개발 모드는 파일 감시가 제한된 환경에서도 동작하도록 webpack과 polling을 사용합니다.

### 확인

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```
