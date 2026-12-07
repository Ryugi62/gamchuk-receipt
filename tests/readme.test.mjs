// README 속 숫자가 시험 산출(results/injection.json)과 일치하는지 — 문서 간 불일치 0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const inj = JSON.parse(readFileSync(new URL('../results/injection.json', import.meta.url), 'utf8'));

test('README 첫 화면에 데모 URL', () => {
  assert.match(readme.split('\n').slice(0, 4).join('\n'), /https:\/\/ryugi62\.github\.io\/gamchuk-receipt\//);
});

test('README 탐지율·오탐률 = results/injection.json', () => {
  assert.ok(readme.includes(`${inj.clean.false_positive_pct}% (${inj.clean.n}개 중 ${inj.clean.held})`));
  for (const v of Object.values(inj.injection)) assert.ok(readme.includes(`${v.rate_pct}%`), v.label);
  assert.ok(readme.includes(`${inj.dataset.rows.toLocaleString('en-US')}행`));
  assert.ok(readme.includes(`${inj.injection.fuel_power_under20.hold_or_warning_pct}%`));
});

test('README 단가는 데모와 같다(이번 회차 2만 원·해제 구간은 다음 회차 2만 1천 원)', () => {
  assert.match(readme, /톤당 2만 원/); assert.match(readme, /톤당 2만 1천 원/);
});
