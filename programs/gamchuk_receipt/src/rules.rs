//! 구간 상태 전이 — 순수 규칙(anchor·solana 모름). domain/ledger.js 와 같은 규칙.

/// 보류 해제 가능 기간: 마감 후 30일
pub const HOLD_WINDOW_SECS: i64 = 30 * 24 * 60 * 60;
/// 이의 제기 기간: 14일
pub const APPEAL_SECS: i64 = 14 * 24 * 60 * 60;
/// 구간 칸: 정시 1시간 — 겹치는 구간(예: 10:00과 10:30 시작)으로 같은 계측을 두 번 앵커하지 못하게 한다
pub const SLOT_SECS: i64 = 3600;

/// 구간 시작 시각이 정시 칸인가
pub fn window_ok(start_ts: i64) -> bool {
    start_ts >= 0 && start_ts % SLOT_SECS == 0
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Anchored = 0,
    Passed = 1,
    Held = 2,
    Released = 3,
    Sold = 4,
    Settled = 5,
}

impl State {
    pub fn from_u8(v: u8) -> Option<State> {
        match v {
            0 => Some(State::Anchored),
            1 => Some(State::Passed),
            2 => Some(State::Held),
            3 => Some(State::Released),
            4 => Some(State::Sold),
            5 => Some(State::Settled),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RuleError {
    InvalidTransition,
    HoldExpired,
}

/// 교차 검증 결과 기록. 음수 구간은 보류로 미루지 않고 즉시 통과(차감).
pub fn close(s: State, hold: bool, reduction_g: i64) -> Result<State, RuleError> {
    if s != State::Anchored {
        return Err(RuleError::InvalidTransition);
    }
    Ok(if hold && reduction_g > 0 { State::Held } else { State::Passed })
}

/// 검증기관 해제 — 마감 후 30일 이내만
pub fn release(s: State, closed_at: i64, now: i64) -> Result<State, RuleError> {
    if s != State::Held {
        return Err(RuleError::InvalidTransition);
    }
    if now - closed_at > HOLD_WINDOW_SECS {
        return Err(RuleError::HoldExpired);
    }
    Ok(State::Released)
}

/// 판매 — 통과·해제 구간, 양수 감축량만
pub fn sell(s: State, reduction_g: i64) -> Result<State, RuleError> {
    match s {
        State::Passed | State::Released if reduction_g > 0 => Ok(State::Sold),
        _ => Err(RuleError::InvalidTransition),
    }
}

/// 정산 — 판매된 구간 1회
pub fn settle(s: State) -> Result<State, RuleError> {
    match s {
        State::Sold => Ok(State::Settled),
        _ => Err(RuleError::InvalidTransition),
    }
}

/// 제외 확정: 보류로 30일 + 이의 14일 경과
pub fn is_excluded(s: State, closed_at: i64, now: i64) -> bool {
    s == State::Held && now - closed_at > HOLD_WINDOW_SECS + APPEAL_SECS
}

#[cfg(test)]
mod tests {
    use super::*;
    const DAY: i64 = 86_400;

    #[test]
    fn window_on_the_hour_ok() {
        assert!(window_ok(0));
        assert!(window_ok(1_508_173_200));
    }

    #[test]
    fn overlapping_or_negative_window_rejected() {
        assert!(!window_ok(1_508_173_200 + 1800));
        assert!(!window_ok(3601));
        assert!(!window_ok(-3600));
    }

    #[test]
    fn pass_sell_settle() {
        let s = close(State::Anchored, false, 100).unwrap();
        assert_eq!(s, State::Passed);
        let s = sell(s, 100).unwrap();
        assert_eq!(settle(s).unwrap(), State::Settled);
    }

    #[test]
    fn hold_release_sell_settle() {
        let s = close(State::Anchored, true, 100).unwrap();
        assert_eq!(s, State::Held);
        let s = release(s, 0, 10 * DAY).unwrap();
        let s = sell(s, 100).unwrap();
        assert_eq!(settle(s).unwrap(), State::Settled);
    }

    #[test]
    fn negative_period_never_held() {
        assert_eq!(close(State::Anchored, true, -5).unwrap(), State::Passed);
        assert_eq!(sell(State::Passed, -5), Err(RuleError::InvalidTransition));
    }

    #[test]
    fn held_cannot_be_sold() {
        assert_eq!(sell(State::Held, 100), Err(RuleError::InvalidTransition));
    }

    #[test]
    fn thirty_day_boundary() {
        assert_eq!(release(State::Held, 0, 30 * DAY), Ok(State::Released));
        assert_eq!(release(State::Held, 0, 30 * DAY + 1), Err(RuleError::HoldExpired));
    }

    #[test]
    fn passed_cannot_be_released() {
        assert_eq!(release(State::Passed, 0, 1), Err(RuleError::InvalidTransition));
    }

    #[test]
    fn settled_cannot_settle_again() {
        assert_eq!(settle(State::Settled), Err(RuleError::InvalidTransition));
    }

    #[test]
    fn close_only_once() {
        assert_eq!(close(State::Held, false, 1), Err(RuleError::InvalidTransition));
    }

    #[test]
    fn excluded_after_30_plus_14_days() {
        assert!(!is_excluded(State::Held, 0, 44 * DAY));
        assert!(is_excluded(State::Held, 0, 44 * DAY + 1));
        assert!(!is_excluded(State::Released, 0, 99 * DAY));
    }
}
