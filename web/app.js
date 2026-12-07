// 데모 화면 — 도메인 규칙과 시나리오는 시험(node --test)과 같은 파일을 쓴다
import { runScenario, samplesOf, scale, DEMO_SFOC_BASE, DEMO_PRICE, DEMO_PRICE_NEXT } from './application/scenarios.js';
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
  held: ['보류', 'hold', '서명은 맞지만 연료와 엔진 출력이 안 맞아요. 이번 배당에서 빠지고, 30일 안에 검증기관이 확인한 만큼 정산돼요.'],
  passed: ['통과', 'ok', '연료와 엔진 출력이 같은 출력대 기준과 맞아요. 판매·정산 대상이에요.'],
  settled: ['정산 완료', 'ok', '검증기관 서명으로 풀린 뒤 정산됐어요(같은 구간은 한 번만).'],
  expired: ['해제 거부', 'reject', '30일이 지나 풀 수 없어요. 이의 신청 14일이 지나면 제외돼요.'],
};
const NAME = { unsigned: '1/3 · 서명 없는 값 넣기', under20: '2/3 · 서명은 정상, 연료만 20% 적게', release: '3/3 · 검증기관 서명 → 해제·정산' };
const BADGE = { yes: '통과', no: '거부', wait: '보류' };
const DONE = { anchor: '기록', release: '해제', correct: '보정', sale: '판매', settle: '정산' };
const CTA = ['1번: 서명 없는 값 넣어 보기', '2번: 연료를 20% 줄여 보내 보기', '3번: 검증기관 서명으로 풀어 보기', '내 값으로 직접 넣어 보기'];
const BCLS = { rejected: 'no', held: 'wait', passed: 'yes', settled: 'yes', expired: 'no' };
const KEYSTEP = { unsigned: null, under20: ['receipt', 'anchor', 'close'], release: ['release', 'correct', 'sale', 'settle'] };
const order = ['unsigned', 'under20', 'release'];
let current = null;
const t3 = (g) => (g / 1e6).toFixed(3);

