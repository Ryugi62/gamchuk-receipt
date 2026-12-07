// 데모 시나리오 조립 — 도메인 규칙 + 주입된 서명 수단(게이트웨이·검증기관). 화면과 시험이 같이 쓴다.
import { summarize, crossCheck } from '../domain/rules.js';
import { canonicalBytes, checkReceipt } from '../domain/receipt.js';
import { periodReductionT } from '../domain/dividend.js';
import * as L from '../domain/ledger.js';

const DAY = 86400;
export const DEMO_SFOC_BASE = 235; // 가정: 설비 설치 전 같은 부하대 연료소비율(g/kWh) — 데모 표기용
export const DEMO_U = 2; // 계측 불확도(g/kWh), 보수적으로 더한다
export const DEMO_PRICE = 20000; // 원/tCO2e (원고 장 8 가상 단가 — 이번 회차)
export const DEMO_PRICE_NEXT = 21000; // 원/tCO2e — 해제 구간은 해제 뒤 팔린 다음 회차 단가로 정산(원고 장 8)

/** demo.json 구간 → 표본 배열 */
export function samplesOf(win) {
  return win.samples.map(([t, f, p, v, r]) => ({ t, fuel_lph: f, power_kw: p, speed_kn: v, rpm: r }));
}

export function scale(samples, k) { return samples.map((s) => ({ ...s, fuel_lph: Math.round(s.fuel_lph * k * 10) / 10 })); }

export function reductionOf(sum) {
  const t = periodReductionT({ sfocBase: DEMO_SFOC_BASE, sfocMeas: sum.sfoc, u: DEMO_U, kw: sum.power_kw, h: 1 });
  return Math.round(t * 1e6); // gCO2e (온체인 단위)
}

/**
 * kind: 'clean' | 'unsigned' | 'under20' | 'release' | 'custom'
 * ctx: { window, start, base, gateway:{sign,verify}, verifier:{sign,verify}, releaseDay?, fuelScale? }
 * 반환: { outcome, state, steps:[{key,label,ok,detail}], check?, summary?, reductionG?, saleKrw? }
 */
export function runScenario(kind, ctx) {
  const steps = []; const step = (key, label, ok, detail = '', wait = false) => steps.push({ key, label, ok, detail, wait });
  const facility = 1;
  let samples = ctx.window;
  if (kind === 'under20' || kind === 'release') samples = scale(samples, 0.8);
  if (kind === 'custom') samples = scale(samples, ctx.fuelScale ?? 1);
  const payload = { facility, start: ctx.start, samples };

  // ① 게이트웨이 서명 → 영수증 대조
  if (kind === 'unsigned') {
    const sig = ctx.gateway.sign(canonicalBytes(payload));
    const edited = { ...payload, samples: scale(samples, 0.8) }; // 서명 뒤 엑셀에서 연료를 20% 낮춤
    const r2 = checkReceipt(payload, null, ctx.gateway.verify);
    step('receipt', '서명 없이 올린 값', r2.ok, r2.ok ? '' : '계측기 서명이 없어요');
    const r1 = checkReceipt(edited, sig, ctx.gateway.verify);
    step('receipt', '서명 뒤 고친 값', r1.ok, r1.ok ? '' : '서명과 값이 맞지 않아요');
    return { outcome: 'rejected', state: null, steps };
  }
  const sig = ctx.gateway.sign(canonicalBytes(payload));
  const rc = checkReceipt(payload, sig, ctx.gateway.verify);
  step('receipt', '계측기 서명 확인', rc.ok, rc.ok ? '계측기 직결 신호 서명이 맞아요' : rc.reason);
  if (!rc.ok) return { outcome: 'rejected', state: null, steps };

  // ② 앵커 → 교차 검증 → 구간 상태 확정
  const summary = summarize(samples);
  const reductionG = reductionOf(summary);
  let state = L.S.ANCHORED;
  step('anchor', '1시간 계측', true, `감축량 ${(reductionG / 1e6).toFixed(3)}톤 CO₂`);
  const check = crossCheck(summary, ctx.base);
  state = L.close(state, check.verdict === 'hold', reductionG);
  const t0 = ctx.start + 3600;
  step('close', '연료·엔진 출력 대조', check.verdict !== 'hold', check.verdict === 'hold' ? check.reasons.map((r) => r.detail).join(' · ') : '연료·출력이 같은 부하대 기준 안이에요', check.verdict === 'hold');
  const res = { summary, check, reductionG, steps };
  if (kind === 'clean' || kind === 'custom') return { ...res, outcome: state === L.S.HELD ? 'held' : 'passed', state };
  if (kind === 'under20') return { ...res, outcome: 'held', state };

  // ③ 검증기관 서명 → 해제 → 판매 → 정산
  const day = ctx.releaseDay ?? 10;
  const msg = canonicalBytes({ release: { facility, start: ctx.start } });
  const vs = ctx.verifier.sign(msg);
  if (!ctx.verifier.verify(msg, vs)) { step('release', '검증기관 서명', false, '서명이 맞지 않아요'); return { ...res, outcome: 'rejected', state }; }
  try {
    state = L.release(state, t0, t0 + day * DAY);
    step('release', `${day}일째 검증기관 서명`, true, '교정 성적서를 대조하고 서명했어요(30일 이내)');
  } catch (e) {
    step('release', `${day}일째 검증기관 서명`, false, '30일이 지나 해제할 수 없어요 — 이의 신청 14일이 지나면 제외');
    return { ...res, outcome: 'expired', state };
  }
  // 검증기관이 교정 성적서로 유량계 오차를 확인 → 보정한 원본 값으로 감축량을 다시 계산해 판매(과소 보고로 부풀린 감축량은 팔지 않는다)
  const corrected = reductionOf(summarize(ctx.window));
  step('correct', '유량계 오차', true, `보고값 ${(reductionG / 1e6).toFixed(3)}톤을 ${(corrected / 1e6).toFixed(3)}톤 CO₂로 바로잡았어요`);
  state = L.sell(state, corrected);
  const saleKrw = Math.round((corrected / 1e6) * DEMO_PRICE_NEXT);
  step('sale', '판매 기록', true, `다음 회차 단가로 팔아 등록부에 일련번호를 한 번만 적었어요 · ${saleKrw.toLocaleString('ko-KR')}원`);
  state = L.settle(state);
  step('settle', '수탁 입금 확인', true, '다음 회차 배당에 넣었어요(두 번 정산 안 돼요)');
  return { ...res, outcome: 'settled', state, saleKrw, correctedG: corrected };
}
