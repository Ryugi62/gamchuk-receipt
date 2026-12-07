// 데모 화면 — 도메인 규칙과 시나리오는 시험(node --test)과 같은 파일을 쓴다
import { runScenario, samplesOf, scale, DEMO_SFOC_BASE, DEMO_PRICE } from './application/scenarios.js';
import { roundDividend } from './domain/dividend.js';
import { summarize, crossCheck, reference } from './domain/rules.js';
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
  expired: ['해제 거부', 'reject', '30일이 지나 해제할 수 없어요. 이의 14일이 지나면 제외로 확정돼요.'],
};

function show(kind, r) {
  const [big, cls, line] = TEXT[r.outcome];
  $('verdict').textContent = big; $('verdict').className = 'big ' + cls;
  $('verdict-line').textContent = line;
  $('steps').innerHTML = r.steps.map((s) => `<li class="${s.ok ? 'yes' : (s.label === '보류' ? 'wait' : 'no')}"><b>${s.ok ? '✓' : (s.label === '보류' ? '‖' : '✕')} ${s.label}</b><span>${s.detail || ''}</span></li>`).join('');
  const sm = r.summary;
  $('why-body').innerHTML = sm ? `<p>구간 시작 ${new Date(win.start * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC · 표본 ${sm.n}개 · 연료 ${sm.fuel_lph.toFixed(0)} l/h · 축출력 ${sm.power_kw.toFixed(0)} kW · 속도 ${sm.speed_kn.toFixed(1)} kn · 회전수 ${sm.rpm.toFixed(0)}/분</p>
    <p>연료소비율 = 연료(kg/h) ÷ 축출력 × 1000 = <b>${sm.sfoc.toFixed(1)} g/kWh</b>. 같은 부하대 학습 구간 15개 기준과 비교해요.</p>
    <p>${r.check.reasons.length ? '보류 사유: ' + r.check.reasons.map((x) => x.detail).join(' · ') : '보류 사유 없음'}${r.check.warnings?.length ? ' · 보조 경고: ' + r.check.warnings.map((x) => x.detail).join(' · ') : ''}</p>
    <p>게이트웨이 공개키 ${hex(gateway.publicKey)}… · 검증기관 공개키 ${hex(verifier.publicKey)}… (이 브라우저에서 만든 대역 키)</p>`
    : `<p>게이트웨이 공개키 ${hex(gateway.publicKey)}…로 서명한 바이트와 올라온 값의 바이트가 다르면 거부해요(ed25519).</p>`;
  document.querySelectorAll('.card').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === kind)));
}

function run(kind) { show(kind, runScenario(kind, ctx({ releaseDay: +$('day').value }))); }
document.querySelectorAll('.card').forEach((b) => b.addEventListener('click', () => run(b.dataset.s)));
const order = ['unsigned', 'under20', 'release']; let at = -1;
$('next').addEventListener('click', () => { at = (at + 1) % 3; run(order[at]); $('next').textContent = at === 2 ? '처음부터 다시 보기' : `${at + 2}번 보기`; $('result').scrollIntoView({ behavior: 'smooth', block: 'start' }); });

// 직접 넣어 보기
function tryFuel() {
  const k = +$('fuel').value / 100; $('fuel-out').textContent = $('fuel').value + '%';
  const sm = summarize(scale(samplesOf(win), k));
  const c = crossCheck(sm, demo.baseline);
  const ref = reference(demo.baseline.sfocByPower, sm.power_kw, demo.baseline.k);
  $('fuel-res').textContent = `${c.verdict === 'hold' ? '보류' : '통과'} — 연료소비율 ${sm.sfoc.toFixed(1)} g/kWh, 같은 부하대 기준 ${ref.med.toFixed(1)} g/kWh`;
}
$('fuel').addEventListener('input', tryFuel); tryFuel();
$('day').addEventListener('input', () => { $('day-out').textContent = $('day').value + '일'; });

// 회차 장부(원고 장 8 숫자 예)
const rd = roundDividend({ passedT: 920, heldT: 80, releasedT: 50, priceT: DEMO_PRICE, priceNext: 21000, costRate: 0.1 });
$('div-t').textContent = won(rd.dividendT);
$('flow').innerHTML = [
  ['회차 t 감축량', `${rd.totalT.toLocaleString('ko-KR')} t`], ['통과 → 판매·정산', `920 t · ${won(rd.settledKrwT)}`],
  ['보류', '80 t'], ['30일 안 해제 → 회차 t+1 단가로 정산', `50 t · ${won(rd.settledKrwNext)}`], ['30일 넘김 → 이의 14일 → 제외', `${rd.excludedT} t`],
].map(([a, b]) => `<li><span>${a}</span><b>${b}</b></li>`).join('');
$('ledger-why').textContent = `배당 = (정산 완료된 판매대금 − 비용 10%) × 지분율. 920 t × 2만 원 = ${won(rd.settledKrwT)} → 비용 차감 ${won(rd.dividendT)}. 보류분은 감축량이 아니라 해제 뒤 실제로 팔린 회차의 단가(가정 2만 1천 원)로 정산해요. 숫자는 domain/dividend.js가 계산해요.`;

// 실데이터 시험(experiments/injection.mjs 산출)
const cl = demo.clean;
$('fp').textContent = `${cl.false_positive_pct}%`;
$('fp-line').textContent = `정상 구간 ${cl.n}개 중 ${cl.held}개를 잘못 보류했어요`;
$('rates').innerHTML = Object.values(demo.injection).map((v) => `<li><span>${v.label}</span><b>${v.rate_pct}% 보류</b></li>`).join('');
$('test-why').textContent = `공개 어선 1척의 한 달 계측(10초, ${demo.source.rows.toLocaleString('ko-KR')}행, sha256 ${demo.source.sha256.slice(0, 12)}…)을 1시간 구간으로 묶어 앞 40%로 기준선을 만들고, 뒤 60% 중 기관 가동 구간에서 판정했어요. 이상치는 원본에서 통과한 구간마다 한 유형씩 넣었어요(구간 ${demo.injection.fuel_under20.n}개). 연료와 출력을 함께 조작하면 연료↔출력 비교로는 덜 잡혀서, 속도·회전수 보조 경고와 검증기관 월 표본 점검이 그 몫을 맡아요. 출처 ${demo.source.url} (${demo.source.license}, 열람 ${demo.source.accessed}).`;

// 데브넷 영수증
try {
  const rc = await (await fetch('data/devnet.json', { cache: 'no-store' })).json();
  if (rc.status === 'pending') throw new Error('pending');
  const ex = (s) => `https://explorer.solana.com/${s.length > 50 ? 'tx' : 'address'}/${s}?cluster=devnet`;
  $('chain-line').innerHTML = `프로그램 <a href="${ex(rc.programId)}">${rc.programId}</a>`;
  $('txs').innerHTML = rc.txs.map((t) => `<li><b>${t.label}</b><a href="${ex(t.sig)}">${t.sig.slice(0, 20)}…</a></li>`).join('');
} catch { $('chain-line').textContent = '데브넷 배포 전이에요. 프로그램 코드와 로컬 검증기 시험은 소스 코드에 있어요.'; }
