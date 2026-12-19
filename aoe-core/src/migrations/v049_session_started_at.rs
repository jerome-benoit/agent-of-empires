//! Registered `Instance.started_at`, retired by v064.

use anyhow::Result;

pub fn run() -> Result<()> {
    tracing::info!(target: "agent_of_empires::migrations::v049_session_started_at", "v049: no data to change");
    Ok(())
}
