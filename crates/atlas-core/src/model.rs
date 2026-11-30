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

/// Result of opening a repository: metadata plus basic Git state.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    /// Absolute path of the repository root.
    pub root: String,
    /// Final path component, used as the project label.
    pub name: String,
    /// Whether `.git` is present (repository is a Git repository).
    pub is_git_repo: bool,
    /// Current branch name, or `None` when detached / not a Git repo.
    pub branch: Option<String>,
    /// File count across the tree.
    pub file_count: u64,
    /// Directory count across the tree.
    pub directory_count: u64,
    /// Total size in bytes of all scanned files.
    pub total_bytes: u64,
}

/// One entry (file or directory) in the navigable tree.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum DirectoryEntry {
    /// A directory that can be expanded to list its children.
    Directory {
        /// Name as displayed (final path component).
        name: String,
        /// Relative path from the repository root.
        path: String,
    },
    /// A file that can be opened in the source viewer.
    File {
        /// Name as displayed (final path component).
        name: String,
        /// Relative path from the repository root.
        path: String,
        /// File size in bytes.
        size: u64,
    },
}

/// Contents of a single read-only source file.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    /// Relative path from the repository root.
    pub path: String,
    /// Detected language for syntax highlighting (e.g. `typescript` / `tsx`).
    pub language: String,
    /// File contents, capped at [`ReadFileOptions::max_bytes`].
    pub contents: String,
    /// Whether the file was truncated by the byte cap.
    pub truncated: bool,
}

/// Configuration for what should be excluded from the tree.
#[derive(Debug, Clone, Copy, Default)]
pub struct ExclusionConfig {
    /// Maximum number of bytes to read from a single file.
    pub max_read_bytes: u64,
    /// Additional directory/file name patterns to exclude (case-insensitive).
    pub extra_skip_names: &'static [&'static str],
}
