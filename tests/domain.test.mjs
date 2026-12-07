// 도메인 순수 함수 시험 — node --test (의존성 없음)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../domain/ledger.js';
import { periodReductionT, roundDividend } from '../domain/dividend.js';
import { summarize, buildBaseline, crossCheck } from '../domain/rules.js';
import { canonicalBytes, checkReceipt } from '../domain/receipt.js';

const DAY = 86400;

test('장 6 숫자 예: 185/175/u2/8000kW/1h → 0.199 tCO2e', () => {
  const t = periodReductionT({ sfocBase: 185, sfocMeas: 175, u: 2, kw: 8000, h: 1 });
  assert.equal(Math.round(t * 1000) / 1000, 0.199);
});

test('불확도는 더한다(보수적 하한): u가 커지면 감축량이 준다, 음수도 자르지 않는다', () => {
  const a = periodReductionT({ sfocBase: 185, sfocMeas: 184, u: 0, kw: 8000, h: 1 });
  const b = periodReductionT({ sfocBase: 185, sfocMeas: 184, u: 2, kw: 8000, h: 1 });
  assert.ok(b < a); assert.ok(b < 0);
});

test('상태 전이: 통과 → 판매 → 정산', () => {
  let s = L.close(L.S.ANCHORED, false, 100);
  assert.equal(s, L.S.PASSED);
  s = L.sell(s, 100); assert.equal(s, L.S.SOLD);
  s = L.settle(s); assert.equal(s, L.S.SETTLED);
});

test('음수 구간은 보류 요청이어도 즉시 통과(차감)', () => {
  assert.equal(L.close(L.S.ANCHORED, true, -5), L.S.PASSED);
  assert.throws(() => L.sell(L.S.PASSED, -5), /InvalidTransition/);
});

test('보류는 해제 전 판매 불가', () => {
  assert.throws(() => L.sell(L.S.HELD, 10), /InvalidTransition/);
});

test('30일 경계: 정확히 30일은 해제, 30일+1초는 HoldExpired', () => {
  assert.equal(L.release(L.S.HELD, 0, 30 * DAY), L.S.RELEASED);
  assert.throws(() => L.release(L.S.HELD, 0, 30 * DAY + 1), /HoldExpired/);
});

test('재청구 차단: 정산된 구간은 다시 정산 불가', () => {
  assert.throws(() => L.settle(L.S.SETTLED), /InvalidTransition/);
});

test('제외 확정: 보류 + 30일 + 이의 14일 경과', () => {
  assert.equal(L.isExcluded(L.S.HELD, 0, 44 * DAY), false);
  assert.equal(L.isExcluded(L.S.HELD, 0, 44 * DAY + 1), true);
  assert.equal(L.isExcluded(L.S.RELEASED, 0, 99 * DAY), false);
});

test('장 8 숫자 예 재현: 1,000 = 920 통과 + 80 보류 → 50 해제 · 30 제외, 회차 t 배당 16,560,000원', () => {
  const r = roundDividend({ passedT: 920, heldT: 80, releasedT: 50, priceT: 20000, priceNext: 21000, costRate: 0.1 });
  assert.equal(r.totalT, 1000);
  assert.equal(r.excludedT, 30);
  assert.equal(r.settledKrwT, 18_400_000);
  assert.equal(r.dividendT, 16_560_000);
  assert.equal(r.settledKrwNext, 1_050_000);
});

// 교차 검증 규칙 — 합성 정상 구간으로 기준선을 만든 뒤 판정
function syntheticWindow(seed, { fuelScale = 1, powerScale = 1 } = {}) {
  const out = []; let x = seed;
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const p0 = 2000 + 1500 * rnd(); const v0 = 12 * Math.cbrt(p0 / 3000) * (1 + 0.03 * (rnd() - 0.5));
  for (let i = 0; i < 360; i++) {
    const p = p0 * (1 + 0.02 * (rnd() - 0.5));
    const sfoc = 210 * (1 + 0.01 * (rnd() - 0.5));
    out.push({ t: i * 10, fuel_lph: (sfoc * p / 1000 / 0.85) * fuelScale, power_kw: p * powerScale, speed_kn: v0 * (1 + 0.02 * (rnd() - 0.5)), rpm: 100 * Math.cbrt(p * powerScale / 1150) * (1 + 0.004 * (rnd() - 0.5)) });
  }
  return out;
}
const base = buildBaseline(Array.from({ length: 60 }, (_, i) => summarize(syntheticWindow(i + 1))));

test('교차 검증: 정상 구간은 통과', () => {
  const r = crossCheck(summarize(syntheticWindow(999)), base);
  assert.equal(r.verdict, 'pass', JSON.stringify(r));
});

test('교차 검증: 서명은 정상인데 연료 20% 과소 → 보류(연료↔출력 불일치)', () => {
  const r = crossCheck(summarize(syntheticWindow(999, { fuelScale: 0.8 })), base);
  assert.equal(r.verdict, 'hold');
  assert.ok(r.reasons.some((x) => x.code === 'fuel_power_mismatch'));
});

test('교차 검증: 평탄(센서 멈춤 20분) → 보류', () => {
  const w = syntheticWindow(7); for (let i = 240; i < 360; i++) w[i].fuel_lph = w[239].fuel_lph;
  assert.ok(crossCheck(summarize(w), base).reasons.some((x) => x.code === 'flat'));
});

test('교차 검증: 결측 30% → 보류', () => {
  const w = syntheticWindow(8).filter((_, i) => i % 10 >= 3);
  assert.ok(crossCheck(summarize(w), base).reasons.some((x) => x.code === 'missing'));
});

test('교차 검증: 급변(한 표본 3배) → 보류', () => {
  const w = syntheticWindow(9); w[100].fuel_lph *= 3;
  assert.ok(crossCheck(summarize(w), base).reasons.some((x) => x.code === 'spike'));
});

test('영수증: 서명 뒤 값 1개를 바꾸면 거부, 서명 없으면 거부', () => {
  const win = { facility: 1, start: 0, fuel: 100 };
  const fakeVerify = (msg, sig) => sig === 'SIG:' + new TextDecoder().decode(msg);
  const sig = 'SIG:' + new TextDecoder().decode(canonicalBytes(win));
  assert.equal(checkReceipt(win, sig, fakeVerify).ok, true);
  assert.equal(checkReceipt({ ...win, fuel: 101 }, sig, fakeVerify).ok, false);
  assert.equal(checkReceipt(win, null, fakeVerify).reason, 'unsigned');
});

test('보조 경고: 속도만 어긋나면(출력↔속도) 보류가 아니라 경고', () => {
  const w = syntheticWindow(11).map((s) => ({ ...s, speed_kn: s.speed_kn * 0.3 }));
  const r = crossCheck(summarize(w), base);
  assert.equal(r.verdict, 'pass', JSON.stringify(r));
  assert.ok(r.warnings.some((x) => x.code === 'power_speed_mismatch'));
});

test('평탄은 짝 신호가 움직일 때만: 연료·출력이 함께 멈춘 기록 중단은 평탄으로 세지 않는다', () => {
  const w = syntheticWindow(12); for (let i = 200; i < 360; i++) { w[i].fuel_lph = w[199].fuel_lph; w[i].power_kw = w[199].power_kw; }
  assert.ok(!crossCheck(summarize(w), base).reasons.some((x) => x.code === 'flat' && x.signal === 'fuel_lph'));
});
