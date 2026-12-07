// 로컬 검증기 통합 시험 — anchor test (CI). 권한 위반·중복·재청구·정상 경로.
import * as anchor from "@coral-xyz/anchor";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { assert } from "chai";

const BN = anchor.BN;

describe("감축 영수증 프로그램", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program: any = (anchor.workspace as any).GamchukReceipt;
  const payer = provider.wallet.publicKey;

  const admin = Keypair.generate();
  const gateway = Keypair.generate();
  const verifier = Keypair.generate();
  const custodian = Keypair.generate();
  const stranger = Keypair.generate();
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config"), admin.publicKey.toBuffer()], program.programId);

  const periodPda = (facility: number, start: number) => {
    const f = Buffer.alloc(4); f.writeUInt32LE(facility);
    const s = Buffer.alloc(8); s.writeBigInt64LE(BigInt(start));
    return PublicKey.findProgramAddressSync([Buffer.from("period"), config.toBuffer(), f, s], program.programId)[0];
  };
  const serialPda = (h: number[]) => PublicKey.findProgramAddressSync([Buffer.from("serial"), config.toBuffer(), Buffer.from(h)], program.programId)[0];
  const root = (n: number) => Array.from({ length: 32 }, (_, i) => (i * 7 + n) % 256);
  const serial = (n: number) => Array.from({ length: 32 }, (_, i) => (i + n * 31) % 256);

  const anchorBatch = (facility: number, start: number, reductionG: number, signer = gateway) =>
    program.methods.anchorBatch(facility, new BN(start), root(start), new BN(reductionG))
      .accountsPartial({ payer, gateway: signer.publicKey, config, period: periodPda(facility, start), systemProgram: SystemProgram.programId })
      .signers([signer]).rpc();
  const closePeriod = (p: PublicKey, hold: boolean, signer = admin) =>
    program.methods.closePeriod(hold).accountsPartial({ admin: signer.publicKey, config, period: p }).signers([signer]).rpc();
  const releaseHold = (p: PublicKey, signer = verifier) =>
    program.methods.releaseHold().accountsPartial({ verifier: signer.publicKey, config, period: p }).signers([signer]).rpc();
  const recordSale = (p: PublicKey, s: number[], krw: number) =>
    program.methods.recordSale(s, new BN(krw)).accountsPartial({ payer, admin: admin.publicKey, config, period: p, saleSerial: serialPda(s), systemProgram: SystemProgram.programId }).signers([admin]).rpc();
  const settle = (p: PublicKey, signer = custodian) =>
    program.methods.settle().accountsPartial({ custodian: signer.publicKey, config, period: p }).signers([signer]).rpc();

  const expectErr = async (f: () => Promise<any>, code?: string) => {
    try { await f(); } catch (e: any) {
      const got = e?.error?.errorCode?.code ?? String(e?.message ?? e);
      if (code) assert.include(String(got) + " " + String(e?.message ?? ""), code);
      return;
    }
    assert.fail("거부돼야 하는데 통과됨" + (code ? ` (${code})` : ""));
  };

  before(async () => {
    await program.methods.initialize(gateway.publicKey, verifier.publicKey, custodian.publicKey)
      .accountsPartial({ payer, admin: admin.publicKey, config, systemProgram: SystemProgram.programId })
      .signers([admin]).rpc();
  });

  it("1 게이트웨이가 아닌 서명자의 anchor_batch는 거부(서명 없는 값 → 영수증 불가)", async () => {
    await expectErr(() => anchorBatch(1, 1000, 199_000, stranger), "NotGateway");
  });

  it("2 정상 경로: 앵커 → 통과 → 판매 → 정산, 배당 풀 증가", async () => {
    await anchorBatch(1, 3600, 199_000);
    const p = periodPda(1, 3600);
    await closePeriod(p, false);
    await recordSale(p, serial(1), 18_400_000);
    await settle(p);
    const acc = await program.account.period.fetch(p);
    const cfg = await program.account.config.fetch(config);
    assert.equal(acc.state, 5);
    assert.equal(cfg.poolKrw.toNumber(), 18_400_000);
  });

  it("3 같은 설비·같은 시작 시각 구간은 두 번 앵커 불가(PDA)", async () => {
    await expectErr(() => anchorBatch(1, 3600, 1));
  });

  it("4 보류 → 검증기관이 아닌 서명자의 해제는 NotVerifier", async () => {
    await anchorBatch(1, 7200, 50_000);
    const p = periodPda(1, 7200);
    await closePeriod(p, true);
    await expectErr(() => releaseHold(p, stranger), "NotVerifier");
  });

  it("5 보류분은 해제 전 판매 불가(InvalidTransition)", async () => {
    await expectErr(() => recordSale(periodPda(1, 7200), serial(2), 1), "InvalidTransition");
  });

  it("6 검증기관 해제 → 판매 → 정산", async () => {
    const p = periodPda(1, 7200);
    await releaseHold(p);
    await recordSale(p, serial(3), 1_050_000);
    await settle(p);
    const cfg = await program.account.config.fetch(config);
    assert.equal(cfg.poolKrw.toNumber(), 18_400_000 + 1_050_000);
  });

  it("7 같은 등록부 일련번호의 두 번째 판매 기록은 거부(외부 중복 판매 차단)", async () => {
    await anchorBatch(1, 10800, 10_000);
    const p = periodPda(1, 10800);
    await closePeriod(p, false);
    await expectErr(() => recordSale(p, serial(1), 1));
  });

  it("8 재청구 차단: 정산된 구간을 다시 정산하면 InvalidTransition, 풀은 그대로", async () => {
    const before = (await program.account.config.fetch(config)).poolKrw.toNumber();
    await expectErr(() => settle(periodPda(1, 3600)), "InvalidTransition");
    const after = (await program.account.config.fetch(config)).poolKrw.toNumber();
    assert.equal(after, before);
  });

  it("9 수탁이 아닌 서명자의 정산은 NotCustodian", async () => {
    const p = periodPda(1, 10800);
    await recordSale(p, serial(4), 200_000);
    await expectErr(() => settle(p, stranger), "NotCustodian");
  });

  it("10 음수 감축 구간은 보류 요청이어도 즉시 통과(차감), 판매 불가", async () => {
    await anchorBatch(1, 14400, -3_000);
    const p = periodPda(1, 14400);
    await closePeriod(p, true);
    assert.equal((await program.account.period.fetch(p)).state, 1);
    await expectErr(() => recordSale(p, serial(5), 1), "InvalidTransition");
  });

  it("11 운영자가 아닌 서명자의 close_period는 NotAdmin", async () => {
    await anchorBatch(1, 18000, 1_000);
    await expectErr(() => closePeriod(periodPda(1, 18000), false, stranger), "NotAdmin");
  });

  it("12 정시 칸이 아닌 구간(3600에 겹치는 3601 시작)은 InvalidWindow — 겹치는 구간 이중 앵커 차단", async () => {
    await expectErr(() => anchorBatch(1, 3601, 199_000), "InvalidWindow");
  });
});
