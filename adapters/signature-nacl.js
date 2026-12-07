// 서명 어댑터 — tweetnacl(ed25519). 도메인·응용 층은 { sign, verify }만 안다.
export function naclSigner(nacl) {
  const kp = nacl.sign.keyPair();
  return {
    publicKey: kp.publicKey,
    sign: (msg) => nacl.sign.detached(msg, kp.secretKey),
    verify: (msg, sig) => nacl.sign.detached.verify(msg, sig, kp.publicKey),
  };
}
export const hex = (u8, n = 8) => Array.from(u8.slice(0, n), (b) => b.toString(16).padStart(2, '0')).join('');
