// 데모 화면 — 도메인 규칙과 시나리오는 시험(node --test)과 같은 파일을 쓴다
import { runScenario, samplesOf, scale, DEMO_SFOC_BASE, DEMO_PRICE } from './application/scenarios.js';
import { roundDividend } from './domain/dividend.js';
import { naclSigner, hex } from './adapters/signature-nacl.js';

const $ = (id) => document.getElementById(id);
const won = (n) => n.toLocaleString('ko-KR') + '원';
const demo = await (await fetch('data/demo.json')).json();
const gateway = naclSigner(window.nacl);
const verifier = naclSigner(window.nacl);
const win = demo.windows[0];
const ctx = (extra = {}) => ({ window: samplesOf(win), start: win.start, base: demo.baseline, gateway, verifier, ...extra });

const TEXT = {
  rejected: ['영수증 거부', 'reject', '서명이 없거나 서명 뒤 값을 고치면 장부에 들어가지 않아요.'],
  held: ['보류', 'hold', '서명은 맞지만 연료와 축출력이 물리적으로 안 맞아요. 배당에서 빠지고 검증을 기다려요.'],
  passed: ['통과', 'ok', '연료·출력이 같은 부하대 기준과 맞아요. 판매·정산 대상이에요.'],
  settled: ['정산 완료', 'ok', '검증기관 서명으로 해제된 뒤 판매·정산됐어요. 같은 구간은 다시 정산되지 않아요.'],
  expired: ['해제 거부', 'reject', '30일이 지나 해제할 수 없어요. 이의 제기 14일이 지나면 제외로 확정돼요.'],
};
const BADGE = { yes: '통과', no: '거부', wait: '보류' };
const fp0 = (r) => r.check?.reasons?.find((x) => x.code === 'fuel_power_mismatch');
const refMed = (r) => parseFloat(fp0(r).detail.split('기준 ')[1]);
const CTA = ['1번: 서명 없는 값 넣어 보기', '2번: 연료를 20% 줄여 보내 보기', '3번: 검증기관 서명으로 풀어 보기', '처음부터 다시 보기'];
const order = ['unsigned', 'under20', 'release'];
let current = null;

function show(kind, r) {
  const [big, cls, line] = TEXT[r.outcome];
  const EMO = { rejected: '🚫', held: '⏳', passed: '✅', settled: '💸', expired: '⌛' };
  const sm0 = r.summary;
  const dev = sm0 && fp0(r) ? Math.round((sm0.sfoc / refMed(r) - 1) * 100) : null;
  const KEY = {
    rejected: '배당 반영 0원',
    held: '배당 반영 0원',
    passed: '배당 대상',
    settled: r.saleKrw != null ? `${won(r.saleKrw)} 정산` : '',
    expired: '배당 반영 0원',
  };
  $('emo').textContent = EMO[r.outcome];
  $('keynum').hidden = false; $('keynum').textContent = KEY[r.outcome];
  $('verdict').textContent = big; $('verdict').className = 'big ' + cls;
  const basis = r.outcome === 'held' && dev != null ? ` 연료를 쓴 만큼보다 ${-dev}% 적게 보고했어요(같은 출력대 기준 대비).` : '';
  $('verdict-line').textContent = line + basis;
  $('steps').innerHTML = r.steps.map((s) => { const k = s.ok ? 'yes' : (s.wait ? 'wait' : 'no'); return `<li class="${k}"><b><span class="badge">${BADGE[k]}</span>${s.label}</b><span>${s.detail || ''}</span></li>`; }).join('');
  const sm = r.summary;
  $('why').hidden = false;
  $('why-body').innerHTML = sm ? `<p>구간 시작 ${new Date(win.start * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC · 표본 ${sm.n}개 · 연료 ${sm.fuel_lph.toFixed(0)} l/h · 축출력 ${sm.power_kw.toFixed(0)} kW · 속도 ${sm.speed_kn.toFixed(1)} kn · 회전수 ${sm.rpm.toFixed(0)}/분</p>
    <p>연료소비율 = 연료(kg/h) ÷ 축출력 × 1000 = <b>${sm.sfoc.toFixed(1)} g/kWh</b>. 같은 부하대 학습 구간 15개 기준과 비교해요.</p>
    <p>${r.check.reasons.length ? '보류 사유: ' + r.check.reasons.map((x) => x.detail).join(' · ') : '보류 사유 없음'}${r.check.warnings?.length ? ' · 보조 경고: ' + r.check.warnings.map((x) => x.detail).join(' · ') : ''}</p>
    <p>게이트웨이 공개키 ${hex(gateway.publicKey)}… · 검증기관 공개키 ${hex(verifier.publicKey)}… (이 브라우저에서 만든 시험용 키)</p>`
    : `<p>게이트웨이 공개키 ${hex(gateway.publicKey)}…로 서명한 바이트와 올라온 값의 바이트가 다르면 거부해요(ed25519).</p>`;
  document.querySelectorAll('.card').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === kind)));
  if (order.includes(kind)) {
    current = kind;
    const i = order.indexOf(kind);
    $('next').textContent = CTA[i + 1];
  }
}

