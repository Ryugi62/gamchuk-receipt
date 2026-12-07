# SPEC — 감축 영수증 (Gamchuk Receipt)

## 목적
탄소감축 토큰증권의 배당 근거(감축량)를 투자자가 직접 대조할 수 있게, 선박 연료절감 설비의 1시간 **구간** 계측을 솔라나에 앵커하고, 교차 검증에 걸린 구간은 **보류** → **검증기관** 서명 시 **해제** → **판매** → **정산**, 30일 안에 해제되지 않으면 **제외**하는 규칙을 솔라나 프로그램이 강제한다.

## 유비쿼터스 언어 (코드 이름과 1:1)
| 원고 낱말 | 코드 | 뜻 |
|---|---|---|
| 구간 | `Period` / `period` | 설비 1곳·1시간 계측 묶음. 주소 = PDA(`config`, 설비 ID, 시작 시각) |
| 앵커 | `anchor_batch` / `Anchored` | 게이트웨이가 서명한 구간 루트를 체인에 기록 |
| 통과 / 보류 | `Passed` / `Held` | 교차 검증 결과(`close_period`) |
| 해제 | `release_hold` / `Released` | 검증기관 서명, 마감 후 30일(2,592,000초) 이내만 |
| 제외 | `isExcluded` / `is_excluded` | 보류가 30일 + 이의 14일 지나도록 해제되지 않음 — 되살릴 수 없음 |
| 판매 | `record_sale` / `Sold` | 등록부 일련번호를 1회만 기록(같은 번호 두 번째는 거부) |
| 정산 | `settle` / `Settled` | 계좌관리기관(수탁) 입금 확인 서명이 있어야 배당 풀에 합산, 구간당 1회 |
| 검증기관 | `verifier` | 보류 해제 권한자 |
| 게이트웨이 | `gateway` | 계측기 직결 신호에 서명하는 선내 장치 |
| 수탁(계좌관리기관) | `custodian` | 정산(입금 확인) 권한자 |

## 숫자 성공 조건
1. 데브넷에 배포된 Anchor 프로그램 1개, 원고 장 9 지시문 5개(`anchor_batch`·`close_period`·`release_hold`·`record_sale`·`settle`) + 설정 지시문 `initialize` 1개.
2. 상태 전이·권한 위반·재청구·30일 경계 테스트 ≥ 8개 통과(Rust 단위 + 로컬 검증기 통합).
3. 데브넷 트랜잭션 서명 ≥ 3개 영수증(배포 주소 포함).
4. 공개 데모 URL 1개 — 비로그인·지갑 없이 3시나리오 버튼, 원고 장 8 숫자(1,000 / 920 / 80 / 50 / 30 → 배당 16,560,000원) 재현, 심사자가 연료 값을 직접 바꿔 넣는 입력칸.
5. 공개 실데이터(DataBio 어선 센서, Zenodo 3563390, CC BY 4.0) 위 합성 이상치 주입 시험 → 유형별 탐지율·정상 구간 오탐률 숫자(시험 코드·출처 URL·열람일).
6. README·데모 속 숫자는 시험 산출 JSON에서 읽는다(손으로 옮겨 적지 않는다).

## Given / When / Then
- G 게이트웨이 키가 아닌 서명자 / W `anchor_batch` / T `NotGateway`로 거부(서명 없는 값은 영수증 불가).
- G 같은 설비·같은 시작 시각 구간이 이미 있음 / W 다시 `anchor_batch` / T 거부(PDA 이미 존재).
- G 앵커된 구간, 연료가 출력·속도와 물리 불일치 / W 교차 검증 → `close_period(hold=true)` / T `Held`.
- G 감축량이 음수인 구간 / W `close_period(hold=true)` / T `Passed`(음수는 보류로 미루지 않고 즉시 차감).
- G `Held` 구간, 마감 후 정확히 30일 / W 검증기관 `release_hold` / T `Released`. 30일 + 1초 / T `HoldExpired` 거부.
- G `Held` 구간 / W 검증기관이 아닌 서명자 `release_hold` / T `NotVerifier`.
- G `Held` 구간 / W `record_sale` / T `InvalidTransition`(보류분은 해제 전 판매 불가).
- G 일련번호 S로 이미 판매된 구간 / W 다른 구간에 같은 S로 `record_sale` / T 거부(일련번호 계정 이미 존재).
- G `Sold` 구간 / W 수탁이 `settle` 두 번 / T 두 번째 `InvalidTransition`(재청구 차단), 배당 풀은 1회분만 증가.
- G `Sold` 구간 / W 수탁이 아닌 서명자 `settle` / T `NotCustodian`.
- G 구간 계측 원본 / W 게이트웨이 서명 뒤 값 1개 변경 / T 데모가 「영수증 거부: 서명 불일치」.

## 비목표
- 실제 선박 현장 장비·게이트웨이 하드웨어, 실제 등록부·수탁 계좌 연동(서명 키로 대역 — 데모 첫 화면에 밝힘).
- 교차 검증 엔진의 온체인 실행(오프체인 순수 함수, 결과만 `close_period`로 기록).
- 토큰 발행·보유자 청구 지시문, 메인넷 배포, 결제.

## 아키텍처
- `domain/` 순수 함수(JS ESM): 교차 검증 규칙·구간 장부 상태 전이·배당 계산. 프레임워크·I/O 모름. 데모(브라우저)와 시험(node:test)·주입 실험이 같은 파일을 import.
- `programs/gamchuk_receipt/src/rules.rs` 순수 Rust 상태 전이(anchor 모름) ← `lib.rs`(Anchor 어댑터).
- `application/` 시나리오 조립 · `adapters/` 서명(tweetnacl)·CSV · `web/`(정적 데모) · `scripts/`(데브넷 시나리오·실험).

## 빌드 수단 — 3안 맞대기 (2026-12-07 21:4x 판정)
| 안 | 내용 | 성공 확률 | 판정 |
|---|---|---|---|
| (a) 솔라나 플레이그라운드 beta.solpg.io | 브라우저 IDE 빌드·배포 | 45% — 화면 조작 반복, 테스트 ≥8 실행·로그 회수가 약함 | 대안 |
| (b) GitHub Codespaces | 원격 컨테이너 | 15% — gh 토큰에 `codespace` 범위 없음(실측: 범위 gist·read:org·repo·workflow), 범위 추가는 브라우저 재인증 필요 | 버림 |
| (c) GitHub Actions(공개 레포 무료 러너) | 푸시마다 빌드·Rust 단위·`anchor test` 로컬 검증기, 수동 실행으로 데브넷 배포 | 70% — 스크립트로 재현, 로그 실측 | **채택** |
로컬 rustup·solana·anchor 설치 0(맥 여유 19GB·16GB RAM).

## 데브넷 SOL
공개 RPC `requestAirdrop` = 410 폐쇄(실측). 공식 faucet은 「AI agents should not use this faucet」 → 사람 몫 1행동 티켓. 그 전까지 배포 외 전부(빌드·테스트·데모·실험)를 진행한다.
