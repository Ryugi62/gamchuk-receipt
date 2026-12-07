// 실데이터 합성 이상치 주입 시험 — DataBio 어선 ship_1 (Zenodo 3563390, CC BY 4.0)
// 사용: node experiments/injection.mjs [ship_1.csv 경로]  → results/injection.json, web/data/demo.json
import { createReadStream, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { summarize, buildBaseline, crossCheck, FUEL_DENSITY, RUNNING_KW, TOL } from '../domain/rules.js';

const SRC = process.argv[2] || 'data/raw/databio-fishing/ship_1.csv';
const COL = { time: 1, fuel: 96, power: 102, speed: 106, rpm: 103, sfoc: 109 };
const SEED = 20261207;

let x = SEED; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };

async function load() {
  const rl = createInterface({ input: createReadStream(SRC), crlfDelay: Infinity });
  const hours = new Map(); let header = null, rows = 0, bad = 0; const dens = [];
  for await (const line of rl) {
    if (!header) { header = line.split(','); continue; }
    const c = line.split(','); rows++;
    const t = Date.parse(c[COL.time].replace(' ', 'T') + 'Z') / 1000;
    const s = { t, fuel_lph: +c[COL.fuel], power_kw: +c[COL.power], speed_kn: +c[COL.speed], rpm: +c[COL.rpm] };
    const sfoc = +c[COL.sfoc];
    if (![t, s.fuel_lph, s.power_kw, s.speed_kn].every(Number.isFinite) || c[COL.fuel] === '' || c[COL.power] === '') { bad++; continue; }
    if (s.power_kw > RUNNING_KW && s.fuel_lph > 0 && Number.isFinite(sfoc) && sfoc > 0) dens.push((sfoc * s.power_kw / 1000) / s.fuel_lph);
    const h = Math.floor(t / 3600);
    if (!hours.has(h)) hours.set(h, []);
    hours.get(h).push(s);
  }
  return { header, rows, bad, hours: [...hours.entries()].sort((a, b) => a[0] - b[0]), dens };
}

const INJ = {
  fuel_under20: { label: '연료 20% 과소(서명 정상·값 틀림)', f: (w) => w.map((s) => ({ ...s, fuel_lph: s.fuel_lph * 0.8 })) },
  fuel_under10: { label: '연료 10% 과소', f: (w) => w.map((s) => ({ ...s, fuel_lph: s.fuel_lph * 0.9 })) },
  power_over15: { label: '축출력계 15% 과대', f: (w) => w.map((s) => ({ ...s, power_kw: s.power_kw * 1.15 })) },
  fuel_power_under20: { label: '연료·출력 동시 20% 과소(속도만 정상)', f: (w) => w.map((s) => ({ ...s, fuel_lph: s.fuel_lph * 0.8, power_kw: s.power_kw * 0.8 })) },
  flat20min: { label: '연료계 평탄 20분(센서 멈춤)', f: (w) => w.map((s, i) => (i >= w.length - 120 ? { ...s, fuel_lph: w[w.length - 121].fuel_lph } : s)) },
  missing30: { label: '결측 30%', f: (w) => w.filter((_, i) => i % 10 >= 3) },
  spike: { label: '급변(한 표본 연료 3배)', f: (w) => { const k = Math.floor(rnd() * w.length); return w.map((s, i) => (i === k ? { ...s, fuel_lph: s.fuel_lph * 3 } : s)); } },
};

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const median = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };

const { rows, bad, hours, dens } = await load();
const full = hours.filter(([, w]) => w.length >= 324); // 1시간 표본 90% 이상
const split = Math.floor(full.length * 0.4);
const train = full.slice(0, split), test = full.slice(split);
const trainS = train.map(([, w]) => summarize(w));
const TUNED = TOL;
const base = buildBaseline(trainS);
const testRun = test.filter(([, w]) => summarize(w).power_kw >= RUNNING_KW);

const cleanRes = testRun.map(([h, w]) => ({ h, w, r: crossCheck(summarize(w), base, TUNED) }));
const cleanPass = cleanRes.filter((c) => c.r.verdict === 'pass');
const fpReasons = {};
cleanRes.filter((c) => c.r.verdict === 'hold').forEach((c) => c.r.reasons.forEach((r) => { fpReasons[r.code] = (fpReasons[r.code] || 0) + 1; }));