function show(kind, r) {
  const [big, cls, line] = TEXT[r.outcome];
  ['more', 'why'].forEach((id) => { $(id).open = false; });
  const KEY = {
    rejected: '0건',
    held: `${t3(r.reductionG)}톤 CO₂`,
    passed: `${t3(r.reductionG)}톤 CO₂`,
    settled: r.saleKrw != null ? won(r.saleKrw) : '',
    expired: `${t3(r.reductionG || 0)}톤 CO₂`,
  };
  $('emo').src = `vendor/emoji/${{ rejected: 'reject', held: 'hold', passed: 'ok', settled: 'settled', expired: 'expired' }[r.outcome]}.png`;
  $('keynum').hidden = false; $('keynum').textContent = KEY[r.outcome];
  $('klabel').hidden = false; $('klabel').textContent = { rejected: '장부에 들어간 구간', held: '보류된 감축량', passed: '통과한 감축량', settled: '이 구간 정산액', expired: '제외 대기 감축량' }[r.outcome];
  $('verdict').hidden = false; $('verdict').textContent = big; $('verdict').className = 'big ' + { rejected: 'reject', held: 'hold', passed: 'ok', settled: 'ok', expired: 'reject' }[r.outcome];
  let line2 = '';
  if (r.outcome === 'settled') line2 = `감축량은 기준선과의 차이라 연료가 20% 적게 재지면 ${Math.round(r.reductionG / r.correctedG)}배로 부풀어요. 바로잡아 실제 ${t3(r.correctedG)}톤 CO₂만 정산했어요.`;
  $('verdict-line').textContent = line2 || line;
  const SIMPLE = { close: (s) => (s.wait ? '연료소비율이 같은 출력대 기준보다 20% 낮아요' : s.detail) };
  const li = (s) => { const k = s.ok ? 'yes' : (s.wait ? 'wait' : 'no'); const d = SIMPLE[s.key] ? SIMPLE[s.key](s) : s.detail; const kc = k === 'yes' && (s.key === 'correct' || s.key === 'sale') ? 'mid' : k; return `<li class="${kc}"><b><span class="badge">${k === 'yes' && DONE[s.key] ? DONE[s.key] : BADGE[k]}</span>${s.label}</b><span>${d || ''}</span></li>`; };
  const keys = KEYSTEP[kind];
  const shown = keys ? r.steps.filter((s) => keys.includes(s.key)) : r.steps;
  $('steps').innerHTML = shown.map(li).join('');
  $('more').hidden = true;
  const extraSteps = keys && r.steps.length > shown.length;
  const rest = extraSteps ? r.steps.filter((s) => !keys.includes(s.key)) : [];
  $('why-s').dataset.l = rest.length ? `앞 단계 ${rest.length}개·판정 근거 보기` : '판정 근거 보기';
  $('why-s').textContent = rest.length ? `앞 단계 ${rest.length}개·판정 근거 보기` : '판정 근거 보기';
  $('steps-all').innerHTML = rest.map(li).join('');
  const sm = r.summary;
  $('why').hidden = false;
  $('why-body').innerHTML = sm ? `<p>구간 시작 ${new Date(win.start * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC · 표본 ${sm.n}개 · 연료 ${sm.fuel_lph.toFixed(0)} l/h · 엔진 축출력 ${sm.power_kw.toFixed(0)} kW · 속도 ${sm.speed_kn.toFixed(1)} kn · 회전수 ${sm.rpm.toFixed(0)}/분</p>
    <p>연료소비율 = 연료(kg/h) ÷ 축출력 × 1000 = <b>${sm.sfoc.toFixed(1)} g/kWh</b>. 출력이 가장 가까운 학습 구간 15개와 비교해요.</p>
    <p>${r.check.reasons.length ? '보류된 이유 — ' + r.check.reasons.map((x) => x.detail.replace(/^[^:]*↔[^:]*: /, '').replace(/기준 ([\d.]+)±([\d.]+)/, '같은 출력대 학습 기준 $1(허용 폭 ±$2)보다 낮아요')).join(' · ') : '보류할 이유가 없었어요'}${r.check.warnings?.length ? ' · 보조 경고: ' + r.check.warnings.map((x) => x.detail).join(' · ') : ''}</p>
    ${r.outcome === 'settled' ? `<p>보고값 그대로였다면 ${t3(r.reductionG)}톤 CO₂ → ${won(Math.round(t3(r.reductionG) * DEMO_PRICE_NEXT))}. 교정 성적서(유량계 −20%)로 바로잡아 ${t3(r.correctedG)}톤 CO₂ → ${won(r.saleKrw)}만 정산했어요.</p>` : ''}
    <p>계측기 서명 공개키 ${hex(gateway.publicKey)}… · 검증기관 공개키 ${hex(verifier.publicKey)}…</p>`
    : `<p>계측기 공개키 ${hex(gateway.publicKey)}…로 서명한 바이트와 올라온 값의 바이트가 다르면 거부해요(ed25519).</p>`;
  document.querySelectorAll('.card, .chip').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === kind)));
  $('chips').hidden = false; $('result').hidden = false;
  current = kind; tried = 0;
  $('next').textContent = CTA[order.indexOf(kind) + 1];
  try { sessionStorage.setItem('gr-last', kind); } catch {}
}

