import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// 4차 검수 막힘: display:flex가 hidden 속성을 덮어 실행 안 한 판정 배지가 남았다
test('hidden 속성이 어떤 display 규칙보다 우선한다', () => {
  const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
});
test('큰 숫자 위에 이름표 자리가 있다', () => {
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="klabel"[^>]*hidden/);
});

// 5차 검수 공통 지적(r1·r2·r3)
const app = () => readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
test('정산 결과 문장에 보고값 비교(비문 「원였을 것」)가 없다 — 비교는 근거 접힘으로', () => {
  assert.doesNotMatch(app(), /였을 것/);
});
test('처음으로는 주소의 #해시를 지우고, 첫 진입은 #해시 시나리오를 연다', () => {
  assert.match(app(), /replaceState\([^)]*location\.pathname/);
  assert.match(app(), /location\.hash/);
});
test('시나리오가 바뀌면 펼친 칸을 닫는다', () => {
  assert.match(app(), /\.open = false/);
});
test('단계 설명 단위는 「톤 CO₂」 하나', async () => {
  const src = readFileSync(new URL('../application/scenarios.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /tCO₂e/);
});

// 6차 검수 공통 지적
const css = () => readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
const html = () => readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
test('모바일 표 줄은 이름 위·값 아래로 쌓고, 상시 오른쪽 60px 여백을 두지 않는다', () => {
  assert.doesNotMatch(css(), /padding-right:60px/);
  assert.match(css(), /flex-direction:column/);
});
test('3번 카드 설명은 「바로잡은 값만큼」 정산을 말한다', () => {
  assert.match(html(), /바로잡은 값만큼 정산돼요/);
});
test('결과 카드에 판정어를 숨기지 않고, 다른 시나리오로 가는 칩이 있다', () => {
  assert.doesNotMatch(app(), /\$\('verdict'\)\.hidden = true/);
  assert.match(html(), /id="chips"/);
});
test('감축량 숫자 뒤 단위는 「톤 CO₂」(맨 「톤」 남김 없음)', () => {
  assert.doesNotMatch(app(), /\}톤(?! CO₂)/);
});

// 7차 검수 공통 지적
test('슬라이더 값 칸은 줄바꿈하지 않는다', () => { assert.match(css(), /\.field output[^}]*white-space:nowrap/); });
test('h1에 강제 줄바꿈이 없다', () => { assert.doesNotMatch(html(), /<h1>[^<]*<br>/); });
test('호버 효과는 마우스 기기에서만', () => { assert.match(css(), /@media \(hover:hover\)/); assert.doesNotMatch(css(), /^\.chip:hover/m); });
test('칩은 결과 카드 위쪽(판정어보다 앞)에 있다', () => { const h = html(); assert.ok(h.indexOf('id="chips"') < h.indexOf('id="verdict"')); });
test('처리 단계 배지는 단계 이름(해제·보정·정산)', () => { assert.match(app(), /settle: '정산'/); });
test('정산 단계는 다음 회차 배당(장부·보류 문장과 같은 회차)', async () => {
  const src = readFileSync(new URL('../application/scenarios.js', import.meta.url), 'utf8');
  assert.match(src, /다음 회차 배당에 넣었어요/);
});

