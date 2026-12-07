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
