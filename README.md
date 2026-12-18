# EnjoyTrip FrontEnd

Claude Design 시안 **EnjoyTrip Mobile v2**를 Vue 3로 옮긴 모바일 웹 UI입니다.
"여행은 자유롭게, 소비는 한눈에." — 여행 예산·소비 기록 앱.

- Vue 3 (`<script setup>`) + TypeScript + Vite
- Pinia (상태), Vue Router (화면 전환)
- 데이터는 가상 데이터(`mocks.ts`)이며 브라우저 `localStorage`(`enjoytrip:v2`)에 저장됩니다.

## 실행

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 타입 체크 + 프로덕션 빌드
npm test         # 단위 테스트 (vitest)
```

데스크톱(≥768px)에서는 시안과 같은 360×800 휴대폰 프레임 안에, 모바일에서는 전체 화면으로 보입니다.

## 빌드 값

| 이름 | 로컬 기본값 | 배포 이미지 | 설명 |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:8080/api/v1` | `/api/v1` | API 주소. 같은 주소로 제공하면 상대 경로를 쓴다 |

`VITE_`로 시작하는 값은 빌드할 때 공개 JS에 그대로 들어가므로 비밀을 넣지 않습니다.

## 배포 이미지

Caddy 이미지의 `/srv`에 빌드 결과만 넣습니다. Caddyfile은 들어 있지 않으며, 배포할 때 BE 저장소의
`deploy/Caddyfile`을 `/etc/caddy/Caddyfile`에 마운트합니다.

```bash
docker buildx build --platform linux/arm64 --load -t tripbudgetplanner-fe:local .
```

## CI

`.github/workflows/ci.yml`

- Pull request: `npm ci` → `npm run build` → `npm test`를 돌리고, 따로 linux/arm64 이미지를 빌드해 검사합니다. 이미지는 올리지 않습니다.
- `master` push: 같은 테스트와 이미지 검사를 통과하면 그 이미지를 `ghcr.io/jehy1/tripbudgetplanner-fe:<commit SHA>`로 올립니다.
  이어서 배포 secrets가 모두 있으면 VM에 배포합니다.

이미지 검사(`.github/scripts/build-image.sh`)는 이미지를 실행하지 않고 플랫폼, `/srv`의 필수 파일, `.env`와 소스가 섞이지 않았는지를 봅니다.

### VM 배포

`deploy` job이 SSH로 VM의 배포 스크립트에 `fe <commit SHA>`를 넘깁니다. 헬스체크와 되돌리기는 VM이 하고, 실패하면 job도 실패합니다.
VM 준비와 값 만드는 방법은 BE 저장소의 `docs/배포_안내서.md`에 있습니다.

| Actions secret | 필수 |
| --- | --- |
| `DEPLOY_SSH_HOST` | 예 |
| `DEPLOY_SSH_USER` | 예 |
| `DEPLOY_SSH_PRIVATE_KEY` | 예 |
| `DEPLOY_SSH_KNOWN_HOSTS` | 예 |
| `DEPLOY_SSH_PORT` | 아니요(없으면 22) |

필수 값이 하나라도 없으면 실패하지 않고 배포만 건너뜁니다.
배포는 한 번에 하나만 하고 중간에 취소하지 않으며, 그사이 `master`에 새 커밋이 들어왔으면 오래된 커밋은 배포하지 않습니다.

## 화면

| 경로 | 화면 |
| --- | --- |
| `/` | 홈 — 남은 예산 요약, 바로가기, 담은 장소, 최근 소비 |
| `/explore` | 탐색 — 지역/유형 필터, 장소 상세·담기 시트 |
| `/history` | 내역 — 날짜별 소비, 유형 필터·검색 |
| `/report` | 리포트 — 중간 점검/결산, 유형·장소·일자별 차트 |
| `/budget` | 예산 관리 — 전체 예산, 장소별/공통 비용 배분 (키패드 시트) |
| `/record` | 소비 기록 — 금액 → 장소·유형 2단계 (`?id=` 수정, `?place=` 장소 지정) |
| `/trips/new` | 새 여행 만들기 — 이름 → 기간 → 예산 3단계 |
| `/done` | 완료 화면 (기록·결산·새 여행) |

바텀시트는 쿼리로 열립니다: `?sheet=trips` (나의 여행), `?sheet=place&id=bulguksa` (장소 상세).

## 디렉토리 구조

토스 [Frontend Fundamentals](https://github.com/toss/frontend-fundamentals)의 **응집도** 원칙
— *함께 수정되는 코드는 같은 디렉토리에* — 를 따라 "종류(components/hooks)"가 아니라
"역할(화면 · 도메인 · 공용)"을 기준으로 나눴습니다.

```
src/
├─ app/                 # 앱 진입·조립: 라우터, 레이아웃, 전역 스타일
│  ├─ layouts/          #   DeviceFrame(폰 프레임) · TabLayout(상단바+하단탭) · FullScreenLayout
│  ├─ router/
│  └─ styles/           #   tokens.css(디자인 토큰) · global.css
├─ pages/               # 라우트 단위 화면. 그 화면에서만 쓰는 컴포넌트·로직을 함께 둔다
│  ├─ home/             #   HomePage.vue + components/
│  ├─ explore/
│  ├─ history/
│  ├─ report/           #   ReportPage.vue + components/ + composables/useReportCharts.ts
│  ├─ budget/
│  ├─ record/
│  ├─ new-trip/
│  └─ done/
├─ domains/             # 여러 화면이 공유하는 비즈니스 도메인
│  ├─ trip/             #   여행: 스토어(Pinia), 일정 계산, 여행 전환 시트
│  ├─ place/            #   관광지·담은 장소: 목록 데이터, 상세 시트, 썸네일
│  ├─ expense/          #   소비: 유형 상수, 목록 행 컴포넌트
│  └─ budget/           #   예산: 요약·배분 계산, 금액 편집 시트
└─ shared/              # 도메인을 모르는 공용 코드
   ├─ components/       #   icon · layout · form(키패드·칩) · overlay(바텀시트) · feedback(토스트)
   ├─ composables/      #   useAmountInput · useToast
   └─ utils/            #   format(금액) · date
```

의존 방향은 `pages → domains → shared` 한쪽으로만 흐릅니다. `shared`는 도메인을 import하지 않습니다.

## 이미지

시안에서 쓰인 사진은 이 저장소에 포함되어 있지 않습니다. 아래 경로에 이미지를 넣으면 자동으로 표시되고,
없으면 그라디언트·핀 아이콘으로 대체됩니다.

```
public/images/hero.jpg                 # 홈 상단 대표 이미지 (경주 동궁과 월지)
public/images/places/<관광지 id>.jpg    # bulguksa, hwangnidan, donggung, cheomseongdae, bomun
```
