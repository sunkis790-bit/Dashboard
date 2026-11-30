# 가계부 (Supabase 로그인 · RLS)

이메일·비밀번호로 로그인해 쓰는 개인 가계부입니다. GitHub Pages에서 바로 열리고,
휴대폰 "홈 화면에 추가"로 앱처럼 실행됩니다.

**주소:** https://sunkis790-bit.github.io/Dashboard/

## 화면

- **로그인** 한 가지입니다. 첫 화면에는 회원가입이 없습니다.
- `sixman` 계정으로 들어가면 첫 화면이 **홈 허브**입니다.
  - **모임방 게시판**: 모임 날짜 · 출석인원 · 모임 내용을 카드로 남기고 수정/삭제합니다.
    `모임 내용`은 글꼴(고딕·명조·둥근·고정폭)·크기(작게·보통·크게·제목)·굵게/기울임/밑줄/
    글머리 목록·글자 색(검정·빨강·파랑·초록·보라)을 넣을 수 있는 서식 편집기입니다.
  - **가계부**: 월 이동, 수입·지출·잔액 요약, 카테고리별 도넛 차트, 내역 목록·필터·검색·정렬,
    `＋ 내역 추가`와 내역을 눌러 수정/삭제.
  - 헤더의 **홈으로** 버튼으로 두 화면을 오갑니다.
- 그 밖의 계정은 홈 허브 없이 **바로 가계부**로 들어갑니다.
- 관리자 계정(정해진 한 주소)으로 로그인했을 때만 헤더에 **회원가입** 버튼이 보입니다.
  그 주소는 코드에 평문으로 두지 않고 솔트를 붙인 SHA-256 해시(`SIGNUP_MAIL_SHA256`)로만 비교합니다.
  새 아이디(영문·숫자와 `._-` 2~32자, `@`가 없으면 `@ledger.local`)와 6자 이상 비밀번호로
  계정을 만들며, **지금 로그인한 세션은 그대로 유지**하고 "새 아이디(OOO) 가입이 완료됐어요"라고 알려 줍니다.

## 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` | 로그인 화면 + 홈 허브 + 게시판 + 가계부 화면 뼈대 + 입력 모달 |
| `styles.css` | 보라색 테마, 로그인 화면, 홈 카드, 게시판 카드, 가계부 목록·차트·모달 |
| `app.js` | Supabase Auth 로그인·세션 갱신·로그아웃, 화면 전환, 게시판·가계부 화면 |
| `ledger-api.js` | 로그인 토큰으로 `public.ledger_entries` 조회/추가/수정/삭제 |
| `board-api.js` | 로그인 토큰으로 `public.meeting_posts` 조회/추가/수정/삭제, 글 서식 HTML 정리(allowlist) |
| `manifest.webmanifest` | PWA 정보 (이름, 아이콘, 테마 색) |
| `sw.js` | 오프라인 캐시 (한 번 열면 인터넷 없이도 화면 표시) |

## 로그인 (Supabase Auth)

- `POST /auth/v1/token?grant_type=password` 로 로그인합니다.
- 회원가입은 관리자 계정으로 로그인한 상태에서 연 **회원가입** 창이 `POST /auth/v1/signup` 을 부릅니다.
  가입 응답의 세션은 저장하지 않아 지금 로그인한 사람이 바뀌지 않습니다.
- `access_token`·`refresh_token`은 브라우저 `localStorage`(`ledger-auth-session-v1`)에만 저장합니다.
  만료 전(1분 이내)이면 `grant_type=refresh_token`으로 자동 갱신하고, 갱신에 실패하면 로그인 화면으로 돌아갑니다.
- 헤더의 **로그아웃**은 `/auth/v1/logout`으로 세션을 끝내고 기기 저장값을 지웁니다.

## 데이터 (Supabase)

- 표: `public.ledger_entries`
  (`id` uuid PK, `user_id` uuid default `auth.uid()`, `entry_date`, `entry_type` expense|income,
  `category`, `title`, `amount` integer, `payment_method`, `memo`, `created_at`)
- 표: `public.meeting_posts`
  (`id` uuid PK, `user_id` uuid default `auth.uid()`, `meeting_date` date, `attendance` text,
  `content` text, `created_at`·`updated_at` timestamptz)
- `content`에는 서식 있는 HTML을 그대로 저장합니다(스키마는 그대로). 저장 전과 화면에 그리기 전에
  `board-api.js`의 `sanitizeHtml`을 거쳐 허용 태그(`b, strong, i, em, u, s, ul, ol, li, p, div, br, span, font`)와
  허용 스타일(`font-family, font-size, color, font-weight, font-style, text-decoration`)만 남깁니다.
  `<script>`·`on*` 속성·`javascript:`·`<img>` 등은 버리고, 모르는 태그는 글자만 남깁니다.
  예전에 줄바꿈(`\n`)만 있던 글은 화면에서 `pre-wrap`으로, 수정할 때는 `<br>`로 바꿔 보여 줍니다.
- **RLS**: `authenticated` 역할만, `auth.uid() = user_id` 조건으로 SELECT·INSERT·UPDATE·DELETE.
  `anon` 역할은 표 권한이 없어 읽기·쓰기가 모두 거부됩니다.
- Supabase URL과 publishable key는 `app.js`에 들어 있습니다. publishable key는 공개되어도 되는 키이고,
  실제 데이터 접근은 로그인 토큰 + RLS로 막습니다. (service_role 키는 절대 넣지 않습니다.)

## 고칠 때

- 파일을 고치면 `sw.js`의 `CACHE` 이름(`ledger-dashboard-v16` …)과 `index.html`·`sw.js`의
  `?v=` 숫자를 **함께** 올립니다. 그래야 기존 방문자도 새 화면을 받습니다.
- 화면 이름: `sixman`은 홈 **6남 선교회**, 게시판 **모임방 게시판**, 가계부 **6남 선교회 가계부**입니다.
  다른 계정은 **가계부**입니다. (`app.js`의 `TITLE_*`)
- Supabase 프로젝트 `Dashboard`: https://supabase.com/dashboard/project/acgenglwpzawpljpchog
