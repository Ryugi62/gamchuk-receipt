import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = () => readFileSync('scripts/devnet-scenarios.mjs', 'utf8');
const ci = () => readFileSync('.github/workflows/ci.yml', 'utf8');
test('데브넷 판매 기록 금액은 데모와 같은 계산(다음 회차 단가) — 숫자 박기 금지', () => {
  assert.doesNotMatch(src(), /new BN\(864\)|290_000/);
  assert.match(src(), /DEMO_PRICE_NEXT/);
});
test('CI는 영수증 폴더를 만든 뒤 IDL을 복사한다', () => { assert.match(ci(), /mkdir -p receipts/); });
