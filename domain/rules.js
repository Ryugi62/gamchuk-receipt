// 교차 검증 규칙(순수 함수) — 급변·평탄·결측·물리 불일치(연료↔출력, 출력↔속도)
export const FUEL_DENSITY = 0.85; // kg/l (DataBio ship_1에서 SFOC·연료·출력으로 역산한 값과 일치 — results/injection.json)
export const EXPECTED_SAMPLES = 360; // 10초 × 1시간
export const RUNNING_KW = 300; // 이 출력 미만은 정박·저부하 → 물리 검사 생략

const SIG = ['fuel_lph', 'power_kw', 'speed_kn', 'rpm'];
const PAIR = { fuel_lph: 'power_kw', power_kw: 'fuel_lph', speed_kn: 'power_kw', rpm: 'power_kw' }; // 평탄 판정 때 같이 움직여야 할 짝 신호
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const mad = (a) => { const m = median(a); return median(a.map((x) => Math.abs(x - m))); };

/** 1시간 구간 요약. 표본 = { t, fuel_lph, power_kw, speed_kn, rpm? } */
export function summarize(samples, expected = EXPECTED_SAMPLES) {
  const n = samples.length;
  const has = (k) => n > 0 && samples.every((x) => Number.isFinite(x[k]));
  const mean = (k) => samples.reduce((s, x) => s + x[k], 0) / Math.max(1, n);
  const out = { n, coverage: n / expected, spike: {}, flat: {} };
  for (const k of SIG) {
    if (!has(k)) { out[k] = NaN; out.spike[k] = 0; out.flat[k] = 0; continue; }
    out.mean = out.mean || {}; out.mean[k] = mean(k);
    out[k] = median(samples.map((x) => x[k])); // 대표값 = 중앙값(한 표본 튐에 흔들리지 않게)
    const med = Math.max(1e-9, Math.abs(out[k]));
    // 급변: 한 표본만 튀었다가 돌아오는 크기(창 중앙값 대비)
    let spike = 0;
    for (let i = 1; i < n - 1; i++) {
      const a = samples[i][k] - samples[i - 1][k], b = samples[i][k] - samples[i + 1][k];
      if (a * b > 0) spike = Math.max(spike, Math.min(Math.abs(a), Math.abs(b)) / med);
    }
    // 평탄: 이 신호는 같은 값인데 짝 신호는 바뀐 연속 표본 수(센서 멈춤)
    const pk = PAIR[k]; let run = 0, longest = 0;
    if (has(pk)) for (let i = 1; i < n; i++) {
      if (samples[i][k] === samples[i - 1][k]) { if (samples[i][pk] !== samples[i - 1][pk]) run++; } else run = 0;
      longest = Math.max(longest, run);
    }
    out.spike[k] = spike; out.flat[k] = longest;
  }
  out.fuel_kgph = out.fuel_lph * FUEL_DENSITY;
  // 물리 비율은 같은 시각 표본끼리 계산한 뒤 중앙값(시각이 어긋난 대표값끼리 나누지 않는다)
  const run = samples.filter((x) => x.power_kw >= RUNNING_KW);
  out.sfoc = run.length ? median(run.map((x) => (x.fuel_lph * FUEL_DENSITY * 1000) / x.power_kw)) : NaN;
  const runR = run.filter((x) => x.rpm > 100);
  out.prop = runR.length ? median(runR.map((x) => x.power_kw / (x.rpm / 100) ** 3)) : NaN; // 프로펠러 법칙 P ∝ rpm³
  out.fuelProp = runR.length ? median(runR.map((x) => x.fuel_lph / (x.rpm / 100) ** 3)) : NaN; // 연료도 회전수³에 비례
  return out;
}

/** 기준선: 정상(학습) 구간의 (출력→연료소비율), (속도→출력), (회전수→출력/회전수³) 점들. 고장 표시가 있는 구간은 뺀다. */
export function buildBaseline(summaries, { k = 15 } = {}, tol = TOL) {
  const run = summaries.filter((s) => s.power_kw >= RUNNING_KW && s.coverage >= tol.coverage
    && Object.values(s.spike).every((v) => v <= tol.spikeRel) && Object.values(s.flat).every((v) => v < tol.flatMin));
  const pts = (xk, yk) => run.filter((s) => Number.isFinite(s[xk]) && Number.isFinite(s[yk])).map((s) => [s[xk], s[yk]]).sort((p, q) => p[0] - q[0]);
  return { k, sfocByPower: pts('power_kw', 'sfoc'), powerBySpeed: pts('speed_kn', 'power_kw'), propByRpm: pts('rpm', 'prop'), fuelByRpm: pts('rpm', 'fuelProp'), nTrain: run.length };
}

