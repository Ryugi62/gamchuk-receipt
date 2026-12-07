// 게이트웨이 영수증 — 정규화 바이트와 서명 대조(서명 함수는 주입: 도메인은 암호 라이브러리를 모른다)
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}
export function canonicalBytes(obj) {
  return new TextEncoder().encode(JSON.stringify(sortKeys(obj)));
}
/** verify(msgBytes, sig) → boolean */
export function checkReceipt(window, sig, verify) {
  if (!sig) return { ok: false, reason: 'unsigned' };
  return verify(canonicalBytes(window), sig) ? { ok: true, reason: 'ok' } : { ok: false, reason: 'signature_mismatch' };
}
