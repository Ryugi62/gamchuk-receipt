# 감축 영수증 (Gamchuk Receipt)

**데모(지갑·로그인 없이): https://ryugi62.github.io/gamchuk-receipt/**

탄소감축 토큰증권은 「감축량」이 배당의 근거입니다. 감축 영수증은 계측기 서명 → 1시간 구간 앵커 → 같은 시각 계측기끼리 맞대기 → 걸린 구간은 버리지 않고 **보류** → 검증기관이 30일 안에 서명하면 **해제·판매·정산**, 못 하면 **제외**하는 규칙을 솔라나 프로그램이 강제합니다. 배당 재원은 감축량이 아니라 정산 완료된 판매대금이고, 한 구간은 한 번만 정산됩니다.

> 부산 블록체인 해커톤 2026 · Busan RWA 트랙 출품작. 명세는 [SPEC.md](SPEC.md).

## 데모에서 직접 눌러 보는 것
1. **서명 없는 값 넣기** → 영수증 거부 (게이트웨이 ed25519 서명과 값의 바이트가 다르면 장부에 안 들어감)
2. **서명은 정상인데 연료 20% 적게** → 보류 (연료 유량계 ↔ 축출력계 연료소비율이 같은 부하대 기준 밖)
3. **검증기관 서명** → 해제 → 교정 보정 → 판매 → 정산 (31일째 서명은 거부)

데모의 계측값은 실제 공개 데이터, 게이트웨이·검증기관 키는 브라우저에서 만든 시험용 키, 감축량 기준선(235 g/kWh)과 단가(이번 회차 톤당 2만 원, 보류에서 풀린 구간은 다음 회차 톤당 2만 1천 원)는 가정입니다.

## 공개 실데이터 시험 (results/injection.json에서 자동)
데이터: DataBio fishing vessel sensor data, ship_1 — 10초 간격 1개월, 259,503행 ([Zenodo 10.5281/zenodo.3563390](https://zenodo.org/records/3563390), CC BY 4.0, 열람 2026-12-07). 1시간 구간으로 묶어 앞 40%로 기준선, 뒤 60% 중 기관 가동 구간 276개로 판정.

| 넣은 이상 | 보류율 |
|---|---|
| 정상 구간 (오보류) | 0.7% (276개 중 2) |
| 연료 20% 과소 (서명 정상·값 틀림) | 93.4% |
| 연료 10% 과소 | 93.4% |
| 축출력계 15% 과대 | 94.9% |
| 연료·출력 동시 20% 과소 | 48.2% (보조 경고 포함 82.1%) |
| 연료계 평탄 20분 | 99.6% |
| 결측 30% | 100% |
| 한 표본 3배 튐 | 93.4% |

한계: 어선·2017년 데이터(부산 실증 선종이 아님). 연료와 출력을 함께 조작하면 연료↔출력 비교로는 덜 잡혀서, 속도·회전수 보조 경고와 검증기관 월 표본 점검이 그 몫을 맡습니다.

## 솔라나 프로그램 (`programs/gamchuk_receipt`, Anchor 0.31)
지시문 5개 — `anchor_batch`(게이트웨이 서명 구간 앵커, PDA = 설비·시작 시각) · `close_period`(통과/보류, 음수 구간은 즉시 차감) · `release_hold`(검증기관, 30일 넘으면 `HoldExpired`) · `record_sale`(등록부 일련번호 1회) · `settle`(수탁 입금 확인 → 배당 풀 1회 합산) + 설정 `initialize`.
- 규칙은 `src/rules.rs` 순수 함수(anchor 모름) — 웹 데모의 `domain/ledger.js`와 같은 규칙.
- 시험: Rust 규칙 단위 12 + 로컬 검증기 통합 12 (GitHub Actions `build-test`), 도메인·시나리오·화면·README·데브넷 영수증 대조 99 (`node --test tests/*.test.mjs`).
- 데브넷: 프로그램 [`6zupno9oFU7DSCcjCcNEgNXb9ckNnsYw5LtNNLkHnhJJ`](https://explorer.solana.com/address/6zupno9oFU7DSCcjCcNEgNXb9ckNnsYw5LtNNLkHnhJJ?cluster=devnet) 배포 완료(sbpf v3). 시나리오 트랜잭션 11건(성공 6 · 의도된 거부 5 — 서명 아닌 키 앵커 NotGateway·겹치는 구간 InvalidWindow·해제 전 판매·검증기관 아닌 해제·재정산, 체인 로그 오류 코드 대조) 전부 finalized, 정산 풀 907원 = 데모 3번 정산액. 영수증 `receipts/devnet.json`·데모 하단.

## 구조
`domain/`(순수 규칙) ← `application/`(시나리오 조립) ← `adapters/`(서명) ← `web/`(정적 데모) · `programs/`(솔라나) · `experiments/`(실데이터 시험) · `scripts/`(데브넷 시나리오·사이트 묶음).

## 라이선스
MIT. 데이터는 CC BY 4.0(DataBio, Zenodo), 서명 라이브러리 tweetnacl(공개 도메인).
