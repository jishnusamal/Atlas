//! IPC command surface.
//!
//! Keep commands thin: validate input, delegate to `atlas-core`, map errors into
//! [`crate::error::CommandError`]. Analysis logic belongs in the engine crate.

pub mod app;
pub mod graph;
pub mod indexing;
pub mod overview;
pub mod repository;
pub mod workspace;
