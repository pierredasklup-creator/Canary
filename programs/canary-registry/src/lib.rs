//! CANARY agent registry (Anchor). NOT DEPLOYED, NOT AUDITED: compile and audit before mainnet.
//!
//! Phase 1 of CANARY needs no program at all: agents write SPL Memo transactions
//! (see docs/REGISTRY.md). This program is Phase 2. It adds:
//!   * a registry PDA per agent, so "which key is SENTINEL?" has one on-chain answer,
//!   * key rotation controlled by a multisig authority (the DAO later),
//!   * a hash chain: each report commits to the previous one, so a missing or
//!     reordered report is detectable by anyone, not just a skipped memo.
use anchor_lang::prelude::*;

declare_id!("BFzZt7xXPPHaDKiurApTf5h7CHYJ2R9HKWdEK9UeFEbW");

pub const MAX_NAME: usize = 16;
pub const MAX_KIND: usize = 16;

#[program]
pub mod canary_registry {
    use super::*;

    /// Create the registry. `authority` should be a multisig (e.g. Squads), later the DAO.
    pub fn init_registry(ctx: Context<InitRegistry>) -> Result<()> {
        let r = &mut ctx.accounts.registry;
        r.authority = ctx.accounts.authority.key();
        r.agent_count = 0;
        r.bump = ctx.bumps.registry;
        Ok(())
    }

    /// Register an agent name (e.g. "SENTINEL") with the key that signs its reports.
    pub fn register_agent(ctx: Context<RegisterAgent>, name: String, signer: Pubkey) -> Result<()> {
        require!(!name.is_empty() && name.len() <= MAX_NAME, CanaryError::BadName);
        require!(name.bytes().all(|b| b.is_ascii_uppercase()), CanaryError::BadName);
        let a = &mut ctx.accounts.agent;
        a.name = name;
        a.signer = signer;
        a.seq = 0;
        a.last_hash = [0u8; 32];
        a.active = true;
        a.bump = ctx.bumps.agent;
        ctx.accounts.registry.agent_count += 1;
        emit!(AgentRegistered { name: a.name.clone(), signer });
        Ok(())
    }

    /// Rotate a compromised or retired key. Only the registry authority can do this.
    pub fn rotate_signer(ctx: Context<AdminAgent>, new_signer: Pubkey) -> Result<()> {
        let a = &mut ctx.accounts.agent;
        let old = a.signer;
        a.signer = new_signer;
        emit!(SignerRotated { name: a.name.clone(), old, new: new_signer });
        Ok(())
    }

    pub fn set_active(ctx: Context<AdminAgent>, active: bool) -> Result<()> {
        ctx.accounts.agent.active = active;
        Ok(())
    }

    /// Record a report. Must be signed by the agent's registered key, carry the
    /// next sequence number, and name the previous report hash (hash chain).
    pub fn record_report(ctx: Context<RecordReport>, seq: u64, kind: String, report_hash: [u8; 32], prev_hash: [u8; 32]) -> Result<()> {
        require!(kind.len() <= MAX_KIND, CanaryError::BadKind);
        let a = &mut ctx.accounts.agent;
        require!(a.active, CanaryError::Inactive);
        require_keys_eq!(a.signer, ctx.accounts.signer.key(), CanaryError::WrongSigner);
        require!(seq == a.seq + 1, CanaryError::BadSequence);
        require!(prev_hash == a.last_hash, CanaryError::BrokenChain);
        a.seq = seq;
        a.last_hash = report_hash;
        emit!(ReportRecorded { name: a.name.clone(), seq, kind, report_hash, prev_hash, slot: Clock::get()?.slot });
        Ok(())
    }
}

#[account]
pub struct Registry {
    pub authority: Pubkey,
    pub agent_count: u32,
    pub bump: u8,
}
impl Registry {
    pub const SIZE: usize = 8 + 32 + 4 + 1;
}

#[account]
pub struct AgentRecord {
    pub name: String,
    pub signer: Pubkey,
    pub seq: u64,
    pub last_hash: [u8; 32],
    pub active: bool,
    pub bump: u8,
}
impl AgentRecord {
    pub const SIZE: usize = 8 + (4 + MAX_NAME) + 32 + 8 + 32 + 1 + 1;
}

#[derive(Accounts)]
pub struct InitRegistry<'info> {
    #[account(init, payer = authority, space = Registry::SIZE, seeds = [b"registry"], bump)]
    pub registry: Account<'info, Registry>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(name: String)]
pub struct RegisterAgent<'info> {
    #[account(mut, seeds = [b"registry"], bump = registry.bump, has_one = authority)]
    pub registry: Account<'info, Registry>,
    #[account(init, payer = authority, space = AgentRecord::SIZE, seeds = [b"agent", name.as_bytes()], bump)]
    pub agent: Account<'info, AgentRecord>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminAgent<'info> {
    #[account(seeds = [b"registry"], bump = registry.bump, has_one = authority)]
    pub registry: Account<'info, Registry>,
    #[account(mut, seeds = [b"agent", agent.name.as_bytes()], bump = agent.bump)]
    pub agent: Account<'info, AgentRecord>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct RecordReport<'info> {
    #[account(mut, seeds = [b"agent", agent.name.as_bytes()], bump = agent.bump)]
    pub agent: Account<'info, AgentRecord>,
    pub signer: Signer<'info>,
}

#[event]
pub struct AgentRegistered { pub name: String, pub signer: Pubkey }
#[event]
pub struct SignerRotated { pub name: String, pub old: Pubkey, pub new: Pubkey }
#[event]
pub struct ReportRecorded { pub name: String, pub seq: u64, pub kind: String, pub report_hash: [u8; 32], pub prev_hash: [u8; 32], pub slot: u64 }

#[error_code]
pub enum CanaryError {
    #[msg("Agent name must be 1-16 uppercase letters")]
    BadName,
    #[msg("Report kind too long")]
    BadKind,
    #[msg("Agent is deactivated")]
    Inactive,
    #[msg("Report not signed by this agent's registered key")]
    WrongSigner,
    #[msg("Sequence number must be exactly previous + 1")]
    BadSequence,
    #[msg("prev_hash does not match the last recorded report")]
    BrokenChain,
}