/** x가 가장 가까운 학습 점 k개의 y 중앙값·MAD */
export function reference(points, x, k) {
  const nb = points.map((p) => [Math.abs(p[0] - x), p[1]]).sort((p, q) => p[0] - q[0]).slice(0, k).map((p) => p[1]);
  return { med: median(nb), mad: mad(nb), n: nb.length };
}

export const TOL = { sfocMinRel: 0.05, sfocK: 4, powerMinRel: 0.2, powerK: 4, propMinRel: 0.2, propK: 4, fuelPropMinRel: 0.2, fuelPropK: 4, spikeRel: 1.0, flatMin: 30, coverage: 0.9 };

function band(b, k, minRel) { return Math.max(k * 1.4826 * b.mad, minRel * Math.abs(b.med)); }

/** 판정: 보류 사유 목록. verdict = 'hold' | 'pass' */
export function crossCheck(s, base, tol = base.tol || TOL) {
  const reasons = [];
  if (s.coverage < tol.coverage) reasons.push({ code: 'missing', detail: `표본 ${(s.coverage * 100).toFixed(0)}% (<${tol.coverage * 100}%)` });
  for (const k of SIG) {
    if (s.spike[k] > tol.spikeRel) reasons.push({ code: 'spike', signal: k, detail: `한 표본이 중앙값의 ${(s.spike[k] * 100).toFixed(0)}% 튀었다 복귀` });
    if (s.flat[k] >= tol.flatMin) reasons.push({ code: 'flat', signal: k, detail: `짝 신호는 변하는데 ${s.flat[k]}표본 같은 값` });
  }
  // 물리 교차 검증: 같은 시각의 독립 신호 쌍을 맞댄다.
  // 보류 = 연료 유량계 ↔ 축출력계(연료소비율) 불일치. 속도·회전수 쌍은 보조 경고 —
  // 공개 어선 실데이터에서 조업 방식이 바뀌면 이 관계가 흔들려 보류 규칙으로 쓰면 오탐이 컸다(results/injection.json warnings).
  const phys = [];
  if (s.power_kw >= RUNNING_KW) {
    const chk = (code, pts, x, y, k, minRel, fmt) => {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !pts.length) return;
      const r = reference(pts, x, base.k); const w = band(r, k, minRel);
      if (Math.abs(y - r.med) > w) phys.push({ code, detail: fmt(r, w) });
    };
    chk('fuel_power_mismatch', base.sfocByPower, s.power_kw, s.sfoc, tol.sfocK, tol.sfocMinRel, (r, w) => `연료↔출력: 연료소비율 ${s.sfoc.toFixed(1)} g/kWh, 기준 ${r.med.toFixed(1)}±${w.toFixed(1)}`);
    chk('power_speed_mismatch', base.powerBySpeed, s.speed_kn, s.power_kw, tol.powerK, tol.powerMinRel, (r, w) => `출력↔속도: ${s.power_kw.toFixed(0)} kW @ ${s.speed_kn.toFixed(1)}kn, 기준 ${r.med.toFixed(0)}±${w.toFixed(0)}`);
    chk('power_rpm_mismatch', base.propByRpm, s.rpm, s.prop, tol.propK, tol.propMinRel, (r, w) => `출력↔회전수: P/rpm³ ${s.prop.toFixed(0)}, 기준 ${r.med.toFixed(0)}±${w.toFixed(0)}`);
    chk('fuel_rpm_mismatch', base.fuelByRpm || [], s.rpm, s.fuelProp, tol.fuelPropK, tol.fuelPropMinRel, (r, w) => `연료↔회전수: 연료/rpm³ ${s.fuelProp.toFixed(0)}, 기준 ${r.med.toFixed(0)}±${w.toFixed(0)}`);
  }
  const HOLD_CODES = ['fuel_power_mismatch'];
  reasons.push(...phys.filter((p) => HOLD_CODES.includes(p.code)));
  const warnings = phys.filter((p) => !HOLD_CODES.includes(p.code));
  return { verdict: reasons.length ? 'hold' : 'pass', reasons, warnings };
}
