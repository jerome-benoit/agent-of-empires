//! Registered `Instance.launch_resolved_executable`, retired by v064.

use anyhow::Result;

pub fn run() -> Result<()> {
    tracing::info!(target: "agent_of_empires::migrations::v056_launch_resolved_executable", "v056: no data to change");
    Ok(())
}
