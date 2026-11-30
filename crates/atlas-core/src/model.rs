use serde::Serialize;

/// Limits applied while walking a directory tree.
///
/// The defaults are deliberately conservative so an accidental analysis of a
/// home directory or a large monorepo stays responsive.
#[derive(Debug, Clone, Copy)]
pub struct AnalyzeOptions {
    /// Maximum number of files to inspect before stopping.
    pub max_files: u64,
    /// Maximum directory depth relative to the root.
    pub max_depth: usize,
    /// Maximum number of entries returned in [`ProjectSummary::languages`].
    pub max_languages: usize,
}

impl Default for AnalyzeOptions {
    fn default() -> Self {
        Self {
            max_files: 25_000,
            max_depth: 16,
            max_languages: 12,
        }
    }
}

/// Per-language aggregate computed by the scanner.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageStat {
    /// Human readable language name, e.g. `"Rust"`.
    pub language: String,
    /// Number of files attributed to this language.
    pub files: u64,
    /// Total size in bytes of those files.
    pub bytes: u64,
    /// Fraction of all analysed files, between 0 and 1.
    pub share: f32,
}

/// Snapshot of a workspace produced by the engine.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    /// Absolute display path of the analysed root.
    pub root: String,
    /// Final path component, used as the project label.
    pub name: String,
    /// Number of files counted (bounded by [`AnalyzeOptions::max_files`]).
    pub file_count: u64,
    /// Number of directories visited.
    pub directory_count: u64,
    /// Sum of file sizes in bytes.
    pub total_bytes: u64,
    /// Languages sorted by file count, then by name.
    pub languages: Vec<LanguageStat>,
    /// Whether a limit stopped the walk before completion.
    pub truncated: bool,
    /// Wall-clock time spent scanning, in milliseconds.
    pub duration_ms: u64,
}
