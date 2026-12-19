//! Registered `WorkerRecord.launch_executable` and `launch_resolved_executable`, retired alongside
//! v064; spawns rewrite worker records, so no migration drops them.

use anyhow::Result;

pub fn run() -> Result<()> {
    tracing::info!(target: "agent_of_empires::migrations::v057_worker_launch_executable", "v057: no data to change");
    Ok(())
}