// 원본 보류 중 물리적으로 불가능한 값(한 표본이 중앙값의 10배 이상 튐 = 센서 고장)으로 보이는 구간
const heldRes = cleanRes.filter((c) => c.r.verdict === 'hold');
const sensorFault = heldRes.filter((c) => Object.values(summarize(c.w).spike).some((v) => v >= 10)).length;
const cleanWarn = cleanRes.filter((c) => c.r.warnings.length).length;
const inj = {};
for (const [k, { label, f }] of Object.entries(INJ)) {
  const rs = cleanPass.map((c) => crossCheck(summarize(f(c.w)), base, TUNED));
  const hits = rs.filter((r) => r.verdict === 'hold').length;
  const warnOrHold = rs.filter((r) => r.verdict === 'hold' || r.warnings.length).length;
  inj[k] = { label, n: cleanPass.length, detected: hits, rate_pct: pct(hits, cleanPass.length), hold_or_warning_pct: pct(warnOrHold, cleanPass.length) };
}

const sha = createHash('sha256').update(readFileSync(SRC)).digest('hex');
const out = {
  generated_by: 'experiments/injection.mjs', seed: SEED,
  dataset: { name: 'DataBio fishing vessel sensor data, ship_1 (1 month, 10 s)', url: 'https://zenodo.org/records/3563390', doi: '10.5281/zenodo.3563390', license: 'CC BY 4.0', accessed: '2026-12-07', sha256: sha, rows, rows_skipped_nonnumeric: bad, columns: { fuel: 'ME_FO_consumption (l/h)', power: 'propeller_shaft_output (kW, 추정)', speed: 'ship_speed_actual (knot)', rpm: 'propeller_shaft_rpm (1/min)' } },
  fuel_density_kg_per_l_median: Math.round(median(dens) * 1000) / 1000, fuel_density_used: FUEL_DENSITY,
  windows: { hourly_total: hours.length, hourly_full: full.length, train: train.length, test: test.length, test_running: testRun.length },
  clean: { n: cleanRes.length, held: cleanRes.length - cleanPass.length, false_positive_pct: pct(cleanRes.length - cleanPass.length, cleanRes.length), reasons: fpReasons, held_with_impossible_spike_10x: sensorFault, false_positive_pct_excl_sensor_fault: pct(cleanRes.length - cleanPass.length - sensorFault, cleanRes.length - sensorFault), warning_windows: cleanWarn, warning_pct: pct(cleanWarn, cleanRes.length) },
  baseline_points: base.nTrain,
  tol: TUNED,
  injection: inj,
  note: '앞 40% 시간 구간으로 기준선(그 안에서 임계값 조정), 뒤 60% 중 기관 가동 구간(평균 출력 ≥300kW)으로 판정. 주입은 원본에서 통과한 구간에만 1유형씩. 원자료 자체의 실제 이상도 오탐으로 센다(보수적).',
};
mkdirSync('results', { recursive: true });
writeFileSync('results/injection.json', JSON.stringify(out, null, 2));

// 데모 재료: 기준선 + 실제 통과 구간 3개(원자료 표본, 출처 표기)
const pick = cleanPass.filter((_, i) => i % Math.max(1, Math.floor(cleanPass.length / 3)) === 0).slice(0, 3);
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const demo = {
  source: out.dataset, baseline: base,
  windows: pick.map((c) => ({ start: c.h * 3600, samples: c.w.map((s) => [s.t - c.h * 3600, round(s.fuel_lph), round(s.power_kw), round(s.speed_kn, 2), round(s.rpm, 1)]) })),
  injection: inj, clean: out.clean,
};
mkdirSync('web/data', { recursive: true });
writeFileSync('web/data/demo.json', JSON.stringify(demo));
console.log(JSON.stringify({ windows: out.windows, density: out.fuel_density_kg_per_l_median, clean: out.clean, injection: Object.fromEntries(Object.entries(inj).map(([k, v]) => [k, `${v.detected}/${v.n} = ${v.rate_pct}% (경고 포함 ${v.hold_or_warning_pct}%)`])) }, null, 1));
