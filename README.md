# Drawlog

친구 그룹이 매일 한 가지 주제로 그림을 그려 나누는 웹앱입니다. 내 그림을 올려야 그날 친구들의 그림이 열립니다.

## 기능

- **그리기:** 펜, 연필, 마커, 수채, 형광펜, 지우개, 채우기, 스포이드. 되돌리기와 다시 실행, 레이어 3장, 두 손가락 확대, 필압, 사진 대고 그리기, 자동 임시저장
- **그룹:** 2~12명, 초대 코드와 링크, 방장 위임
- **오늘의 주제:** 하루 한 번 제안하고 한 표씩 투표합니다. 한국 시간 자정에 가장 많은 표를 받은 주제가 열립니다.
- **보기:** 날짜별 그림, 넘겨보기, 그리는 과정 재생(그린 사람이 공개했을 때만)
- **대화:** 실시간 채팅, 그림 인용, 답장

## 구조

| 부분 | 사용 기술 |
| --- | --- |
| 화면 | React, Vite, Canvas 2D (`frontend/src`) |
| 로그인, DB, 파일, 실시간 신호 | Supabase (`supabase/migrations`) |
| 가입, 탈퇴, 파일 정리 | Vercel Functions (`frontend/api`) |
| 자정 주제 확정, 알림 | `pg_cron` |

- 테이블은 외부에 노출되지 않는 `app` 스키마에 있습니다. 화면은 권한을 검사하는 `public` 함수만 부릅니다.
- 그림과 선 기록은 비공개 저장소에 있고, 볼 수 있는 사람에게만 10분짜리 주소를 줍니다.
- 한 Supabase 프로젝트를 다른 앱과 함께 쓸 수 있도록 Drawlog 계정에는 `app_metadata.app = 'drawlog'`를 표시합니다.
- 그리기 문서 형식과 한도는 [docs/remaster/drawing-contract.md](docs/remaster/drawing-contract.md)에 있습니다.

## 로컬 실행

Supabase 없이 화면만 볼 때:

```bash
cd frontend
npm ci
npx vite --mode mock
```

실제 데이터로 실행할 때는 `frontend/.env.example`을 `.env.local`로 복사해 값을 채우고 저장소 루트에서 `vercel dev`를 실행합니다.

## 환경변수

| 이름 | 쓰는 곳 |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` | 브라우저. 공개 키(publishable)만 넣습니다. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | 서버 함수. `VITE_`를 붙이면 안 됩니다. |
| `CRON_SECRET` | 매일 실행되는 파일 정리 함수의 인증 |

## 배포

Vercel 프로젝트의 Root Directory는 `frontend`이고 GitHub와 연결되어 있습니다. 브랜치를 올리면 미리보기가, `main`에 병합하면 정식 버전이 배포됩니다.

```bash
cd supabase/tests && npm ci && cd ../..
POSTGRES_URL_NON_POOLING=... node supabase/migrate.mjs --check   # 실행해 보고 되돌림
POSTGRES_URL_NON_POOLING=... node supabase/migrate.mjs           # 적용
vercel deploy --target=preview   # 저장소 루트에서 실행
```

## 테스트

```bash
cd supabase/tests && npm test   # DB 규칙과 권한
cd frontend
npm test                        # 단위
npm run test:drawing            # 그리기 엔진 (Chromium, WebKit)
npm run test:ui                 # 화면 (Chromium, WebKit)
```

`supabase/tests/live.mjs`, `supabase/tests/race.mjs`, `frontend/e2e/live.mjs`는 실제 Supabase 프로젝트에 임시 계정을 만들어 검사하고 지웁니다.

## 알려진 제한

- 가입할 때 이메일을 확인하지 않고, 비밀번호 찾기가 없습니다. 둘 다 메일 발송 서비스를 연결해야 합니다.
- Supabase 무료 프로젝트는 일주일 동안 사용하지 않으면 멈출 수 있습니다.

이전 Spring Boot + Docker 버전은 `spring-v1` 태그에 있습니다.
