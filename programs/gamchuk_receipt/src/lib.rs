//! 감축 영수증 — 탄소감축 토큰증권 배당 근거의 구간 장부(Anchor 어댑터).
//! 규칙은 rules.rs(순수)에 있고, 여기서는 계정·권한·시계만 다룬다.
use anchor_lang::prelude::*;

pub mod rules;
use rules::{RuleError, State};

declare_id!("6zupno9oFU7DSCcjCcNEgNXb9ckNnsYw5LtNNLkHnhJJ");

fn rule_err(e: RuleError) -> Error {
    match e {
        RuleError::InvalidTransition => error!(ReceiptError::InvalidTransition),
        RuleError::HoldExpired => error!(ReceiptError::HoldExpired),
    }
}

fn state_of(p: &Period) -> Result<State> {
    State::from_u8(p.state).ok_or_else(|| error!(ReceiptError::BadState))
}

#[program]
pub mod gamchuk_receipt {
    use super::*;

    /// 설정: 역할 키(게이트웨이·검증기관·수탁) 등록
    pub fn initialize(ctx: Context<Initialize>, gateway: Pubkey, verifier: Pubkey, custodian: Pubkey) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key();
        c.gateway = gateway;
        c.verifier = verifier;
        c.custodian = custodian;
        c.pool_krw = 0;
        c.settled_periods = 0;
        c.bump = ctx.bumps.config;
        Ok(())
    }

    /// ① 구간 묶음 루트 기록 — 게이트웨이 서명 필수, 같은 (설비, 시작 시각)은 PDA라 두 번 못 올림
    pub fn anchor_batch(ctx: Context<AnchorBatch>, facility_id: u32, start_ts: i64, merkle_root: [u8; 32], reduction_g: i64) -> Result<()> {
        require!(rules::window_ok(start_ts), ReceiptError::InvalidWindow);
        let p = &mut ctx.accounts.period;
        p.config = ctx.accounts.config.key();
        p.facility_id = facility_id;
        p.start_ts = start_ts;
        p.merkle_root = merkle_root;
        p.reduction_g = reduction_g;
        p.state = State::Anchored as u8;
        p.closed_at = 0;
        p.sale_krw = 0;
        p.serial_hash = [0u8; 32];
        p.bump = ctx.bumps.period;
        Ok(())
    }

    /// ② 구간 상태 확정 — 교차 검증 결과(통과/보류)
    pub fn close_period(ctx: Context<ClosePeriod>, hold: bool) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let p = &mut ctx.accounts.period;
        let next = rules::close(state_of(p)?, hold, p.reduction_g).map_err(rule_err)?;
        p.state = next as u8;
        p.closed_at = now;
        Ok(())
    }

    /// ③ 보류 해제 — 검증기관 서명, 30일 넘으면 거부
    pub fn release_hold(ctx: Context<ReleaseHold>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let p = &mut ctx.accounts.period;
        let next = rules::release(state_of(p)?, p.closed_at, now).map_err(rule_err)?;
        p.state = next as u8;
        Ok(())
    }

    /// ④ 판매 기록 — 등록부 일련번호(해시)를 1회만 기록
    pub fn record_sale(ctx: Context<RecordSale>, serial_hash: [u8; 32], amount_krw: u64) -> Result<()> {
        let p = &mut ctx.accounts.period;
        let next = rules::sell(state_of(p)?, p.reduction_g).map_err(rule_err)?;
        p.state = next as u8;
        p.sale_krw = amount_krw;
        p.serial_hash = serial_hash;
        ctx.accounts.sale_serial.period = p.key();
        Ok(())
    }

    /// ⑤ 정산 — 수탁(계좌관리기관) 입금 확인 서명이 있는 판매 구간만 배당 풀에 1회 합산
    pub fn settle(ctx: Context<Settle>) -> Result<()> {
        let p = &mut ctx.accounts.period;
        let next = rules::settle(state_of(p)?).map_err(rule_err)?;
        p.state = next as u8;
        let c = &mut ctx.accounts.config;
        c.pool_krw = c.pool_krw.checked_add(p.sale_krw).ok_or_else(|| error!(ReceiptError::Overflow))?;
        c.settled_periods = c.settled_periods.saturating_add(1);
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub admin: Signer<'info>,
    #[account(init, payer = payer, space = 8 + Config::INIT_SPACE, seeds = [b"config", admin.key().as_ref()], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(facility_id: u32, start_ts: i64)]
pub struct AnchorBatch<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub gateway: Signer<'info>,
    #[account(has_one = gateway @ ReceiptError::NotGateway)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = payer,
        space = 8 + Period::INIT_SPACE,
        seeds = [b"period", config.key().as_ref(), facility_id.to_le_bytes().as_ref(), start_ts.to_le_bytes().as_ref()],
        bump
    )]
    pub period: Account<'info, Period>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClosePeriod<'info> {
    pub admin: Signer<'info>,
    #[account(has_one = admin @ ReceiptError::NotAdmin)]
    pub config: Account<'info, Config>,
    #[account(mut, has_one = config)]
    pub period: Account<'info, Period>,
}