// 시나리오 버튼은 정해진 값(서명 10일째)으로 — 슬라이더는 아래 「직접 넣어 보기」 줄에만 반영
function run(kind, { scroll = true, push = true } = {}) {
  if (push) try { history.pushState({ s: kind }, '', '#' + kind); } catch {}
  show(kind, runScenario(kind, ctx({ releaseDay: 10 })));
  if (scroll) $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function reset({ push = true } = {}) {
  current = null;
  if (push) try { history.replaceState(null, '', location.pathname + location.search); } catch {}
  ['more', 'why'].forEach((id) => { $(id).open = false; });
  $('chips').hidden = true; $('result').hidden = true; $('keynum').hidden = true; $('klabel').hidden = true; $('why').hidden = true; $('more').hidden = true; $('steps').innerHTML = ''; $('verdict').hidden = false;
  $('emo').src = 'vendor/emoji/receipt.png';
  $('verdict-line').textContent = '어선 1척의 실제 1시간 계측(10초마다 360번)으로 판정해요.';
  document.querySelectorAll('.card, .chip').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  $('next').textContent = CTA[0];
  try { ['gr-last', 'gr-fuel', 'gr-day'].forEach((k) => sessionStorage.removeItem(k)); } catch {}
  $('fuel').value = 80; $('fuel-out').textContent = '80%'; $('day').value = 10;
  $('fuel-res').hidden = true; liveDay();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
document.querySelectorAll('.card, .chip').forEach((b) => b.addEventListener('click', () => run(b.dataset.s)));
const STAGE = { try: 1, ledger: 2, test: 3 };
const SALE3 = runScenario('release', ctx({ releaseDay: 10 })).saleKrw;
const STAGE_CTA = ['', `이 ${won(SALE3)}이 들어가는 회차 장부 보기`, '실데이터로 잰 탐지율 보기', '1번부터 다시 보기'];
// 3번 뒤 단계(#try·#ledger·#test)로 돌아오면 그 칸과 하단 버튼 문구를 함께 되살린다
function restoreStage(h) { if (current !== 'release') show('release', runScenario('release', ctx({ releaseDay: 10 }))); tried = STAGE[h]; $('next').textContent = STAGE_CTA[tried]; $(h).scrollIntoView({ block: 'start' }); }
let tried = 0; // 3번 뒤: 0 아직 · 1 직접 넣어 보기 칸 · 2 회차 장부 · 3 실데이터 칸
function onTry(push) { if (current !== 'release' || tried > 0) return; tried = 1; if (push) try { history.pushState({ s: current }, '', '#try'); } catch {} $('next').textContent = STAGE_CTA[1]; liveFuel(); }
$('next').addEventListener('click', () => {
  const i = order.indexOf(current);
  if (i === 2 && tried === 0) { onTry(true); $('try').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (i === 2 && tried === 1) { tried = 2; try { history.pushState({ s: current }, '', '#ledger'); } catch {} $('ledger').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('next').textContent = '실데이터로 잰 탐지율 보기'; return; }
  if (i === 2 && tried === 2) { tried = 3; try { history.pushState({ s: current }, '', '#test'); } catch {} $('test').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('next').textContent = '1번부터 다시 보기'; return; }
  if (i === 2) { tried = 0; reset(); return; }
  run(order[i + 1]);
});

// 직접 넣어 보기 — 바로 아래 줄에만 결과
const SFOC0 = runScenario('custom', ctx({ fuelScale: 1 })).summary.sfoc;
function liveFuel() {
  const k = +$('fuel').value; $('fuel-out').textContent = k + '%';
  const r = runScenario('custom', ctx({ fuelScale: k / 100 }));
  const t = r.reductionG / 1e6;
  const held = r.outcome === 'held';
  const head = held ? '보류돼요. 이번 배당에서 빠져요' : (t <= 0 ? '통과했지만 감축량이 0 이하라 배당할 몫이 없어요' : (k === 100 ? '원본 그대로예요. 통과해서 배당에 들어가요' : '통과돼요. 배당에 들어가요'));
  const tTxt = t <= 0 ? `이 구간 감축량이 ${t < 0 ? '−' : ''}${Math.abs(t).toFixed(3)}톤 CO₂라 회차 합계를 그만큼 줄여요` : `감축량 ${t.toFixed(3)}톤 CO₂`;
  $('fuel-res').hidden = false;
  $('fuel-res').innerHTML = `${head}<span class="sub2">${tTxt} · 연료소비율 ${r.summary.sfoc.toFixed(1)} g/kWh(그대로 보고하면 ${SFOC0.toFixed(1)})</span>${held ? '' : '<button class="back" id="fuel-back" type="button">연료 80%로 되돌리기</button>'}`;
  $('fuel-res').className = 'live ' + (held ? 'hold' : (t <= 0 ? 'mid' : 'ok'));
  try { sessionStorage.setItem('gr-fuel', k); } catch {}
  if (typeof liveDay === 'function') liveDay();
}
function liveDay() { $('day-res').hidden = $('fuel-res').hidden;
  const d = +$('day').value; $('day-out').textContent = d + '일';
  const f = +$('fuel').value;
  if (runScenario('custom', ctx({ fuelScale: f / 100 })).outcome !== 'held') { $('day-res').innerHTML = `보류된 구간이 없어요<span class="sub2">연료 ${f}%는 통과라 풀 것이 없어요. 연료를 ${holdEdge() + 1}% 아래로 낮추면 보류돼요</span>`; $('day-res').className = 'live mid'; return; }
  const r = runScenario('release', ctx({ releaseDay: d }));
  $('day-res').innerHTML = r.outcome === 'settled' ? `${d}일째 서명으로 풀려서 ${won(r.saleKrw)} 정산돼요<span class="sub2">얼마나 줄여 보내든 교정 뒤 실제 값만 정산돼요</span>` : `${d}일째 서명은 30일이 지나서 못 풀어요<span class="sub2">이의 신청 14일이 지나면 제외돼요</span>`;
  $('day-res').className = 'live ' + (r.outcome === 'settled' ? 'ok' : 'reject');
  try { sessionStorage.setItem('gr-day', d); } catch {}
}
$('fuel').addEventListener('input', liveFuel);
$('day').addEventListener('input', liveDay);
// 결과 줄이 하단 버튼 밑에 깔리면 그만큼만 올린다
function reveal(id) { const b = $(id).getBoundingClientRect().bottom, lim = innerHeight - 96; if (b > lim) window.scrollBy({ top: b - lim + 16, behavior: 'smooth' }); }
$('fuel').addEventListener('change', () => reveal('fuel-res')); $('day').addEventListener('change', () => reveal('day-res'));
['fuel', 'day'].forEach((id) => $(id).addEventListener('input', () => onTry(false)));
$('fuel-res').addEventListener('click', (e) => { if (e.target.id === 'fuel-back') { $('fuel').value = 80; liveFuel(); $('fuel').focus(); } });
let edge = null; // 100%에서 내려가며 처음 보류되는 연료 배율
function holdEdge() { if (edge === null) { edge = 50; for (let k = 99; k >= 50; k--) if (runScenario('custom', ctx({ fuelScale: k / 100 })).outcome === 'held') { edge = k; break; } } return edge; }
try { const f = sessionStorage.getItem('gr-fuel'), d = sessionStorage.getItem('gr-day'); if (f) $('fuel').value = f; if (d) $('day').value = d; } catch {}
{ let f0 = null; try { f0 = sessionStorage.getItem('gr-fuel'); } catch {} if (f0) liveFuel(); else liveDay(); }
{ const h = location.hash.slice(1); if (STAGE[h]) restoreStage(h); else if (order.includes(h)) { try { history.replaceState({ s: h }, '', location.href); } catch {} run(h, { push: false }); } else { try { const last = sessionStorage.getItem('gr-last'); if (order.includes(last)) run(last, { scroll: false }); } catch {} } }

// 맨 위로 — 한 화면 반 넘게 내리면
let lastY = 0; addEventListener('scroll', () => { const y = scrollY; $('totop').hidden = y < innerHeight * 1.5 || y > lastY; lastY = y; }, { passive: true });
$('totop').addEventListener('click', () => { window.scrollTo(0, 0); $('totop').hidden = true; });

// 회차 장부(원고 장 8 숫자 예)
const rd = roundDividend({ passedT: 920, heldT: 80, releasedT: 50, priceT: DEMO_PRICE, priceNext: DEMO_PRICE_NEXT, costRate: 0.1 });
$('div-t').textContent = won(rd.dividendT);
$('ledger-link').textContent = `3번에서 다음 회차 단가(톤당 2만 1천 원)로 정산한 ${won(SALE3)}은 「30일 안에 해제·다음 회차 정산」 줄에 들어가요.`;
$('flow').innerHTML = [
  ['회차 감축량', `${rd.totalT.toLocaleString('ko-KR')}톤 CO₂`], ['통과·이번 회차 정산', `920톤 CO₂ · ${won(rd.settledKrwT)}`],
  ['보류', '80톤 CO₂'], ['30일 안에 해제·다음 회차 정산', `50톤 CO₂ · ${won(rd.settledKrwNext)}`], ['30일 안에 못 풀면 이의 신청 14일 뒤 제외', `${rd.excludedT}톤 CO₂`],
].map(([a, b]) => `<li><span>${a}</span><b>${b}</b></li>`).join('');
$('ledger-why').textContent = `배당 = 정산 완료된 판매대금 × (1 − 공제 10%) × 지분율. 공제 10%는 운영·검증 비용 5%와 정산 준비금 5%예요. 920 t × 2만 원 = ${won(rd.settledKrwT)} → 공제 뒤 ${won(rd.dividendT)}. 보류분은 감축량이 아니라 해제 뒤 실제로 팔린 다음 회차의 단가(가정 톤당 2만 1천 원)로 정산해요. 위 3번 데모 구간(1시간·${won(SALE3)})은 이 장부 「30일 안에 해제」 줄의 한 조각이에요. 숫자는 domain/dividend.js가 계산해요.`;

// 실데이터 시험(experiments/injection.mjs 산출)
const cl = demo.clean;
const u20 = demo.injection.fuel_under20;
$('fp').textContent = `${u20.rate_pct}%`;
$('fp-line').textContent = `연료를 20% 적게 보고한 구간 ${u20.n}개 중 ${u20.detected}개를 잡았어요. 정상 구간은 ${cl.n}개 중 ${cl.held}개(${cl.false_positive_pct}%)만 잘못 보류했어요.`;
const PLAIN = { fuel_under10: '연료를 10% 적게 보고', power_over15: '엔진 출력을 15% 부풀려 보고', fuel_power_under20: '연료·출력을 함께 20% 낮춰 보고', flat20min: '연료계가 20분 멈춤', missing30: '기록 30% 빠짐', spike: '한 순간 연료 3배로 튐' };
$('rates').innerHTML = Object.entries(demo.injection).map(([k, v]) => [k, { ...v, label: PLAIN[k] || v.label }]).filter(([k]) => k !== 'fuel_under20').map(([k, v]) => k === 'fuel_power_under20' ? `<li class="aux"><span>${v.label}</span><b>${v.rate_pct}%</b></li>` : `<li><span>${v.label}</span><b>${v.rate_pct}%</b></li>`).join('');
$('rates-note').textContent = `20%·10% 과소가 같은 값인 건 놓친 구간이 같아서예요. 동시 조작은 보조 경고까지 ${demo.injection.fuel_power_under20.hold_or_warning_pct}%예요.`;
$('test-why').textContent = `공개 어선 1척의 한 달 계측(10초, ${demo.source.rows.toLocaleString('ko-KR')}행, sha256 ${demo.source.sha256.slice(0, 12)}…)을 1시간 구간으로 묶어 앞 40%로 기준선을 만들고, 뒤 60% 중 기관 가동 구간에서 판정했어요. 이상치는 원본에서 통과한 구간마다 한 유형씩 넣었어요(구간 ${demo.injection.fuel_under20.n}개). 연료와 출력을 함께 조작하면 연료↔출력 비교로는 덜 잡혀서, 속도·회전수 보조 경고와 검증기관 월 표본 점검이 그 몫을 맡아요. 연료 20%·10% 과소가 같은 값인 이유: 둘 다 보류 기준 폭(±5% 이상) 밖이고, 놓친 구간은 출력이 낮아 기준 폭이 넓은 같은 구간이에요. 출처 ${demo.source.url} (${demo.source.license}, 열람 ${demo.source.accessed}).`;

// 데브넷 영수증
try {
  const rc = await (await fetch('data/devnet.json', { cache: 'no-store' })).json();
  if (rc.status === 'pending') throw new Error('pending');
  const ex = (s) => `https://explorer.solana.com/${s.length > 50 ? 'tx' : 'address'}/${s}?cluster=devnet`;
  $('chain-line').innerHTML = `프로그램 <a href="${ex(rc.programId)}">${rc.programId}</a>`;
  $('txs').innerHTML = rc.txs.map((t) => `<li><b>${t.ok ? '' : '거부 확인 · '}${t.label}</b><a href="${ex(t.sig)}">${t.sig.slice(0, 20)}…</a></li>`).join('');
} catch {
  $('chain-h').textContent = '솔라나 데브넷 배포'; $('chain-b').hidden = false;
  $('chain-line').textContent = '솔라나 시험망(데브넷)에 곧 올라가요. 프로그램은 이미 만들어 시험을 통과했고, 그전까지는 아래 시험 기록으로 확인할 수 있어요.';
  $('txs').innerHTML = [['솔라나 프로그램', '명령 5개(앵커·상태 확정·보류 해제·판매·정산) + 설정 1개'], ['시험', '규칙 단위 12개 + 로컬 검증기 통합 12개 통과 · <a href="https://github.com/Ryugi62/gamchuk-receipt/actions" target="_blank" rel="noopener">시험 기록 보기</a>']].map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join('');
}

try { history.scrollRestoration = 'manual'; } catch {}
addEventListener('popstate', (e) => { const h = location.hash.slice(1); if (STAGE[h]) { restoreStage(h); return; } const k = e.state?.s || h; if (order.includes(k)) { run(k, { push: false }); tried = 0; $('next').textContent = CTA[order.indexOf(k) + 1]; } else reset({ push: false }); });


$('why').addEventListener('toggle', () => { if ($('why').open) $('why').scrollIntoView({ behavior: 'smooth', block: 'start' }); });

$('why').addEventListener('toggle', () => { const t = $('why-s').textContent; $('why-s').textContent = $('why').open ? '접기' : (t === '접기' ? ($('why-s').dataset.l || '판정 근거 보기') : t); });
