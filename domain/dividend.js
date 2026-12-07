// 감축량·배당 계산 — 원고 장 6·8
export const CF_HFO = 3.114; // tCO2 / t 연료 (IMO, 중유)

/** 구간 감축량(tCO2e) = (SFOC기준 − (SFOC실측 + u)) × kW × h × 1e-6 × CF — 음수도 그대로 */
export function periodReductionT({ sfocBase, sfocMeas, u, kw, h, cf = CF_HFO }) {
  return (sfocBase - (sfocMeas + u)) * kw * h * 1e-6 * cf;
}

/** 회차 배당: 배당 재원 = 정산 완료된 판매대금 − 비용. 보류분은 해제 뒤 다음 회차 단가로. */
export function roundDividend({ passedT, heldT, releasedT, priceT, priceNext, costRate }) {
  const settledKrwT = passedT * priceT;
  const settledKrwNext = releasedT * priceNext;
  return {
    totalT: passedT + heldT,
    excludedT: heldT - releasedT,
    settledKrwT,
    dividendT: Math.round(settledKrwT * (1 - costRate)),
    settledKrwNext,
    dividendNext: Math.round(settledKrwNext * (1 - costRate)),
  };
}