#[derive(Accounts)]
pub struct ReleaseHold<'info> {
    pub verifier: Signer<'info>,
    #[account(has_one = verifier @ ReceiptError::NotVerifier)]
    pub config: Account<'info, Config>,
    #[account(mut, has_one = config)]
    pub period: Account<'info, Period>,
}

#[derive(Accounts)]
#[instruction(serial_hash: [u8; 32])]
pub struct RecordSale<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub admin: Signer<'info>,
    #[account(has_one = admin @ ReceiptError::NotAdmin)]
    pub config: Account<'info, Config>,
    #[account(mut, has_one = config)]
    pub period: Account<'info, Period>,
    #[account(
        init,
        payer = payer,
        space = 8 + SaleSerial::INIT_SPACE,
        seeds = [b"serial", config.key().as_ref(), serial_hash.as_ref()],
        bump
    )]
    pub sale_serial: Account<'info, SaleSerial>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    pub custodian: Signer<'info>,
    #[account(mut, has_one = custodian @ ReceiptError::NotCustodian)]
    pub config: Account<'info, Config>,
    #[account(mut, has_one = config)]
    pub period: Account<'info, Period>,
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub gateway: Pubkey,
    pub verifier: Pubkey,
    pub custodian: Pubkey,
    pub pool_krw: u64,
    pub settled_periods: u32,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Period {
    pub config: Pubkey,
    pub facility_id: u32,
    pub start_ts: i64,
    pub merkle_root: [u8; 32],
    pub reduction_g: i64,
    pub state: u8,
    pub closed_at: i64,
    pub sale_krw: u64,
    pub serial_hash: [u8; 32],
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct SaleSerial {
    pub period: Pubkey,
}

#[error_code]
pub enum ReceiptError {
    #[msg("게이트웨이 서명이 아니다 — 서명 없는 값은 영수증 불가")]
    NotGateway,
    #[msg("발행 운영자 서명이 아니다")]
    NotAdmin,
    #[msg("검증기관 서명이 아니다")]
    NotVerifier,
    #[msg("수탁(계좌관리기관) 입금 확인 서명이 아니다")]
    NotCustodian,
    #[msg("허용되지 않는 상태 전이")]
    InvalidTransition,
    #[msg("보류 후 30일이 지나 해제 불가 — 재심 경로만")]
    HoldExpired,
    #[msg("알 수 없는 상태 값")]
    BadState,
    #[msg("배당 풀 합계 넘침")]
    Overflow,
    #[msg("구간 시작은 정시 1시간 칸만 — 겹치는 구간으로 같은 계측을 두 번 앵커할 수 없다")]
    InvalidWindow,
}