// 8차 검수 공통 지적
test('하단 버튼 띠는 누르기를 가로채지 않는다(버튼만 받음)', () => {
  assert.match(css(), /\.cta \{[^}]*pointer-events:none/); assert.match(css(), /\.cta button \{[^}]*pointer-events:auto/);
});
test('h1은 줄 균형(text-wrap:balance)', () => { assert.match(css(), /h1 \{[^}]*text-wrap:balance/); });
test('펼침 목록은 위에 보인 단계를 다시 넣지 않는다', () => { assert.match(app(), /steps\.filter\(\(s\) => !keys\.includes\(s\.key\)\)/); });
test('판매 단계 배지는 「판매」, 정산 단계 제목은 「수탁 입금 확인」', async () => {
  assert.match(app(), /sale: '판매'/);
  const src = readFileSync(new URL('../application/scenarios.js', import.meta.url), 'utf8');
  assert.match(src, /step\('settle', '수탁 입금 확인'/);
});
test('직접 넣어 보기로 내려가면 방문 기록을 남겨 뒤로 가기가 3번 결과로 온다', () => { assert.match(app(), /pushState\(\{ s: current \}, '', '#try'\)/); });

// 9차 검수 공통 지적
test('3번 본 화면에 판매 단계까지(앞 단계 수가 사실과 맞음)', () => { assert.match(app(), /release: \['release', 'correct', 'sale', 'settle'\]/); });
test('제외 규칙 문구는 「이의 신청 14일」 하나', async () => {
  const src = readFileSync(new URL('../application/scenarios.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app() + src, /이의 제기/);
  assert.doesNotMatch(app(), /'30일 넘김 — 제외'/);
});
test('시스템 용어를 쉬운 말로(게이트웨이 서명 확인·교차 검증·축출력계 없음)', async () => {
  const src = readFileSync(new URL('../application/scenarios.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /'게이트웨이 서명 확인'|'교차 검증'/);
  assert.match(app(), /엔진 출력을 15% 부풀려/);
});
test('탐지율 보조 지표는 접힘 안', () => { assert.match(html(), /<details[^>]*>\s*<summary>[^<]*유형별[^<]*<\/summary>\s*<ul class="rates" id="rates">/); });
test('근거 접힘을 열면 그 자리로 스크롤', () => { assert.match(app(), /'toggle'/); });

// 10차 검수 공통 지적
test('서명일 슬라이더 아래 30일 표시를 직접 그린다', () => { assert.match(html(), /class="ticks"[\s\S]*30일/); });
test('「게이트웨이」 낱말이 화면 문구에 없다', async () => {
  const src = readFileSync(new URL('../application/scenarios.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /게이트웨이 서명이 없어요/); assert.doesNotMatch(app(), /게이트웨이 공개키/);
});
test('3번 단계 설명은 해요체(명사형 끝 없음)', async () => {
  const src = readFileSync(new URL('../application/scenarios.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /바로잡음`|대조 후 서명\(|일련번호 1회 기록/);
});
test('정산 문장이 감축량이 8배로 부푼 이유(기준선과의 차이)를 말한다', () => { assert.match(app(), /기준선과의 차이/); });
test('근거 접힘은 상단바 밑으로 숨지 않는다', () => { assert.match(css(), /#why[^{]*\{[^}]*scroll-margin-top:64px/); });
test('연료가 통과면 서명일 줄은 풀 것이 없다고 말한다', () => { assert.match(app(), /풀 것이 없어요/); });

// 11차 검수 공통 지적
test('연료를 많게 보고해 감축량이 0 이하면 「배당할 몫이 없어요」', () => { assert.match(app(), /배당할 몫이 없어요/); });
test('30일 눈금은 손잡이 폭을 뺀 위치', () => { assert.match(css(), /calc\(14px \+ \(100% - 28px\) \* 0\.7436\)/); });
test('서명일 줄은 실제 값만 정산되는 이유를 말한다', () => { assert.match(app(), /실제 값만 정산/); });
test('슬라이더 결과는 판정 줄과 회색 보조 줄로 나뉜다', () => { assert.match(app(), /class="sub2"/); });

// 12차 검수 공통 지적(r1·r2·r3) + 모의 r4(준비금 공제)
const html13 = () => readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
test('감축량 0 이하는 초록(ok)이 아니라 중립색(mid)', () => { assert.match(app(), /t <= 0 \? 'mid'/); });
test('음수 감축량은 「회차 합계를 그만큼 줄여요」(이중 부정 없이, 마이너스 기호 −)', () => { assert.match(app(), /회차 합계를 그만큼 줄여요/); assert.match(app(), /'−'/); assert.doesNotMatch(app(), /합계에서 빼요/); });
test('통과 문장은 「통과했지만 감축량이 0 이하라」', () => { assert.match(app(), /통과했지만 감축량이 0 이하라 배당할 몫이 없어요/); });
test('보류가 없으면 서명일 줄은 경계값과 되돌리기 버튼을 준다', () => { assert.match(app(), /보류된 구간이 없어요/); assert.match(app(), /id="fuel-back"/); assert.match(app(), /% 아래로 낮추면 보류돼요/); });
test('「얼마나 줄여 보내도」 대신 「보내든」', () => { assert.doesNotMatch(app(), /보내도 교정/); assert.match(app(), /보내든 교정 뒤/); });
test('첫 화면 회색 대기 상자 없음 — 결과 칸은 카드를 누르기 전 숨김', () => { assert.doesNotMatch(html13(), /카드를 누르면 결과가 나와요/); assert.match(html13(), /id="result"[^>]*hidden/); assert.doesNotMatch(app(), /카드를 누르면 결과가 나와요/); });
test('쓰지 않는 #ctx 마크업 없음', () => { assert.doesNotMatch(html13(), /id="ctx"/); assert.doesNotMatch(app(), /'ctx'\)/); });
test('하단 버튼 흐름이 실데이터 탐지율 칸을 지난다', () => { assert.match(app(), /실데이터로 잰 탐지율 보기/); assert.match(html13(), /id="test"/); });
test('3번 뒤 슬라이더를 만지면 하단 버튼이 다음 칸으로 넘어간다', () => { assert.match(app(), /function onTry/); });
test('장부 라벨은 공제 10%(비용 5%·준비금 5%)', () => { assert.match(html13(), /공제 10%/); assert.doesNotMatch(html13(), /비용 10% 차감/); assert.match(app(), /정산 준비금 5%/); });
test('30일 눈금 막대는 글자 I처럼 보이지 않게 점으로', () => { assert.match(css(), /\.t30::before[^}]*border-radius:50%/); });
test('실데이터 칸으로 내려가도 제목이 상단바에 안 가린다', () => { assert.match(css(), /#test \{ scroll-margin-top:64px; \}/); });
test('데브넷 대기 칸에 CI 시험 기록 링크', () => { assert.match(app(), /github\.com\/Ryugi62\/gamchuk-receipt\/actions/); });

// 13차 검수 공통 지적(r1·r2·r3) + 디자인 시스템 하드 규칙
test('음수 margin 없음(TDS 하드 규칙)', () => { assert.doesNotMatch(css(), /margin[a-z-]*:\s*-\d/); });
test('슬라이더를 만지기 전 연료 줄은 숨김(첫 화면 하단 버튼에 반쯤 깔리지 않게)', () => { assert.match(html13(), /id="fuel-res"[^>]*hidden/); });
test('슬라이더를 움직이면 결과 줄이 하단 버튼 위로 보이게 스크롤', () => { assert.match(app(), /function reveal/); });
test('되돌리기 버튼은 44px 이상 약한 버튼', () => { assert.match(css(), /\.live \.back \{[^}]*min-height:44px[^}]*background:var\(--blue-l\)/); });
test('장부·데모 문구에 줄표 없음', () => { assert.doesNotMatch(html13(), /회차 예시 —/); assert.doesNotMatch(app(), /통과 — 이번|해제 — 다음|못 풀면 — 이의/); });
test('1번부터 다시 보기는 슬라이더 값도 처음으로', () => { assert.match(app(), /function reset[\s\S]{0,900}\$\('fuel'\)\.value = 80[\s\S]{0,200}\$\('day'\)\.value = 10/); });
test('하단 버튼은 직접 넣어 보기 → 회차 장부 → 탐지율', () => { assert.match(app(), /이 들어가는 회차 장부 보기/); assert.doesNotMatch(app(), /864원/); assert.match(html13(), /id="ledger"/); });
test('데브넷 대기 문구는 「곧 올라가요」 + 배포 대기 배지', () => { assert.doesNotMatch(app(), /올리는 중이에요/); assert.match(app(), /곧 올라가요/); assert.match(html13(), /배포 대기/); });

// 14차 검수 공통 지적(r1·r2)
test('장부에 3번의 864원이 어느 줄인지 보인다(접힘 밖)', () => { assert.match(html13(), /id="ledger-link"/); assert.match(app(), /30일 안에 해제·다음 회차 정산」 줄에 들어가요/); });
test('뒤로 가기는 #try·#ledger·#test 단계와 하단 버튼 문구를 되살린다', () => { assert.match(app(), /function restoreStage/); assert.match(app(), /STAGE = \{ try: 1, ledger: 2, test: 3 \}/); });
test('되돌리기 버튼은 연료 결과 줄 안에', () => { assert.match(app(), /\$\('fuel-res'\)\.addEventListener\('click'/); assert.doesNotMatch(app(), /\$\('day-res'\)\.addEventListener\('click'/); });
test('20%·10% 같은 값 설명은 유형별 탐지율 접힘 안', () => { assert.match(html13(), /<ul class="rates" id="rates"><\/ul>\s*<p class="hint" id="rates-note"><\/p><\/details>/); });

// 15차 검수(r1·r2) — 단가 일관성·문구
test('장부 연결 줄은 3번 카드와 같은 금액(다음 회차 단가)을 말한다 — 두 금액 병기 없음', () => { assert.match(app(), /다음 회차 단가\(톤당 2만 1천 원\)로 정산한/); assert.doesNotMatch(app(), /이번 단가\(톤당 2만 원\) 기준이고/); assert.match(app(), /priceNext: DEMO_PRICE_NEXT/); });
test('직접 넣어 보기에 들어오면 연료 줄을 바로 보여 준다', () => { assert.match(app(), /function onTry[^\n]*liveFuel\(\)/); });
test('슬라이더 라벨은 무엇 대비인지 밝힌다', () => { assert.match(html13(), /실제 대비 보고할 연료/); assert.match(app(), /그대로 보고하면 /); assert.doesNotMatch(app(), /이 구간 원래 값/); });
test('되돌리기 뒤 포커스는 연료 막대로', () => { assert.match(app(), /\$\('fuel'\)\.value = 80; liveFuel\(\); \$\('fuel'\)\.focus\(\)/); });
test('연료 줄이 숨겨진 동안엔 서명일 결과 줄도 숨김(보류 없이 해제 결과부터 보이지 않게)', () => { assert.match(app(), /function liveDay\(\) \{ \$\('day-res'\)\.hidden = \$\('fuel-res'\)\.hidden;/); });