function run(kind, { scroll = true } = {}) {
  show(kind, runScenario(kind, ctx({ releaseDay: +$('day').value, fuelScale: +$('fuel').value / 100 })));
  if (scroll) $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
document.querySelectorAll('.card').forEach((b) => b.addEventListener('click', () => run(b.dataset.s)));
$('next').addEventListener('click', () => { const i = order.indexOf(current); run(order[(i + 1) % 3]); });

// 직접 넣어 보기 — 결과 카드에 바로 반영
function liveFuel() {
  const k = +$('fuel').value; $('fuel-out').textContent = k + '%';
  const r = runScenario('custom', ctx({ fuelScale: k / 100 }));
  $('fuel-res').textContent = k === 100 ? '원본 그대로예요 — 통과' : `${r.outcome === 'held' ? '보류돼요' : '통과돼요'} — 연료소비율 ${r.summary.sfoc.toFixed(1)} g/kWh`;
  $('fuel-res').className = 'live ' + (r.outcome === 'held' ? 'hold' : 'ok');
}
function liveDay() {
  const d = +$('day').value; $('day-out').textContent = d + '일';
  const r = runScenario('release', ctx({ releaseDay: d }));
  $('day-res').textContent = r.outcome === 'settled' ? `${d}일째 서명 → 풀려서 ${won(r.saleKrw)} 정산돼요` : `${d}일째 서명 → 30일이 지나 못 풀어요(이의 14일 뒤 제외)`;
  $('day-res').className = 'live ' + (r.outcome === 'settled' ? 'ok' : 'reject');
}
$('fuel').addEventListener('input', liveFuel);
$('day').addEventListener('input', liveDay);
$('fuel').addEventListener('change', () => run('custom', { scroll: false }));
$('day').addEventListener('change', () => run('release', { scroll: false }));
liveFuel(); liveDay();

// 회차 장부(원고 장 8 숫자 예)
const rd = roundDividend({ passedT: 920, heldT: 80, releasedT: 50, priceT: DEMO_PRICE, priceNext: 21000, costRate: 0.1 });
$('div-t').textContent = won(rd.dividendT);
$('flow').innerHTML = [
  ['이번 회차 감축량', `${rd.totalT.toLocaleString('ko-KR')}톤`], ['통과 → 판매·정산', `920톤 · ${won(rd.settledKrwT)}`],
  ['보류', '80톤'], ['30일 안에 해제 → 다음 회차 단가로 정산', `50톤 · ${won(rd.settledKrwNext)}`], ['30일 넘김 → 이의 14일 → 제외', `${rd.excludedT}톤`],
].map(([a, b]) => `<li><span>${a}</span><b>${b}</b></li>`).join('');
$('ledger-why').textContent = `배당 = (정산 완료된 판매대금 − 비용 10%) × 지분율. 920 t × 2만 원 = ${won(rd.settledKrwT)} → 비용 차감 ${won(rd.dividendT)}. 보류분은 감축량이 아니라 해제 뒤 실제로 팔린 다음 회차의 단가(가정 톤당 2만 1천 원)로 정산해요. 위 데모 구간(1시간·864원)은 이 장부의 한 줄이에요. 숫자는 domain/dividend.js가 계산해요.`;

// 실데이터 시험(experiments/injection.mjs 산출)
const cl = demo.clean;
const u20 = demo.injection.fuel_under20;
$('fp').textContent = `${u20.rate_pct}% 보류`;
$('fp-line').textContent = `연료를 20% 적게 보고한 구간 ${u20.n}개 중 ${u20.detected}개를 잡았어요. 정상 구간은 ${cl.n}개 중 ${cl.held}개(${cl.false_positive_pct}%)만 잘못 보류했어요.`;
$('rates').innerHTML = Object.values(demo.injection).map((v) => `<li><span>${v.label}</span><b>${v.rate_pct}% 보류</b></li>`).join('');
$('test-why').textContent = `공개 어선 1척의 한 달 계측(10초, ${demo.source.rows.toLocaleString('ko-KR')}행, sha256 ${demo.source.sha256.slice(0, 12)}…)을 1시간 구간으로 묶어 앞 40%로 기준선을 만들고, 뒤 60% 중 기관 가동 구간에서 판정했어요. 이상치는 원본에서 통과한 구간마다 한 유형씩 넣었어요(구간 ${demo.injection.fuel_under20.n}개). 연료와 출력을 함께 조작하면 연료↔출력 비교로는 덜 잡혀서, 속도·회전수 보조 경고와 검증기관 월 표본 점검이 그 몫을 맡아요. 출처 ${demo.source.url} (${demo.source.license}, 열람 ${demo.source.accessed}).`;

// 데브넷 영수증
try {
  const rc = await (await fetch('data/devnet.json', { cache: 'no-store' })).json();
  if (rc.status === 'pending') throw new Error('pending');
  const ex = (s) => `https://explorer.solana.com/${s.length > 50 ? 'tx' : 'address'}/${s}?cluster=devnet`;
  $('chain-line').innerHTML = `프로그램 <a href="${ex(rc.programId)}">${rc.programId}</a>`;
  $('txs').innerHTML = rc.txs.map((t) => `<li><b>${t.label}</b><a href="${ex(t.sig)}">${t.sig.slice(0, 20)}…</a></li>`).join('');
} catch {
  $('chain-line').textContent = '데브넷 배포를 기다리고 있어요(시험망 SOL 대기). 프로그램은 이미 만들어 시험했어요.';
  $('txs').innerHTML = [['Anchor 프로그램', '지시문 5개(앵커·상태 확정·보류 해제·판매·정산) + 설정 1개'], ['규칙 단위 시험', '상태 전이·30일 경계·재청구 10개 통과'], ['프로그램 주소(예정)', '6zupno9oFU7DSCcjCcNEgNXb9ckNnsYw5LtNNLkHnhJJ']].map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join('');
}
