# 릴리즈 노트

memoir를 처음 만든 날부터 날마다 무엇을 바꿨는지 적어요. 최신이 맨 위예요.
날짜는 커밋한 날(한국 시간)이고, 괄호 안은 그날의 커밋이에요. 커밋을 누르면 바뀐 코드를 볼 수 있어요.

| 기간 | 한 줄 요약 |
|---|---|
| 12월 1일 ~ 3일 | 실시간(웹소켓), 문의하기, 관리자 화면과 2단계 인증, 공유 링크, 링크 미리보기 카드 |
| 11월 25일 ~ 30일 | PC 앱, 오프라인 편집, 자동 저장·휴지통, 소개 화면과 체험 |
| 11월 19일 ~ 24일 | Spring Boot → Supabase + Vercel 이전, 보안 헤더, 운영 자동화 |
| 11월 17일 ~ 18일 | Spring Boot + MySQL로 처음 만들기, 검색 성능 측정 |

---

## 2026-12-03 (목)

**링크 미리보기(OG) 카드 추가** ([`c6d1d9f`](https://github.com/iokl1004/memoir/commit/c6d1d9f))
- 메신저나 SNS에 memoir 주소를 붙이면 앱 화면이 담긴 카드가 보여요.
- 공유 링크도 같은 카드를 보여 줘서 미리보기로 메모 내용이 새지 않아요.

## 2026-12-02 (수)

**GitHub Actions 액션 버전 올리기** ([`1fcda18`](https://github.com/iokl1004/memoir/commit/1fcda18))
- checkout·setup-node·upload-artifact·download-artifact를 Node 24에서 도는 버전으로 올렸어요. Node 20 지원 종료 경고가 사라졌어요.

**의미 검색 정리 코드 삭제** ([`bf8e83a`](https://github.com/iokl1004/memoir/commit/bf8e83a))
- 의미 검색을 뺀 뒤 기기에 남은 설정과 모델 파일을 지우던 일회성 코드를 지웠어요.

**README 최신화, 릴리즈 노트 추가** ([`36ca3c7`](https://github.com/iokl1004/memoir/commit/36ca3c7))
- README에 실시간, 공유 링크, 문의하기, 관리자 화면을 넣고 테스트 수를 고쳤어요. 이 릴리즈 노트를 처음 만들었어요.

**소개 영상에 실시간 장면 추가** ([`c5ff28d`](https://github.com/iokl1004/memoir/commit/c5ff28d))
- 소개 영상을 118초, 12장면으로 다시 찍었어요. 마지막 두 장면은 PC 창과 휴대폰 창을 나란히 놓고 보여 줘요.
  - 여러 기기 동기화: PC에서 쓰면 휴대폰에, 휴대폰에서 체크하면 PC에 바로 나타나요.
  - 공유 링크: 링크를 휴대폰에서 열고, PC에서 고치면 링크 화면도 바로 바뀌어요.
- 장면 버튼은 6개씩 두 줄이에요(좁은 화면은 4개씩).

**공유 링크 실시간, 의미 검색 빼기** ([`694f280`](https://github.com/iokl1004/memoir/commit/694f280))
- 공유 링크 실시간: 주인이 메모를 고치거나 휴지통에 넣거나 링크를 끄면, 링크로 보던 화면이 바로 다시 읽어요.
- 전날 넣은 AI 의미 검색을 뺐어요. 써 보니 결과가 기대만큼 쓸모 있지 않았는데, 그에 비해 기기마다 모델 파일 약 120MB를 받아야 하고 보안 정책(CSP)도 열어야 했어요. 표, 함수, pgvector를 지우고 CSP를 원래대로 되돌렸어요.
- CI의 DB 테스트를 고쳤어요. 로컬 Supabase에 실시간을 켜고, 메일은 Mailpit으로 보내게 했어요.

## 2026-12-01 (화)

이날 가장 많이 바꿨어요(커밋 14개). 운영자용 기능과 실시간 기능을 한꺼번에 넣었어요.

**관리자 화면** ([`8973b49`](https://github.com/iokl1004/memoir/commit/8973b49), [`0474cd8`](https://github.com/iokl1004/memoir/commit/0474cd8), [`68604e8`](https://github.com/iokl1004/memoir/commit/68604e8))
- `/admin`에서 가입자, 최근 30일 가입, 오늘·이번 주 쓴 사람, 메모·섹션·그림 수, 무료 한도 사용량을 봐요.
- 숫자 칸이나 막대를 누르면 해당 회원 목록(이메일, 가입일, 마지막으로 쓴 때, 메모 수, 용량)이 나와요.
- 읽기 전용이에요. 메모 내용은 어느 함수도 돌려주지 않아요.
- 인증 앱 2단계 인증(TOTP)을 마친 로그인에서만 열려요. 처음에는 QR로 등록하고, 다음부터는 6자리 코드만 넣어요.

**계정과 저장 안정성** ([`e4fb25c`](https://github.com/iokl1004/memoir/commit/e4fb25c), [`71e2ea0`](https://github.com/iokl1004/memoir/commit/71e2ea0))
- 계정 삭제의 패스워드 확인을 15분에 5번으로 제한했어요.
- 오프라인에서 만든 새 메모, 충돌 사본, 되살린 메모를 다시 보내도 서버에 하나만 생겨요(임시 번호 `client_key`).
- 로그인한 상태에서도 `/about`에서 소개 화면을 볼 수 있어요.

**실시간 (웹소켓, Supabase Realtime)** ([`e13c9d1`](https://github.com/iokl1004/memoir/commit/e13c9d1), [`267a86a`](https://github.com/iokl1004/memoir/commit/267a86a), [`86d75e7`](https://github.com/iokl1004/memoir/commit/86d75e7), [`ee1d28f`](https://github.com/iokl1004/memoir/commit/ee1d28f))
- 관리자 화면: 가입이나 메모가 바뀌면 숫자가 바로 바뀌어요.
- 여러 기기 동기화: 한 기기에서 고치면 다른 기기와 탭에 바로 나타나요. 쓰고 있는 메모는 덮어쓰지 않아요.
- 비회원 문의 화면: 새 답장이 오면 바로 보여요.
- 방식은 모두 같아요. DB 트리거가 내용 없는 "바뀌었어요" 신호만 보내고, 화면은 권한 검사를 거쳐 다시 읽어요.
- 웹소켓이 조용히 끊길 때를 대비해, 다시 이어지거나 탭으로 돌아오면 다시 읽어요.

**문의하기** ([`29c323f`](https://github.com/iokl1004/memoir/commit/29c323f), [`56146a7`](https://github.com/iokl1004/memoir/commit/56146a7), [`b0aa1ae`](https://github.com/iokl1004/memoir/commit/b0aa1ae))
- 문의 보내기: 회원은 메모 화면의 "문의", 비회원은 로그인·소개 화면의 "문의하기"로 보내요. 비회원은 캡차를 거치고, 한 시간 횟수 제한이 있어요.
- 문의가 오면 관리자에게 메일로 알려요. 관리자 화면에서 답장해요.
- 회원은 답장을 실시간 대화로 보고 이어 써요. 비회원은 메일 속 링크(`/inquiry`)로 대화를 보고 이어 써요.
- 문의 번호와 상태(답변 대기·답변 완료·해결됨)가 붙어요.

**읽기 전용 공유 링크** ([`b6aaf56`](https://github.com/iokl1004/memoir/commit/b6aaf56))
- 편집기의 "공유"로 링크를 만들면, 받은 사람은 로그인 없이 메모를 읽어요(`/s`).
- 링크를 끄면 바로 막혀요. 다시 켜면 새 링크가 생겨요.
- 열쇠는 서버가 만들고, 링크의 `#` 뒤에 있어서 서버 기록에 남지 않아요.
- 같은 커밋에 AI 의미 검색(브라우저 안 임베딩 모델 + pgvector)도 넣었어요. 다음 날 뺐어요.

**그 밖에** ([`63b6f5c`](https://github.com/iokl1004/memoir/commit/63b6f5c))
- Vercel 빌드에서 패키지 설치 스크립트를 건너뛰었어요(의미 검색 라이브러리가 GPU 파일을 받다 실패해서). 의미 검색을 빼면서 이 설정도 되돌렸어요.

## 2026-11-30 (월)

**체험 모드와 편집 기능** ([`e3c4ca7`](https://github.com/iokl1004/memoir/commit/e3c4ca7))
- `/demo`: 가입 없이 예시 메모로 모든 기능을 써 봐요. 바꾼 내용은 그 탭에만 남고 서버로 보내지 않아요.
- 할 일 목록(체크리스트), 메모 내보내기(섹션별 Markdown과 그림을 zip으로), 단축키 안내(`?` 키)를 넣었어요.
- 메모 옮기기·저장·고정·휴지통 같은 동작을 화면 아래 알림으로 알려요. 조사는 받침에 맞춰요.
- 되돌리기는 이제 메모 옮기기, 순서 바꾸기, 섹션 옮기기에도 돼요.
- 소개 영상에 전체 화면 버튼을 넣었어요.

**소개 영상 다시 찍기** ([`cebb30b`](https://github.com/iokl1004/memoir/commit/cebb30b), [`ac43e10`](https://github.com/iokl1004/memoir/commit/ac43e10))
- 영상을 83초, 10장면으로 다시 찍었어요. 장면 버튼은 5개씩 두 줄로 놓았어요.
- 메모가 없는 계정의 첫 화면에서 편집기가 멈추던 문제를 고쳤어요.
- 1280px 화면에서 체험 중 가입 버튼이 잘리던 문제를 고쳤어요.

## 2026-11-29 (일)

**소개 화면** ([`ff4da3b`](https://github.com/iokl1004/memoir/commit/ff4da3b), [`a913b31`](https://github.com/iokl1004/memoir/commit/a913b31), [`afef62b`](https://github.com/iokl1004/memoir/commit/afef62b))
- 로그인하지 않은 방문자는 소개 화면(`/`)을 먼저 봐요. 로그인과 가입은 `/login`으로 옮겼어요.
- 소개 화면에 이름의 뜻, Windows 앱 다운로드 버튼, 실제 화면을 녹화한 61초 사용 영상(7장면)을 넣었어요.
- 녹화 스크립트(`frontend/scripts/record-demo.mjs`)를 저장소에 넣었어요. 로컬 테스트 계정으로 언제든 다시 찍어요.
- 고친 문제
  - Vercel 경로 설정이 잘못 들어가 배포가 실패하던 문제
  - 휴대폰에서 Windows 버튼이 보이던 문제

## 2026-11-27 (금)

**오프라인 편집** ([`fda1b2c`](https://github.com/iokl1004/memoir/commit/fda1b2c), [`a958853`](https://github.com/iokl1004/memoir/commit/a958853))
- 인터넷이 없어도 메모와 섹션을 쓰고 고치고 지우고 옮겨요. 그림 넣기와 검색도 돼요.
- 이 기기(IndexedDB)에 먼저 저장하고, 연결되면 차례로 서버에 보내요.
- 다른 기기와 충돌하면 둘 다 남겨요("(충돌 사본)").
- 서비스 워커로 인터넷 없이도 앱 화면이 열려요.
- 로그아웃하거나 로그인이 끝나면 이 기기에 남은 메모도 지워요.

**자동 저장, 휴지통, 고정** ([`7a67102`](https://github.com/iokl1004/memoir/commit/7a67102))
- 자동 저장: 쓰기를 멈추면 1초 뒤에 저장해요. 끌 수도 있어요.
- 휴지통: 지운 메모를 30일 동안 보관해요. 알림에서 되돌릴 수 있어요.
- 맨 위에 고정: 고정한 메모는 어떤 정렬에서도 맨 위에 와요.
- 그 밖에
  - Ctrl + K로 검색창으로 가요.
  - 들어오면 마지막으로 고친 메모가 열려요.
  - 목록 맨 아래에 + 버튼이 있어요.

## 2026-11-26 (목)

**Windows PC 앱 (Tauri 2)** ([`9b37fd2`](https://github.com/iokl1004/memoir/commit/9b37fd2), [`a58116f`](https://github.com/iokl1004/memoir/commit/a58116f), [`ae3f41a`](https://github.com/iokl1004/memoir/commit/ae3f41a), [`dca9366`](https://github.com/iokl1004/memoir/commit/dca9366), [`c3c7c8d`](https://github.com/iokl1004/memoir/commit/c3c7c8d))
- 사이트를 독립된 창으로 여는 Windows 앱이에요. 태그를 푸시하면 Actions가 설치 파일을 만들어 Releases에 올려요.
- v1.0.1: 두 번 실행하면 이미 열린 창을 앞으로 가져와요. 창 크기와 위치를 기억해요.
- 릴리스 작업 보안
  - 외부 액션을 커밋 번호로 고정했어요.
  - 쓰기 권한은 올리는 작업에만 줬어요.
  - 버전이 맞는지 확인해요.
  - Cargo.lock을 고정해요.
  - 설치 파일의 SHA-256을 함께 올려요.

## 2026-11-25 (수)

**로그인 편의** ([`ed33079`](https://github.com/iokl1004/memoir/commit/ed33079))
- 아이디 저장과 자동 로그인을 넣었어요. 자동 로그인을 끄면 브라우저를 닫을 때 로그아웃돼요.

## 2026-11-24 (화)

**문서** ([`e9a0df0`](https://github.com/iokl1004/memoir/commit/e9a0df0))
- README에 문제 해결 기록을 썼어요.
  - 검색 1.3초 → 27ms
  - Supabase 이전
  - GitHub Push Protection 문제

## 2026-11-20 (금)

**화면 다듬기** ([`a5ec974`](https://github.com/iokl1004/memoir/commit/a5ec974), [`8dc6730`](https://github.com/iokl1004/memoir/commit/8dc6730))
- README 스크린샷을 Supabase 버전 화면으로 다시 찍었어요.
- 계정 창의 스크롤바가 둥근 모서리를 가리던 문제를 고쳤어요.

## 2026-11-19 (목)

**Spring Boot → Supabase + Vercel 이전** ([`7d34121`](https://github.com/iokl1004/memoir/commit/7d34121))
- 무료로 띄울 서버(Oracle Cloud 한국 리전)를 받지 못해서, 백엔드를 Supabase(서울)와 Vercel로 옮겼어요. 기능과 화면은 그대로예요.
- 권한 검사는 RLS와 트리거로, 그림은 Storage와 서명 주소로 다시 설계했어요.
- 그림 올리기, 계정 삭제, 고아 그림 청소를 Edge Functions로 만들었어요.
- 매일 Actions가 고아 그림을 청소하고 DB와 그림을 암호화해서 백업해요.
- 옮긴 이유와 잃은 것, 얻은 것은 [migration-to-supabase.md](migration-to-supabase.md)에 적었어요.

**보안과 다듬기** ([`2562fbd`](https://github.com/iokl1004/memoir/commit/2562fbd), [`6658a29`](https://github.com/iokl1004/memoir/commit/6658a29), [`04fcde5`](https://github.com/iokl1004/memoir/commit/04fcde5), [`03972bb`](https://github.com/iokl1004/memoir/commit/03972bb), [`f33988c`](https://github.com/iokl1004/memoir/commit/f33988c))
- 보안 헤더(CSP, iframe 금지 등)를 넣었어요.
- 한 사람에 메모 10,000개, 섹션 1,000개까지로 제한했어요.
- 모든 DB 함수의 `search_path`를 비웠어요.
- 캡차를 보이지 않는 방식(Turnstile Invisible)으로 바꿨어요.
- Edge Function이 새 Secret key를 쓰게 했어요.
- 검색 결과에서 메모를 열면 그 메모의 섹션으로 옮겨 가요.

## 2026-11-18 (수)

**메모 정리·편집 확장** ([`83b67d6`](https://github.com/iokl1004/memoir/commit/83b67d6), [`d22c840`](https://github.com/iokl1004/memoir/commit/d22c840))
- 섹션과 메모를 끌어서 옮기고, 여러 개를 골라 한 번에 다뤄요. 우클릭 메뉴도 넣었어요.
- 그림 편집기(TipTap)
  - 붙여넣기와 끌어 놓기로 그림을 넣고, 크기를 조절해요.
  - 큰 그림은 자동으로 줄여요.
  - 본문에서 빠진 그림은 하루 뒤 정리해요.
- 검색창에 입력하는 동안 결과를 미리 보여 줘요.
- 이름 정렬은 숫자 크기 순서(9 → 10 → 22)예요.
- 휴대폰 화면
  - 섹션은 왼쪽 서랍으로 열어요.
  - 섹션 메뉴는 길게 눌러 열어요.
  - 고른 메모는 아래쪽 동작 막대에서 다뤄요.
- 편집기를 필요할 때 불러와서 첫 화면 JS가 680KB에서 262KB로 줄었어요.
- GitHub Actions CI를 붙였어요.

**계정** ([`45f7bc4`](https://github.com/iokl1004/memoir/commit/45f7bc4), [`99bc0f2`](https://github.com/iokl1004/memoir/commit/99bc0f2), [`a46270e`](https://github.com/iokl1004/memoir/commit/a46270e))
- 패스워드 찾기: 메일로 30분짜리 1회용 링크를 보내요. 다시 보내기는 1분 뒤에 돼요.
- 패스워드 변경과 계정 삭제를 넣었어요.
- 로그인을 여러 번 틀리면 캡차를 보여 줘요.

**배포 준비** ([`3fc7d07`](https://github.com/iokl1004/memoir/commit/3fc7d07))
- 운영 설정, jar 하나로 묶기, Docker와 HTTPS, 매일 백업, 남용 막기를 준비했어요.
- Spring 버전의 마지막 커밋이에요. 다음 날 Supabase로 옮겼어요.

## 2026-11-17 (화)

**첫날: Spring Boot + MySQL로 처음 만들기** ([`3441329`](https://github.com/iokl1004/memoir/commit/3441329), [`cc90ed9`](https://github.com/iokl1004/memoir/commit/cc90ed9), [`bb44b8c`](https://github.com/iokl1004/memoir/commit/bb44b8c), [`2cbab39`](https://github.com/iokl1004/memoir/commit/2cbab39), [`eb9be32`](https://github.com/iokl1004/memoir/commit/eb9be32), [`cc66dec`](https://github.com/iokl1004/memoir/commit/cc66dec), [`086acd3`](https://github.com/iokl1004/memoir/commit/086acd3))
- Spring Boot 4 (Java 21), JPA, Security, Flyway, MySQL 8.4, Testcontainers로 시작했어요.
- 회원 가입·로그인(세션, CSRF), 섹션과 메모 API, 키워드·섹션·작성일 검색을 만들었어요.
- React + TypeScript 화면을 3단 배치(섹션, 목록, 편집기)로 만들고, 휴대폰에 맞게 반응형으로 했어요.
- 하위 섹션(단계 제한 없음), 메모 정렬, 직접 정한 순서, 라이트/다크 모드를 넣었어요.

**검색 성능 측정** ([`c7fb385`](https://github.com/iokl1004/memoir/commit/c7fb385), [`af8fe4f`](https://github.com/iokl1004/memoir/commit/af8fe4f))
- 메모 50만 건(사용자 5명 × 10만 건)을 넣고 LIKE와 FULLTEXT(ngram) 검색을 비교했어요.
- 건수는 1,000건까지만 세게 했어요.
- 조건과 단어 빈도를 보고 LIKE와 FULLTEXT 중 빠른 쪽을 고르게 했어요.
- 그래서 가장 느린 검색이 1,337ms에서 27ms가 됐어요.
