// 교차 검증 규칙(순수 함수) — 급변·평탄·결측·물리 불일치(연료↔출력, 출력↔속도)
export const FUEL_DENSITY = 0.85; // kg/l (DataBio ship_1에서 SFOC·연료·출력으로 역산한 값과 일치 — results/injection.json)
export const EXPECTED_SAMPLES = 360; // 10초 × 1시간
export const RUNNING_KW = 300; // 이 출력 미만은 정박·저부하 → 물리 검사 생략

const SIG = ['fuel_lph', 'power_kw', 'speed_kn'];
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const mad = (a) => { const m = median(a); return median(a.map((x) => Math.abs(x - m))); };
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))] : NaN; };

/** 1시간 구간 요약 */
export function summarize(samples, expected = EXPECTED_SAMPLES) {
  const n = samples.length;
  const mean = (k) => samples.reduce((s, x) => s + x[k], 0) / Math.max(1, n);
  const out = { n, coverage: n / expected, jump: {}, flat: {} };
  for (const k of SIG) {
    out[k] = mean(k);
    const med = Math.max(1e-9, Math.abs(median(samples.map((x) => x[k]))));
    let jump = 0, run = 1, longest = 1;
    for (let i = 1; i < n; i++) {
      jump = Math.max(jump, Math.abs(samples[i][k] - samples[i - 1][k]) / med);
      run = samples[i][k] === samples[i - 1][k] ? run + 1 : 1;
      longest = Math.max(longest, run);
    }
    out.jump[k] = jump; out.flat[k] = n ? longest : 0;
  }
  out.fuel_kgph = out.fuel_lph * FUEL_DENSITY;
  out.sfoc = out.power_kw > 0 ? (out.fuel_kgph * 1000) / out.power_kw : NaN;
  return out;
}

const binOf = (edges, v) => { let i = 0; while (i < edges.length && v > edges[i]) i++; return i; };

/** 기준선: 정상 구간 요약들로 출력 구간별 SFOC, 속도 구간별 출력, 급변·평탄 상한 */
export function buildBaseline(summaries, { bins = 5 } = {}) {
  const run = summaries.filter((s) => s.power_kw >= RUNNING_KW && s.coverage >= 0.9);
  const pEdges = Array.from({ length: bins - 1 }, (_, i) => quantile(run.map((s) => s.power_kw), (i + 1) / bins));
  const vEdges = Array.from({ length: bins - 1 }, (_, i) => quantile(run.map((s) => s.speed_kn), (i + 1) / bins));
  const group = (edges, key, val) => {
    const g = Array.from({ length: bins }, () => []);
    run.forEach((s) => g[binOf(edges, s[key])].push(val(s)));
    return g.map((a) => ({ med: median(a), mad: mad(a), n: a.length }));
  };
  const jump = {}, flat = {};
  for (const k of SIG) {
    jump[k] = quantile(run.map((s) => s.jump[k]), 0.995);
    flat[k] = quantile(run.map((s) => s.flat[k]), 0.995);
  }
  return { pEdges, vEdges, sfocByPower: group(pEdges, 'power_kw', (s) => s.sfoc), powerBySpeed: group(vEdges, 'speed_kn', (s) => s.power_kw), jump, flat, nTrain: run.length };
}

export const TOL = { sfocMinRel: 0.08, sfocK: 4, powerMinRel: 0.35, powerK: 5, jumpX: 1.5, flatMin: 90, coverage: 0.9 };

/** 판정: 보류 사유 목록. verdict = 'hold' | 'pass' */
export function crossCheck(s, base, tol = TOL) {
  const reasons = [];
  if (s.coverage < tol.coverage) reasons.push({ code: 'missing', detail: `표본 ${(s.coverage * 100).toFixed(0)}% (<${tol.coverage * 100}%)` });
  for (const k of SIG) {
    if (s.jump[k] > Math.max(base.jump[k] * tol.jumpX, 0.5)) reasons.push({ code: 'spike', signal: k, detail: `한 표본 사이 변화 ${(s.jump[k] * 100).toFixed(0)}%` });
    if (s.power_kw >= RUNNING_KW && s.flat[k] >= Math.max(tol.flatMin, base.flat[k] * tol.jumpX)) reasons.push({ code: 'flat', signal: k, detail: `같은 값 ${s.flat[k]}표본 연속` });
  }
  if (s.power_kw >= RUNNING_KW) {
    const b = base.sfocByPower[binOf(base.pEdges, s.power_kw)];
    const band = Math.max(tol.sfocK * 1.4826 * b.mad, tol.sfocMinRel * b.med);
    if (Math.abs(s.sfoc - b.med) > band) reasons.push({ code: 'fuel_power_mismatch', detail: `연료소비율 ${s.sfoc.toFixed(1)} g/kWh, 기준 ${b.med.toFixed(1)}±${band.toFixed(1)}` });
    const c = base.powerBySpeed[binOf(base.vEdges, s.speed_kn)];
    const bandP = Math.max(tol.powerK * 1.4826 * c.mad, tol.powerMinRel * c.med);
    if (Math.abs(s.power_kw - c.med) > bandP) reasons.push({ code: 'power_speed_mismatch', detail: `출력 ${s.power_kw.toFixed(0)} kW, 속도 ${s.speed_kn.toFixed(1)}kn 기준 ${c.med.toFixed(0)}±${bandP.toFixed(0)}` });
  }
  return { verdict: reasons.length ? 'hold' : 'pass', reasons };
}
