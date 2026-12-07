// 구간 장부 상태 전이 — programs/gamchuk_receipt/src/rules.rs 와 같은 규칙(순수 함수)
export const S = Object.freeze({ ANCHORED: 0, PASSED: 1, HELD: 2, RELEASED: 3, SOLD: 4, SETTLED: 5 });
export const LABEL = Object.freeze({ 0: '앵커됨', 1: '통과', 2: '보류', 3: '해제', 4: '판매', 5: '정산' });
export const HOLD_WINDOW_SECS = 30 * 24 * 60 * 60; // 30일
export const APPEAL_SECS = 14 * 24 * 60 * 60; // 이의 제기 14일

export class RuleError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const bad = () => { throw new RuleError('InvalidTransition'); };

/** 교차 검증 결과 기록. 음수 구간은 보류로 미루지 않고 즉시 통과(차감). */
export function close(state, hold, reduction) {
  if (state !== S.ANCHORED) bad();
  return hold && reduction > 0 ? S.HELD : S.PASSED;
}
/** 검증기관 해제 — 마감 후 30일 이내만 */
export function release(state, closedAt, now) {
  if (state !== S.HELD) bad();
  if (now - closedAt > HOLD_WINDOW_SECS) throw new RuleError('HoldExpired');
  return S.RELEASED;
}
/** 판매 — 통과·해제 구간, 양수 감축량만 */
export function sell(state, reduction) {
  if ((state !== S.PASSED && state !== S.RELEASED) || !(reduction > 0)) bad();
  return S.SOLD;
}
/** 정산 — 판매된 구간 1회 */
export function settle(state) {
  if (state !== S.SOLD) bad();
  return S.SETTLED;
}
/** 제외 확정: 보류 상태로 30일 + 이의 14일이 지남 */
export function isExcluded(state, closedAt, now) {
  return state === S.HELD && now - closedAt > HOLD_WINDOW_SECS + APPEAL_SECS;
}
