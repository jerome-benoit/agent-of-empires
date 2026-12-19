//! CLI, daemon server and terminal interface for Agent of Empires.

#![deny(rustdoc::private_intra_doc_links)]
#![deny(rustdoc::broken_intra_doc_links)]

pub mod cli;
pub mod server;
pub mod tui;

// The dependency does not get cfg(test) in this harness. Set its atomic flag
// before any test can select a tmux socket or launch a worker.
#[cfg(test)]
#[ctor::ctor(unsafe)]
fn enable_core_test_mode() {
    aoe_core::test_mode::enable();
}
