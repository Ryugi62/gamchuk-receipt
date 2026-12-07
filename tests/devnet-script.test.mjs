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
test('데브넷 영수증: 성공 ≥3건·풀 금액이 데모 정산액과 같다', () => {
  const r = JSON.parse(readFileSync('receipts/devnet.json', 'utf8'));
  assert.ok(r.txs.filter((t) => t.ok).length >= 3);
  assert.equal(r.poolKrw, String(r.saleKrw));
  assert.equal(r.programId, '6zupno9oFU7DSCcjCcNEgNXb9ckNnsYw5LtNNLkHnhJJ');
});
test('데모는 의도된 거부 트랜잭션을 거부로 표시한다', () => { assert.match(readFileSync('web/app.js', 'utf8'), /t\.ok \? '' : '거부 확인 · '/); });
test('README 데브넷 줄은 배포 완료 사실(영수증 수)을 적는다', () => { assert.doesNotMatch(readFileSync('README.md', 'utf8'), /배포 후 트랜잭션 영수증은/); });
test('데브넷 영수증에 겹치는 구간 거부(InvalidWindow)가 있다', () => {
  const r = JSON.parse(readFileSync('receipts/devnet.json', 'utf8'));
  assert.ok(r.txs.some((t) => !t.ok && /InvalidWindow/.test(t.label)));
});
test('README·데모의 Rust 시험 수가 같다(단위 12·통합 12)', () => {
  assert.match(readFileSync('README.md', 'utf8'), /Rust 규칙 단위 12 \+ 로컬 검증기 통합 12/);
  assert.match(readFileSync('web/app.js', 'utf8'), /규칙 단위 12개 \+ 로컬 검증기 통합 12개/);
  assert.equal((readFileSync('tests/gamchuk_receipt.ts', 'utf8').match(/^\s+it\("/gm) || []).length, 12);
});
