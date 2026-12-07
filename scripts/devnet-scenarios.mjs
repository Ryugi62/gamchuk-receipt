// 데브넷 시나리오 — 배포된 프로그램에 원고 장 9의 흐름을 실제 트랜잭션으로 남긴다 → receipts/devnet.json
// 판정(보류 여부)은 데모·시험과 같은 도메인 규칙(domain/rules.js)으로 계산한다.
import anchorPkg from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { summarize, crossCheck } from '../domain/rules.js';
import { samplesOf, scale, reductionOf, DEMO_PRICE_NEXT } from '../application/scenarios.js';

const anchor = anchorPkg.default ?? anchorPkg;
const RPC = process.env.DEVNET_RPC || 'https://api.devnet.solana.com';
const idl = JSON.parse(readFileSync('receipts/idl.json', 'utf8'));
const payerKp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(`${homedir()}/.config/solana/id.json`, 'utf8'))));
const connection = new Connection(RPC, 'confirmed');
const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(payerKp), { commitment: 'confirmed' });
const program = new anchor.Program(idl, provider);
const pid = program.programId;
const BN = anchor.BN;
const txs = [];
const log = (label, sig, ok = true) => { txs.push({ label, sig, ok }); console.log(ok ? '✓' : '✕(의도된 거부)', label, sig); };

const admin = Keypair.generate(), gateway = Keypair.generate(), verifier = Keypair.generate(), custodian = Keypair.generate(), stranger = Keypair.generate();
const [config] = PublicKey.findProgramAddressSync([Buffer.from('config'), admin.publicKey.toBuffer()], pid);
const periodPda = (f, s) => { const fb = Buffer.alloc(4); fb.writeUInt32LE(f); const sb = Buffer.alloc(8); sb.writeBigInt64LE(BigInt(s)); return PublicKey.findProgramAddressSync([Buffer.from('period'), config.toBuffer(), fb, sb], pid)[0]; };
const serialPda = (h) => PublicKey.findProgramAddressSync([Buffer.from('serial'), config.toBuffer(), Buffer.from(h)], pid)[0];
const sha = (s) => [...createHash('sha256').update(s).digest()];

async function expectFail(label, builder, signers) {
  const tx = await builder.transaction();
  tx.feePayer = payerKp.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(payerKp, ...signers);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  const st = await connection.confirmTransaction(sig, 'confirmed');
  if (!st.value.err) throw new Error(`${label}: 거부돼야 하는데 성공`);
  log(label, sig, false);
}

// 실제 계측 구간(데모와 같은 원자료) — 연료 20% 과소 보고본을 도메인 규칙으로 판정
const demo = JSON.parse(readFileSync('web/data/demo.json', 'utf8'));
const win = demo.windows[0];
const reported = scale(samplesOf(win), 0.8);
const verdict = crossCheck(summarize(reported), demo.baseline);
const hold = verdict.verdict === 'hold';
console.log('도메인 판정:', verdict.verdict, verdict.reasons.map((r) => r.detail).join(' · '));

const facility = 1, start = win.start, root = sha(JSON.stringify(reported));
const reductionG = reductionOf(summarize(reported)); // 보고값 기준 감축량(g) — 데모 ②와 같은 계산
const correctedG = reductionOf(summarize(samplesOf(win))); // 검증기관 교정 뒤 감축량 — 데모 ③과 같은 계산
const saleKrw = Math.round((correctedG / 1e6) * DEMO_PRICE_NEXT); // 다음 회차 단가 정산(데모 907원과 같은 식)

log('initialize(역할 키 등록)', await program.methods.initialize(gateway.publicKey, verifier.publicKey, custodian.publicKey)
  .accountsPartial({ payer: payerKp.publicKey, admin: admin.publicKey, config, systemProgram: SystemProgram.programId }).signers([admin]).rpc());

await expectFail('① 게이트웨이가 아닌 키의 앵커 → NotGateway 거부', program.methods.anchorBatch(facility, new BN(start), root, new BN(reductionG))
  .accountsPartial({ payer: payerKp.publicKey, gateway: stranger.publicKey, config, period: periodPda(facility, start), systemProgram: SystemProgram.programId }), [stranger]);

await expectFail('① 겹치는 구간(정시+30분 시작)으로 같은 계측 재앵커 → InvalidWindow 거부', program.methods.anchorBatch(facility, new BN(start + 1800), root, new BN(reductionG))
  .accountsPartial({ payer: payerKp.publicKey, gateway: gateway.publicKey, config, period: periodPda(facility, start + 1800), systemProgram: SystemProgram.programId }), [gateway]);

const p = periodPda(facility, start);
log('② anchor_batch(게이트웨이 서명 구간 앵커)', await program.methods.anchorBatch(facility, new BN(start), root, new BN(reductionG))
  .accountsPartial({ payer: payerKp.publicKey, gateway: gateway.publicKey, config, period: p, systemProgram: SystemProgram.programId }).signers([gateway]).rpc());
log(`② close_period(${hold ? '보류 — 연료↔출력 불일치' : '통과'})`, await program.methods.closePeriod(hold)
  .accountsPartial({ admin: admin.publicKey, config, period: p }).signers([admin]).rpc());

await expectFail('③ 보류분 해제 전 판매 → InvalidTransition 거부', program.methods.recordSale(sha('KR-OFFSET-2026-0001'), new BN(1))
  .accountsPartial({ payer: payerKp.publicKey, admin: admin.publicKey, config, period: p, saleSerial: serialPda(sha('KR-OFFSET-2026-0001')), systemProgram: SystemProgram.programId }), [admin]);
await expectFail('③ 검증기관이 아닌 키의 해제 → NotVerifier 거부', program.methods.releaseHold()
  .accountsPartial({ verifier: stranger.publicKey, config, period: p }), [stranger]);
log('③ release_hold(검증기관 서명 해제, 30일 이내)', await program.methods.releaseHold()
  .accountsPartial({ verifier: verifier.publicKey, config, period: p }).signers([verifier]).rpc());
const serial = sha('KR-OFFSET-2026-0001');
log('③ record_sale(등록부 일련번호 1회 기록)', await program.methods.recordSale(serial, new BN(saleKrw))
  .accountsPartial({ payer: payerKp.publicKey, admin: admin.publicKey, config, period: p, saleSerial: serialPda(serial), systemProgram: SystemProgram.programId }).signers([admin]).rpc());
log('③ settle(수탁 입금 확인 → 배당 풀 합산)', await program.methods.settle()
  .accountsPartial({ custodian: custodian.publicKey, config, period: p }).signers([custodian]).rpc());
await expectFail('재청구: 같은 구간 두 번째 정산 → InvalidTransition 거부', program.methods.settle()
  .accountsPartial({ custodian: custodian.publicKey, config, period: p }), [custodian]);

const acc = await program.account.period.fetch(p);
const cfg = await program.account.config.fetch(config);
const out = { cluster: 'devnet', programId: pid.toBase58(), config: config.toBase58(), period: p.toBase58(), periodState: acc.state, poolKrw: cfg.poolKrw.toString(), domainVerdict: verdict.verdict, reductionG, correctedG, saleKrw, at: new Date().toISOString(), txs };
writeFileSync('receipts/devnet.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ programId: out.programId, periodState: out.periodState, poolKrw: out.poolKrw, n: txs.length }));
