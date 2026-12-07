// 솔라나 키쌍(JSON 64바이트 배열) 생성 — 의존성 없음. 사용: node scripts/keygen.mjs <출력경로>
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58(buf) {
  let n = BigInt('0x' + Buffer.from(buf).toString('hex') || '0'); let s = '';
  while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; }
  for (const b of buf) { if (b === 0) s = '1' + s; else break; }
  return s;
}
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
const out = process.argv[2];
writeFileSync(out, JSON.stringify([...seed, ...pub]), { mode: 0o600 });
console.log(b58(pub));
