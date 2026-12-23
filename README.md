# EnjoyTrip FrontEnd

여행 예산을 세우고, 여행 중 쓴 돈을 기록하고, 여행이 끝나면 결산해 보는 모바일 웹앱입니다.
"여행은 자유롭게, 소비는 한눈에."

- 여행마다 전체 예산과 가고 싶은 장소별 예상 비용을 정하고, 쓴 돈을 장소나 공통 비용(교통·숙박·기타)에 기록합니다.
- 관광지 정보는 한국관광공사 TourAPI 데이터를 백엔드가 모아 둔 것을 씁니다.
- 영수증 사진으로 기록하기, 예산 알림과 웹 푸시, 결산 리포트, AI 여행 도우미를 제공합니다.

이 저장소는 프론트엔드(Vue 3 SPA)입니다. 백엔드는 [TripBudgetPlanner_BE](https://github.com/JEHY1/TripBudgetPlanner_BE)에 있으며,
Spring Boot와 MySQL로 인증, 여행·예산·지출, 영수증 OCR, 알림과 웹 푸시, 리포트, 챗봇 API를 제공합니다.

## 목차

- [기능](#기능)
- [기술](#기술)
- [로컬 실행](#로컬-실행)
- [배포](#배포)
- [문서](#문서)

## 기능

> 스크린샷은 로컬 백엔드와 새 DB, 시험 계정으로 찍었습니다. 관광지는 백엔드의 로컬 시드(가짜 데이터), 챗봇 답은 백엔드의 모의 AI, 교통 운임, 공연, 입장료는 가짜 외부 API 서버의 값입니다.

### 1. 가입과 로그인

아이디, 닉네임, 비밀번호로 가입하고 바로 시작합니다. 로그인하지 않으면 모든 화면이 로그인으로 보내고,
로그인 뒤에는 원래 가려던 화면으로 돌아갑니다. 세션이 끝나면(만료, 다른 탭에서 로그아웃이나 탈퇴) 로그인 화면으로 보냅니다.
새로 가입한 사람은 홈에서 모든 기능을 소개하는 2분 안팎의 튜토리얼을 봅니다(`tutorialCompleted`가 `false`일 때만). 실제 화면의 항목을 하나씩 밝게 보여 주며, 꺼진 기능은 빼고
(여행 도우미, 함께하기, 비용 찾기의 교통 운임·공연·입장료, 웹 푸시),
보는 동안 뒤의 화면은 눌리지 않습니다. 끝까지 보거나 건너뛰면 `PUT /users/me/tutorial-completion`으로 남기고, "계정"의 "튜토리얼 다시 보기"(`/?tour=1`)로 언제든 다시 볼 수 있습니다.

<img src="docs/screenshots/01-register.png" alt="회원가입 화면" width="260">

### 2. 여행 만들기

이름과 대표 지역 → 가는 날·오는 날 → 전체 예산의 3단계로 만듭니다. 예산은 "미정"으로 두고 나중에 정해도 됩니다.
여행은 여러 개 만들 수 있고 상단의 여행 이름을 눌러 바꿉니다. 결산 전 여행은 이름·기간·지역을 고칠 수 있습니다.

여러 명이 함께 쓰는 여행에서는 지출, 장소, 예산을 모두 함께 고칩니다. 여행 정보 변경, 삭제, 결산, 재개, 내보내기는 만든 사람만 합니다.
함께하는 사람은 홈의 카드에서 보고, 지출에는 기록한 사람(돈을 낸 사람이 아님)을 표시합니다. 화면에 다시 돌아오면 30초 간격으로 최신 내용을 다시 읽습니다.

만든 사람은 홈의 "함께하기"에서 로그인 아이디를 정확히 입력해 초대합니다(초대 중인 사람까지 8명). 받은 사람은 알림이나 알림함의 "받은 초대"에서 참여하거나 거절합니다.
가입하지 않은 사람은 초대 링크로 부릅니다. 링크 하나로 한 명만, 7일 안에 참여할 수 있습니다. 토큰은 주소의 `#` 뒤에만 두고, `/invite`가 열리면 라우터보다 먼저 sessionStorage로 옮긴 뒤 주소에서 지웁니다(`src/app/inviteEntry.js`).
`GET /trip-sharing`이 없거나 꺼진 백엔드에서는 초대 입구를 숨기고, 꺼져 있어도 멤버 목록과 나가기, 초대 취소는 그대로 됩니다.

<img src="docs/screenshots/02-new-trip-budget.png" alt="새 여행 만들기의 예산 입력 단계" width="260">

### 3. 홈

여행 기간과 며칠째인지, 남은 예산과 남은 날 하루에 쓸 수 있는 금액, 바로가기, 담은 장소와 최근 소비를 한 화면에 보여 줍니다.
여행이 하나도 없으면 "첫 여행 만들기"와 받은 초대, 여행 도우미를 보여 줍니다. 여행이 있어야 쓰는 화면을 열면 홈으로 돌려보냅니다.

<img src="docs/screenshots/03-home.png" alt="홈 화면" width="260">

### 4. 탐색과 장소 담기

지역 탭, 유형 칩(관광지·문화시설·음식점·숙박·축제 등), 이름 검색으로 관광지를 찾습니다. 장소를 누르면 상세 시트에서
소개와 주소를 보고, 이곳에 쓸 예상 비용을 정해 내 여행에 담습니다. 관광 정보와 사진에는 "한국관광공사(TourAPI)" 출처를 함께 표시합니다.
담은 장소는 방문 완료로 표시할 수 있고, 원본에서 사라진 장소는 따로 안내합니다.

<img src="docs/screenshots/04-explore.png" alt="탐색 화면" width="260"> <img src="docs/screenshots/05-place-sheet.png" alt="장소 상세와 담기 시트" width="260">

### 5. 예산 관리

전체 예산과 장소별 예상 비용, 여행 공통 비용(교통비·숙박비·기타)을 한 화면에서 보고 키패드 시트로 고칩니다.
배정한 금액과 미배정 금액, 항목마다 쓴 돈을 막대로 보여 주고, 예상보다 많이 쓴 항목은 색으로 구분합니다.

<img src="docs/screenshots/06-budget.png" alt="예산 관리 화면" width="260">

### 6. 소비 기록과 내역

금액을 먼저 넣고, 어디에 썼는지(담은 장소 또는 공통 비용), 소비 유형, 날짜, 메모를 고르는 2단계 기록입니다.
내역 화면은 날짜(여행 n일차)별로 묶어 보여 주고 유형 필터와 장소·상호·메모 검색을 지원합니다. 기록을 누르면 고치거나 지울 수 있습니다.

<img src="docs/screenshots/07-record.png" alt="소비 기록 2단계" width="260"> <img src="docs/screenshots/08-history.png" alt="소비 내역 화면" width="260">

### 7. 영수증으로 기록하기

카메라나 앨범에서 영수증 사진(JPG·PNG·WebP)을 올리면 백엔드가 OCR로 금액·날짜·상호를 읽고, 사용자가 확인·수정한 뒤 소비로 확정합니다.
읽지 못한 값이나 신뢰도가 낮은 값은 "확인 필요"로 표시하고, 이미 올린 영수증과 비슷하면 중복 경고를 띄웁니다.
처리 중이거나 확정 전인 영수증은 서버 목록에서 이어서 처리합니다.

<img src="docs/screenshots/09-receipt-review.png" alt="영수증 확인 화면" width="260">

### 8. 알림과 웹 푸시

일일 소비 리포트(여행 중 매일 23시), 예산 80% 사용, 예산 초과, 하루 권장액 초과 알림을 앱 안 알림함에서 봅니다.
계정 화면에서 알림 종류별로 켜고 끌 수 있고, 웹 푸시를 켜면 앱을 닫아도 이 기기로 받습니다.
푸시를 누르면 해당 여행의 리포트나 예산 화면으로 바로 이동합니다. iPhone·iPad는 홈 화면에 추가한 앱에서만 웹 푸시를 받습니다.

<img src="docs/screenshots/10-notifications.png" alt="알림함" width="260"> <img src="docs/screenshots/11-account-notification-settings.png" alt="계정 화면의 알림 설정" width="260">

### 9. 중간 점검과 결산 리포트

여행 중에는 중간 점검, 결산을 확정한 뒤에는 최종 리포트를 보여 줍니다. 최초 계획 대비 아끼거나 넘긴 금액,
유형별(도넛 차트)·장소별·일자별(막대 차트) 소비, 방문한 장소를 봅니다. 결산한 여행은 예산을 볼 수만 있고, 필요하면 다시 시작할 수 있습니다.

<img src="docs/screenshots/12-report-midpoint.png" alt="중간 점검 리포트" width="260"> <img src="docs/screenshots/13-report-final-daily.png" alt="최종 결산의 일자별 소비" width="260">

### 10. 여행 도우미 챗봇

고른 여행의 지역·기간·담은 장소·남은 예산을 바탕으로 AI가 장소와 축제를 추천하고, 날씨 예보와 앱 사용법을 알려 줍니다.
대화는 여행마다 하나씩 이어지고, 여행 없이 묻는 대화도 따로 있습니다.
추천 카드에서 바로 여행에 담을 수 있고, 대화 지우기, 하루 질문 한도 표시, 처음 쓸 때의 이용 안내를 제공합니다.
여행이 없어도 쓸 수 있습니다.

<img src="docs/screenshots/14-chatbot.png" alt="여행 도우미 챗봇" width="260">

### 11. 계정과 회원 탈퇴

닉네임과 비밀번호를 바꾸고 로그아웃합니다. 회원 탈퇴는 지워지는 내용을 안내하고 비밀번호와 마지막 확인을 거쳐 진행하며,
탈퇴가 끝나면 이 기기에 남은 기록과 다른 탭의 화면도 정리합니다.

<img src="docs/screenshots/15-withdrawal.png" alt="회원 탈퇴 안내" width="260">

### 12. 비용 찾기: 교통

홈의 바로가기 "비용 찾기"로 엽니다. 백엔드에서 켜 둔 기능에 따라 "교통" 옆에 "공연"과 "입장료" 탭을 따로 보여 주고, 둘 다 꺼져 있거나 그 기능이 없는
이전 백엔드면 교통비 비교 화면만 보여 줍니다. 가는 날과 오는 날을 하루씩 고르면 고속버스·시외버스·기차의 공식 기준 운임(국토교통부 TAGO)을 적은 순으로
비교합니다. 조회 범위보다 먼 날짜는 오늘 요금을 "참고"로 표시합니다. 국내선은 비교하지 않고 공식 예매처 링크와 직접 입력만 제공합니다.
고른 금액에 인원을 곱해 보여 주고, 교통비 예산의 전후 금액을 확인한 뒤에만 더합니다. 백엔드의 운임 조회가 꺼져 있어도 직접 입력은 됩니다.

<img src="docs/screenshots/16-transport.png" alt="교통비 비교 화면" width="260">

### 13. 비용 찾기: 공연

여행 기간에 열리는 공연을 비용이 적은 순으로 찾습니다. 기간은 여행 날짜로 시작하고 한 번에 14일까지 바꿔 찾을 수 있으며, 여행 날짜는 바뀌지 않습니다.
요금은 "~원부터", "무료", "요금 확인 필요"로 나눠 보여 주고, 상세에서 요금 안내 원문과 예매·안내 링크를 확인합니다. 등록된 공연만 나옵니다.
담은 공연은 관광지처럼 "담은 장소"에 들어갑니다. 요금 안내에서 읽은 금액은 제안만 하고, 1명 금액과 인원을 곱한 합계의 전후를 확인한 뒤에만 예상 비용으로 저장합니다.
공연을 보여 주는 화면에는 "공연정보 출처: 한국문화정보원(한눈에보는문화정보)"를 표시합니다.

<img src="docs/screenshots/17-performance.png" alt="공연 찾기 화면" width="260">

### 14. 비용 찾기: 입장료

여행에 담은 관광지, 문화시설, 축제, 공연의 요금을 고른 기간(한 번에 14일까지) 안에서 비용이 적은 순으로 보여 줍니다. 기간을 바꿔도 여행 날짜는 바뀌지 않습니다.
"무료"와 "요금 확인 필요"를 구분하고 요금 안내 원문과 확인한 때를 함께 보여 줍니다. 읽지 못한 곳은 금액을 직접 넣습니다. 쉬는 날은 확인하지 않습니다.
백엔드가 한 번에 다 확인하지 못하면 네 번까지 저절로 이어 받고, 그 뒤에는 "이어서 확인"을 눌러야 합니다. 탭을 떠나거나 앱이 가려지면 멈춥니다.
금액은 공연처럼 1명 금액과 인원, 전후 금액을 확인한 뒤에만 예상 비용으로 저장합니다. 보여 주는 장소에 맞춰 한국관광공사(TourAPI)와 한국문화정보원 출처를 표시합니다.

<img src="docs/screenshots/18-place-fees.png" alt="담은 장소의 입장료 화면" width="260">

## 기술

| 구분 | 사용 |
| --- | --- |
| 프레임워크 | Vue 3.5 (`<script setup>`), TypeScript 5.7 (챗봇, 교통비 비교, 공연 찾기, 입장료는 JS + JSDoc) |
| 빌드 | Vite 6, vue-tsc |
| 상태 | Pinia 2 |
| 라우팅 | Vue Router 4 (HTML5 history) |
| 테스트 | Vitest 3 + jsdom |
| PWA | Web App Manifest, 서비스 워커(`public/sw.js`, 웹 푸시 전용) |
| 배포 | Docker(Caddy 2 이미지), GitHub Actions, GHCR |

런타임 의존성은 `vue`, `vue-router`, `pinia` 셋뿐이며 차트와 아이콘도 직접 그립니다.

### 폴더 구조

"종류(components/hooks)"가 아니라 "역할(화면 · 도메인 · 공용)"로 나눕니다. 함께 수정되는 코드는 같은 폴더에 둡니다.

```
src/
├─ app/        # 진입·조립: 라우터와 인증 가드, 레이아웃, 전역 스타일, 세션 만료·탈퇴·bfcache 처리
├─ pages/      # 라우트 단위 화면. 그 화면에서만 쓰는 컴포넌트·composable을 함께 둔다
│              #   auth, home, explore, history, report, budget, record, receipt,
│              #   new-trip, done, notifications, chat, account, costs
├─ domains/    # 여러 화면이 공유하는 도메인: API 함수, Pinia 스토어, 계산, 공용 컴포넌트
│              #   auth, trip, place, budget, expense, receipt, report, notification, chat, transport,
│              #   performance, sharing, tutorial
└─ shared/     # 도메인을 모르는 공용 코드
   ├─ api/          # fetch 래퍼(client.ts), Idempotency-Key와 재전송(idempotency.ts)
   ├─ components/   # 아이콘, 상단바·하단탭, 키패드·칩·탭·인원, 바텀시트·확인 시트, 토스트
   ├─ composables/  # 금액 입력, 필드 오류, 단계 라우팅, 나가기 확인, 토스트
   └─ utils/        # 금액·날짜(Asia/Seoul) 형식
```

의존 방향은 `pages → domains → shared` 한쪽으로만 흐릅니다.

### 설계 요점

- **상태 관리**: 도메인별 Pinia 스토어(`tripStore`, `authStore`, `notificationStore`, `chatStore` 등)가 서버 데이터를 들고, 화면은 스토어와 composable만 씁니다.
  사용자가 바뀌거나 세션이 끝나면 여행·알림 상태를 비웁니다. `localStorage`에는 마지막으로 고른 여행 같은 사용자별 화면 상태만 둡니다.
- **API 호출**: `shared/api/client.ts`의 `apiRequest` 하나로 부릅니다. 주소는 `VITE_API_BASE_URL`(기본 `http://localhost:8080/api/v1`)입니다.
  - access token은 메모리에만 두고, refresh token은 백엔드가 주는 HttpOnly 쿠키입니다. 401이면 `POST /auth/refresh`(`X-Refresh-Request: 1`)로 한 번 갱신해 다시 보내고, 동시에 여러 요청이 401이어도 갱신은 한 번만 합니다.
  - 오류는 RFC 9457 Problem Details의 `code`로만 분기하고, 서버의 `detail` 문장은 화면에 쓰지 않습니다.
  - 생성 요청(소비 기록, 영수증 확정, 교통비 더하기 등)은 의도마다 `Idempotency-Key`를 만들고, 결과가 불확실한 오류(네트워크, 429, 502~504)만 같은 키로 1/2/4/8초 간격 재전송합니다. 공연 담기는 자동으로 다시 보내지 않고, 결과를 모르면 사용자가 다시 누를 때 같은 키를 씁니다. 수정은 `If-Match`(ETag)로 충돌을 막습니다.
- **PWA와 서비스 워커**: `manifest.webmanifest`로 홈 화면에 추가할 수 있습니다. 서비스 워커는 웹 푸시 표시, 알림 클릭 이동(`/push-open`), 구독 변경 알림만 맡고 오프라인 캐시는 하지 않습니다.
- **보안**: 로그아웃 뒤 뒤로 가기(bfcache)로 이전 사용자 화면이 보이지 않도록 돌아올 때 세션을 다시 확인합니다. 리다이렉트는 같은 사이트 경로만 받습니다. `VITE_` 값은 공개 JS에 들어가므로 비밀을 넣지 않습니다.
- **접근성**: 선택 목록은 `role="radio"`/`aria-checked`, 아이콘 버튼은 `aria-label`, 시트는 열고 닫을 때 포커스를 옮기고, 오류는 해당 입력 칸으로 스크롤·포커스합니다.
- **작은 화면**: 휴대폰 화면 기준으로 만들고, 768px 이상 데스크톱에서는 360×800 휴대폰 프레임 안에 보여 줍니다. 금액은 숫자 키패드로 입력합니다.

## 로컬 실행

필요: Node.js 24(CI와 Dockerfile은 24.18.0), npm

```bash
npm ci
npm run dev          # http://localhost:5173
npm test             # 단위 테스트(vitest run)
npm run type-check   # vue-tsc
npm run build        # 타입 체크 + 프로덕션 빌드(dist/)
npm run preview      # 빌드 결과 미리 보기
```

### 환경 변수

| 이름 | 로컬 기본값 | 배포 이미지 | 설명 |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:8080/api/v1` | `/api/v1` | API 주소. 같은 도메인에서 제공하면 상대 경로를 쓴다 |

로컬 기본값을 쓰면 따로 `.env`를 만들 필요가 없습니다. 바꿀 때는 `.env.local`(커밋하지 않음)에 넣습니다.

### 백엔드와 함께 띄우기

1. [백엔드 저장소](https://github.com/JEHY1/TripBudgetPlanner_BE) README의 "로컬 개발 실행"대로 로컬 MySQL에 빈 DB를 만들고 `.env`를 채운 뒤 `local` 프로필로 띄웁니다(`http://localhost:8080`).
   - TourAPI 키가 없으면 `LOCAL_SEED_ENABLED=true`로 가짜 관광지를 넣을 수 있습니다.
   - AI·기상청 키 없이 챗봇까지 보려면 백엔드 README의 "챗봇을 모의 AI로 실행"(`ChatMockApplication`)을 씁니다. 관광지 시드도 함께 들어갑니다.
2. 이 저장소에서 `npm run dev`를 실행하고 `http://localhost:5173`(또는 `http://127.0.0.1:5173`)으로 엽니다.
   백엔드 `local` 프로필의 CORS·쿠키 허용 origin이 이 두 주소라서, 다른 포트로 열면 요청이 막힙니다.

## 배포

`master`에 merge하면 운영에 자동으로 배포됩니다. 흐름은 `.github/workflows/ci.yml`에 있습니다.

```
PR         : check(npm ci → build → test) + image(linux/arm64 이미지 빌드·검사, push 안 함)
master push: check → publish(이미지 빌드·검사 → GHCR push) → deploy-configured → deploy(SSH로 VM 배포)
```

- **check**: Node 24.18.0에서 `npm ci`, `VITE_API_BASE_URL=/api/v1`로 `npm run build`, `npm test`.
- **이미지**: `Dockerfile`은 Node 이미지에서 빌드하고, Caddy 이미지의 `/srv`에 `dist`만 넣습니다. Caddyfile은 들어 있지 않고 배포할 때 백엔드 저장소의 `deploy/Caddyfile`을 마운트합니다.
  `.github/scripts/build-image.sh`가 linux/arm64 이미지를 빌드하고, 실행하지 않은 채 플랫폼, `/srv` 필수 파일, `.env`나 소스가 섞이지 않았는지 검사합니다.
- **publish**: 검사를 통과한 이미지를 `ghcr.io/jehy1/tripbudgetplanner-fe:<커밋 SHA>`로 올립니다. 일시적으로 실패하면 최대 3번 시도하고(10초, 30초 대기), 권한 오류는 바로 실패합니다.
- **deploy**: 배포 secrets가 모두 있고 그 커밋이 아직 `master` 최신일 때만, SSH로 VM의 배포 스크립트에 `fe <커밋 SHA>`를 넘깁니다.
  VM이 이미지를 바꿔 띄우고 헬스체크하며, 실패하면 이전 이미지로 되돌리고 job도 실패합니다. 배포는 한 번에 하나씩, 중간 취소 없이 진행하고 오래된 커밋은 건너뜁니다.
- **운영 구성**: VM의 Caddy가 HTTPS와 보안 헤더를 맡고, 정적 파일(SPA는 `index.html`로 대체, `/assets/*`는 1년 캐시)을 내보내며 `/api/v1/*`만 백엔드로 넘깁니다. FE와 API가 같은 도메인이라 CORS가 필요 없습니다.

| Actions secret | 필수 |
| --- | --- |
| `DEPLOY_SSH_HOST` | 예 |
| `DEPLOY_SSH_USER` | 예 |
| `DEPLOY_SSH_PRIVATE_KEY` | 예 |
| `DEPLOY_SSH_KNOWN_HOSTS` | 예 |
| `DEPLOY_SSH_PORT` | 아니요(없으면 22) |

필수 값이 하나라도 없으면 실패하지 않고 배포만 건너뜁니다. VM 준비와 값 만드는 방법은 백엔드 저장소의 `docs/배포_안내서.md`에 있습니다.

로컬에서 배포 이미지를 만들어 볼 때:

```bash
docker buildx build --platform linux/arm64 --load -t tripbudgetplanner-fe:local .
```

## 문서

- [요구사항 명세서](docs/요구사항_명세서.md)
- [화면 설계서](docs/화면_설계서.md) ([PDF](docs/화면_설계서.pdf))
- [API 명세 초안](docs/API_명세_초안.md)
- [FE 인증 연동 가이드](docs/FE_인증_연동_가이드.md)
- [FE·BE API 계약: 영수증, 알림, 멱등성](docs/FE_BE_API_계약_영수증_알림_멱등성_명세.md)
- [데이터 모델 및 배치 명세](docs/데이터_모델_및_배치_명세.md)
