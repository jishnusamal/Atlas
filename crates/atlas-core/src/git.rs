//! Basic Git state detection without spawning a `git` process.
//!
//! Only inspects the on-disk layout of `.git`: presence of the directory and
//! the symbolic-ref / detached HEAD stored in `.git/HEAD`. No external Git
//! binary is required and no commands are executed.

use std::path::Path;

/// Returns `true` when `root` contains a `.git` directory.
pub fn is_git_repo(root: &Path) -> bool {
    root.join(".git").is_dir()
}

/// Returns the current branch name, or `None` when the repository is in a
/// detached HEAD state or is not a Git repository.
///
/// Parses `.git/HEAD` directly:
/// - `ref: refs/heads/main` → `Some("main")`
/// - `ref: refs/heads/feature/x` → `Some("feature/x")`
/// - a bare SHA (40 hex) → `None` (detached)
/// - anything else / missing file → `None`
pub fn current_branch(root: &Path) -> Option<String> {
    let head_path = root.join(".git").join("HEAD");
    let contents = std::fs::read_to_string(&head_path).ok()?;
    let contents = contents.trim();

    if let Some(rest) = contents.strip_prefix("ref: ") {
        let rest = rest.trim();
        if let Some(branch) = rest.strip_prefix("refs/heads/") {
            if !branch.is_empty() {
                return Some(branch.to_owned());
            }
        }
    }

    None
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use std::fs;

    #[test]
    fn detects_git_repo_by_dot_git_directory() {
        let root = std::env::temp_dir().join(format!("atlas-git-{}", std::process::id()));
        fs::create_dir_all(root.join(".git")).unwrap();
        assert!(is_git_repo(&root));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn non_git_directory_reports_false() {
        let root = std::env::temp_dir().join(format!("atlas-notgit-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        assert!(!is_git_repo(&root));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn parses_symbolic_ref_branch() {
        let root = std::env::temp_dir().join(format!("atlas-branch-{}", std::process::id()));
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join(".git").join("HEAD"), "ref: refs/heads/main\n").unwrap();
        assert_eq!(current_branch(&root), Some("main".to_owned()));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn parses_nested_branch() {
        let root = std::env::temp_dir().join(format!("atlas-nested-{}", std::process::id()));
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(
            root.join(".git").join("HEAD"),
            "ref: refs/heads/feature/xyz\n",
        )
        .unwrap();
        assert_eq!(current_branch(&root), Some("feature/xyz".to_owned()));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn detached_head_returns_none() {
        let root = std::env::temp_dir().join(format!("atlas-detached-{}", std::process::id()));
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(
            root.join(".git").join("HEAD"),
            "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0\n",
        )
        .unwrap();
        assert_eq!(current_branch(&root), None);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn missing_head_returns_none() {
        let root = std::env::temp_dir().join(format!("atlas-nohead-{}", std::process::id()));
        fs::create_dir_all(root.join(".git")).unwrap();
        assert_eq!(current_branch(&root), None);
        fs::remove_dir_all(root).unwrap();
    }
}
