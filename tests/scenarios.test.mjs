// 데모 3시나리오 — 화면과 같은 함수를 node에서 실행(서명은 node ed25519 어댑터)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { runScenario, samplesOf } from '../application/scenarios.js';
import * as L from '../domain/ledger.js';

const demo = JSON.parse(readFileSync(new URL('../web/data/demo.json', import.meta.url)));
const mk = () => { const { privateKey, publicKey } = generateKeyPairSync('ed25519'); return { sign: (m) => sign(null, Buffer.from(m), privateKey), verify: (m, s) => verify(null, Buffer.from(m), publicKey, Buffer.from(s)) }; };
const gw = mk(), vf = mk();
const ctx = (extra = {}) => ({ window: samplesOf(demo.windows[0]), start: demo.windows[0].start, base: demo.baseline, gateway: gw, verifier: vf, ...extra });

test('시나리오 ①: 서명 뒤 값을 고치거나 서명 없이 올리면 영수증 거부 — 장부에 안 들어간다', () => {
  const r = runScenario('unsigned', ctx());
  assert.equal(r.outcome, 'rejected');
  assert.equal(r.state, null);
});

test('시나리오 ②: 서명은 정상인데 연료 20% 과소 → 보류', () => {
  const r = runScenario('under20', ctx());
  assert.equal(r.outcome, 'held');
  assert.equal(r.state, L.S.HELD);
  assert.ok(r.check.reasons.some((x) => x.code === 'fuel_power_mismatch'));
  assert.equal(r.steps.find((x) => x.key === 'close').wait, true, '교차 검증 단계는 보류 표시');
});

test('시나리오 ③: 검증기관 서명(10일째) → 해제 → 판매 → 정산', () => {
  const r = runScenario('release', ctx({ releaseDay: 10 }));
  assert.equal(r.outcome, 'settled');
  assert.equal(r.state, L.S.SETTLED);
  assert.ok(r.correctedG > 0 && r.correctedG < r.reductionG, '판매는 보정 감축량(과소 보고로 부풀린 값보다 작다)');
});

test('시나리오 ③ 경계: 31일째 서명은 거부(HoldExpired)', () => {
  const r = runScenario('release', ctx({ releaseDay: 31 }));
  assert.equal(r.outcome, 'expired');
  assert.equal(r.state, L.S.HELD);
});

test('원본 실측 구간은 통과', () => {
  const r = runScenario('clean', ctx());
  assert.equal(r.outcome, 'passed');
});

// 16차 검수 공통(r1·r2·r3): 해제 구간은 해제 뒤 팔린 다음 회차 단가로 정산(원고 장 8) — 카드·장부 금액 하나로
test('시나리오 ③ 정산액 = 보정 감축량 × 다음 회차 단가(DEMO_PRICE_NEXT)', async () => {
  const { DEMO_PRICE_NEXT } = await import('../application/scenarios.js');
  assert.equal(DEMO_PRICE_NEXT, 21000);
  const r = runScenario('release', ctx({ releaseDay: 10 }));
  assert.equal(r.saleKrw, Math.round((r.correctedG / 1e6) * DEMO_PRICE_NEXT));
});
