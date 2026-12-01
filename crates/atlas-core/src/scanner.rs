use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Instant;

use ignore::Match;
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use log::{debug, info, warn};

use crate::error::{AtlasError, Result};
use crate::model::{
    AnalyzeOptions, DirectoryEntry, ExclusionConfig, FileContent, LanguageStat, ProjectSummary,
    RepoInfo,
};

/// Directory names that are never useful for a source analysis and are skipped.
const SKIPPED_DIRECTORIES: &[&str] = &[
    "build",
    "coverage",
    "dist",
    "node_modules",
    "target",
    "vendor",
];

/// Names always excluded from the navigable tree (in addition to `.gitignore`).
const TREE_SKIP_NAMES: &[&str] = &[
    "build",
    "coverage",
    "dist",
    "node_modules",
    "target",
    "vendor",
    ".git",
];

/// Default cap on bytes read from a single file in the source viewer.
const DEFAULT_MAX_READ_BYTES: u64 = 5 * 1024 * 1024; // 5 MiB

/// Analyse `root` with [`AnalyzeOptions::default`].
pub fn analyze_directory(root: impl AsRef<Path>) -> Result<ProjectSummary> {
    analyze_directory_with(root, AnalyzeOptions::default())
}

/// Analyse `root`, walking at most `options.max_depth` levels deep.
///
/// The walk is intentionally forgiving: unreadable nested entries are skipped
/// because a permissions error in one directory should not fail the analysis.
/// Errors reading or validating the requested root are reported.
pub fn analyze_directory_with(
    root: impl AsRef<Path>,
    options: AnalyzeOptions,
) -> Result<ProjectSummary> {
    let started = Instant::now();
    let root = root.as_ref();
    info!(target: "atlas::scanner", "analyzing directory {}", root.display());
    debug!(
        target: "atlas::scanner",
        "options max_files={} max_depth={} max_languages={}",
        options.max_files, options.max_depth, options.max_languages
    );
    let metadata = fs::metadata(root).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AtlasError::NotFound(root.to_path_buf()),
        _ => AtlasError::io(root, error),
    })?;

    if !metadata.is_dir() {
        warn!(target: "atlas::scanner", "path is not a directory: {}", root.display());
        return Err(AtlasError::NotADirectory(root.to_path_buf()));
    }

    let canonical = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let mut walk = Walk::new(options);
    walk.visit(&canonical, 0);

    Ok(walk.finish(canonical, started))
}

/// Opens a repository and returns metadata plus basic Git state.
///
/// Counts files, directories, and bytes across the whole tree (respecting the
/// same skip rules as [`analyze_directory`]) and reports whether the root is a
/// Git repository and which branch is checked out.
pub fn open_repository(root: impl AsRef<Path>) -> Result<RepoInfo> {
    let root = root.as_ref();
    let metadata = fs::metadata(root).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AtlasError::NotFound(root.to_path_buf()),
        _ => AtlasError::io(root, error),
    })?;

    if !metadata.is_dir() {
        return Err(AtlasError::NotADirectory(root.to_path_buf()));
    }

    let is_git_repo = crate::git::is_git_repo(root);
    let branch = is_git_repo
        .then_some(())
        .and_then(|_| crate::git::current_branch(root));

    let canonical = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let mut walk = Walk::new(AnalyzeOptions::default());
    walk.visit(&canonical, 0);

    let name = root
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| root.to_string_lossy().into_owned());

    Ok(RepoInfo {
        root: root.to_string_lossy().into_owned(),
        name,
        is_git_repo,
        branch,
        file_count: walk.files,
        directory_count: walk.directories,
        total_bytes: walk.bytes,
    })
}

/// Configuration for reading a single file.
#[derive(Debug, Clone, Copy)]
pub struct ReadFileOptions {
    /// Maximum number of bytes to read from the file.
    pub max_bytes: u64,
}

impl Default for ReadFileOptions {
    fn default() -> Self {
        Self {
            max_bytes: DEFAULT_MAX_READ_BYTES,
        }
    }
}

/// Reads a file relative to `root`, capped at `max_bytes`.
///
/// Files larger than `max_bytes` are truncated to the first `max_bytes` bytes
/// and reported as truncated. Binary (non-UTF-8) files return
/// [`AtlasError::BinaryFile`]. Unreadable files return [`AtlasError::Io`].
pub fn read_file(
    root: impl AsRef<Path>,
    relative_path: impl AsRef<Path>,
    options: ReadFileOptions,
) -> Result<FileContent> {
    let root = root.as_ref();
    let relative_path = relative_path.as_ref();
    let path = root.join(relative_path);

    let metadata = fs::metadata(&path).map_err(|error| AtlasError::io(&path, error))?;
    if !metadata.is_file() {
        return Err(AtlasError::NotFound(path));
    }

    let size = metadata.len();
    info!(
        target: "atlas::scanner",
        "reading file {} size={} max_bytes={}",
        path.display(),
        size,
        options.max_bytes
    );
    let limit = size.min(options.max_bytes);

    let mut bytes = Vec::with_capacity(limit as usize);
    let file = fs::File::open(&path).map_err(|error| AtlasError::io(&path, error))?;
    file.take(limit)
        .read_to_end(&mut bytes)
        .map_err(|error| AtlasError::io(&path, error))?;

    let contents =
        String::from_utf8(bytes).map_err(|_| AtlasError::BinaryFile { path: path.clone() })?;

    Ok(FileContent {
        path: relative_path.to_string_lossy().into_owned(),
        language: highlight_language(relative_path).to_string(),
        contents,
        truncated: size > options.max_bytes,
    })
}

/// Lists the immediate children of `relative_dir` within `root`, respecting
/// `.gitignore` and the configured exclusions. Directories are listed before
/// files, both sorted alphabetically.
pub fn read_directory(
    root: impl AsRef<Path>,
    relative_dir: impl AsRef<Path>,
    config: ExclusionConfig,
) -> Result<Vec<DirectoryEntry>> {
    let root = root.as_ref();
    let relative_dir = relative_dir.as_ref();
    let target = if relative_dir.as_os_str().is_empty() {
        root.to_path_buf()
    } else {
        root.join(relative_dir)
    };

    let entries = fs::read_dir(&target).map_err(|error| AtlasError::io(&target, error))?;

    let walker = TreeWalker::new(root, config)?;
    let mut result = Vec::new();

    for entry in entries.flatten() {
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        if file_type.is_symlink() {
            continue;
        }

        let name = entry.file_name();
        let name_str = name.to_string_lossy();

        // Hidden entries are not ordinary project content.
        if name_str.starts_with('.') {
            continue;
        }

        let relative_path = if relative_dir.as_os_str().is_empty() {
            name_str.to_string()
        } else {
            format!("{}/{}", relative_dir.to_string_lossy(), name_str)
        };

        if walker.is_skipped(&name_str, file_type.is_dir(), &relative_path) {
            continue;
        }

        if file_type.is_dir() {
            result.push(DirectoryEntry::Directory {
                name: name_str.to_string(),
                path: relative_path,
            });
        } else if file_type.is_file() {
            let size = entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
            result.push(DirectoryEntry::File {
                name: name_str.to_string(),
                path: relative_path,
                size,
            });
        }
    }

    result.sort_by(|a, b| {
        let (a_dir, a_name) = entry_sort_key(a);
        let (b_dir, b_name) = entry_sort_key(b);
        a_dir.cmp(&b_dir).reverse().then_with(|| a_name.cmp(b_name))
    });

    debug!(
        target: "atlas::scanner",
        "read_directory target={} entries={}",
        target.display(),
        result.len()
    );

    Ok(result)
}

fn entry_sort_key(entry: &DirectoryEntry) -> (bool, &str) {
    match entry {
        DirectoryEntry::Directory { name, .. } => (true, name.as_str()),
        DirectoryEntry::File { name, .. } => (false, name.as_str()),
    }
}

/// Walks a single directory, applying skip rules.
struct TreeWalker {
    gitignore: Option<Gitignore>,
    skip_names: std::collections::HashSet<&'static str>,
}

impl TreeWalker {
    fn new(root: &Path, config: ExclusionConfig) -> Result<Self> {
        let gitignore = load_gitignore(root);

        let mut skip_names: std::collections::HashSet<&'static str> =
            TREE_SKIP_NAMES.iter().copied().collect();
        for name in config.extra_skip_names {
            skip_names.insert(name);
        }

        Ok(Self {
            gitignore,
            skip_names,
        })
    }

    fn is_skipped(&self, name: &str, is_dir: bool, relative_path: &str) -> bool {
        if self.skip_names.contains(name) {
            return true;
        }
        if let Some(gitignore) = &self.gitignore {
            if matches!(
                gitignore.matched(Path::new(relative_path), is_dir),
                Match::Ignore(..)
            ) {
                return true;
            }
        }
        false
    }
}

fn load_gitignore(root: &Path) -> Option<Gitignore> {
    let gitignore_path = root.join(".gitignore");
    if !gitignore_path.is_file() {
        return None;
    }

    let contents = fs::read_to_string(&gitignore_path).ok()?;
    let mut builder = GitignoreBuilder::new(root);
    for line in contents.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let _ = builder.add_line(None, line);
    }
    builder.build().ok()
}

/// Accumulated state for a single scan.
struct Walk {
    options: AnalyzeOptions,
    files: u64,
    directories: u64,
    bytes: u64,
    truncated: bool,
    languages: BTreeMap<&'static str, Aggregate>,
}

#[derive(Default)]
struct Aggregate {
    files: u64,
    bytes: u64,
}

impl Walk {
    fn new(options: AnalyzeOptions) -> Self {
        Self {
            options,
            files: 0,
            directories: 0,
            bytes: 0,
            truncated: false,
            languages: BTreeMap::new(),
        }
    }

    fn visit(&mut self, directory: &Path, depth: usize) {
        if self.truncated {
            return;
        }

        debug!(target: "atlas::scanner", "visiting directory {} depth={}", directory.display(), depth);

        let entries = match fs::read_dir(directory) {
            Ok(entries) => entries,
            Err(_) => return,
        };

        for entry in entries.flatten() {
            if self.truncated {
                return;
            }

            let file_type = match entry.file_type() {
                Ok(file_type) => file_type,
                Err(_) => continue,
            };

            if file_type.is_symlink() {
                continue;
            }

            let name = entry.file_name();
            let name = name.to_string_lossy();

            if file_type.is_dir() {
                if is_skipped_directory(&name) {
                    debug!(target: "atlas::scanner", "skipping directory {}", name);
                    continue;
                }
                if depth >= self.options.max_depth {
                    self.truncated = true;
                    warn!(target: "atlas::scanner", "max depth {} reached at {}", depth, directory.display());
                    return;
                }
                self.directories += 1;
                debug!(target: "atlas::scanner", "counting directory {} depth={}", name, depth + 1);
                self.visit(&entry.path(), depth + 1);
            } else if file_type.is_file() {
                if self.files >= self.options.max_files {
                    self.truncated = true;
                    warn!(target: "atlas::scanner", "max files {} reached", self.options.max_files);
                    return;
                }

                let size = entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
                let language = language_for(&name);
                let aggregate = self.languages.entry(language).or_default();
                aggregate.files += 1;
                aggregate.bytes += size;
                self.files += 1;
                self.bytes += size;
                debug!(target: "atlas::scanner", "file {} language={} size={}", name, language, size);
            }
        }
    }

    fn finish(self, root: PathBuf, started: Instant) -> ProjectSummary {
        info!(
            target: "atlas::scanner",
            "analysis complete root={} files={} directories={} bytes={} truncated={} duration_ms={}",
            root.display(),
            self.files,
            self.directories,
            self.bytes,
            self.truncated,
            started.elapsed().as_millis()
        );
        let name = root
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| root.to_string_lossy().into_owned());

        let mut languages: Vec<LanguageStat> = self
            .languages
            .into_iter()
            .map(|(language, aggregate)| LanguageStat {
                language: language.to_owned(),
                files: aggregate.files,
                bytes: aggregate.bytes,
                share: if self.files == 0 {
                    0.0
                } else {
                    (aggregate.files as f32) / (self.files as f32)
                },
            })
            .collect();

        languages.sort_by(|left, right| {
            right
                .files
                .cmp(&left.files)
                .then_with(|| right.bytes.cmp(&left.bytes))
                .then_with(|| left.language.cmp(&right.language))
        });
        languages.truncate(self.options.max_languages);

        ProjectSummary {
            root: root.to_string_lossy().into_owned(),
            name,
            file_count: self.files,
            directory_count: self.directories,
            total_bytes: self.bytes,
            languages,
            truncated: self.truncated,
            duration_ms: started.elapsed().as_millis() as u64,
        }
    }
}

fn is_skipped_directory(name: &str) -> bool {
    name.starts_with('.') || SKIPPED_DIRECTORIES.contains(&name)
}

/// Maps a file name to a coarse language label used for the overview chart.
fn language_for(file_name: &str) -> &'static str {
    let extension = Path::new(file_name)
        .extension()
        .map(|extension| extension.to_string_lossy().to_ascii_lowercase());

    match extension.as_deref() {
        Some("rs") => "Rust",
        Some("ts" | "tsx" | "mts" | "cts") => "TypeScript",
        Some("js" | "jsx" | "mjs" | "cjs") => "JavaScript",
        Some("py") => "Python",
        Some("go") => "Go",
        Some("java") => "Java",
        Some("kt" | "kts") => "Kotlin",
        Some("swift") => "Swift",
        Some("c" | "h") => "C",
        Some("cc" | "cpp" | "cxx" | "hpp" | "hh") => "C++",
        Some("cs") => "C#",
        Some("rb") => "Ruby",
        Some("php") => "PHP",
        Some("dart") => "Dart",
        Some("ex" | "exs") => "Elixir",
        Some("hs") => "Haskell",
        Some("lua") => "Lua",
        Some("zig") => "Zig",
        Some("vue") => "Vue",
        Some("svelte") => "Svelte",
        Some("css" | "scss" | "sass" | "less") => "Styles",
        Some("html" | "htm") => "HTML",
        Some("json" | "jsonc") => "JSON",
        Some("toml") => "TOML",
        Some("yaml" | "yml") => "YAML",
        Some("md" | "mdx") => "Markdown",
        Some("sh" | "bash" | "zsh" | "fish") => "Shell",
        Some("sql") => "SQL",
        Some("png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "ico") => "Assets",
        _ => "Other",
    }
}

/// Maps a file name to a Prism language id used for syntax highlighting.
pub fn highlight_language(file_name: &Path) -> &'static str {
    let extension = file_name
        .extension()
        .map(|extension| extension.to_string_lossy().to_ascii_lowercase());

    match extension.as_deref() {
        Some("ts") => "typescript",
        Some("mts" | "cts") => "typescript",
        Some("tsx") => "tsx",
        Some("js") => "javascript",
        Some("mjs" | "cjs") => "javascript",
        Some("jsx") => "jsx",
        Some("rs") => "rust",
        Some("py") => "python",
        Some("go") => "go",
        Some("java") => "java",
        Some("kt" | "kts") => "kotlin",
        Some("swift") => "swift",
        Some("c" | "h") => "c",
        Some("cc" | "cpp" | "cxx" | "hpp" | "hh") => "cpp",
        Some("cs") => "csharp",
        Some("rb") => "ruby",
        Some("php") => "php",
        Some("dart") => "dart",
        Some("ex" | "exs") => "elixir",
        Some("hs") => "haskell",
        Some("lua") => "lua",
        Some("zig") => "zig",
        Some("vue") => "vue",
        Some("svelte") => "svelte",
        Some("css" | "scss" | "sass" | "less") => "css",
        Some("html" | "htm") => "html",
        Some("json" | "jsonc") => "json",
        Some("toml") => "toml",
        Some("yaml" | "yml") => "yaml",
        Some("md" | "mdx") => "markdown",
        Some("sh" | "bash" | "zsh" | "fish") => "bash",
        Some("sql") => "sql",
        _ => "text",
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use std::fs;

    fn fixture(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("atlas-core-{name}-{}", std::process::id()));
        if root.exists() {
            fs::remove_dir_all(&root).unwrap();
        }
        fs::create_dir_all(&root).unwrap();
        root
    }

    fn write(root: &Path, relative: &str, contents: &str) {
        let path = root.join(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, contents).unwrap();
    }

    #[test]
    fn counts_files_and_groups_languages() {
        let root = fixture("groups");
        write(&root, "Cargo.toml", "[package]\n");
        write(&root, "src/main.rs", "fn main() {}\n");
        write(&root, "src/lib.rs", "pub fn add() {}\n");
        write(&root, "web/app.tsx", "export default 1;\n");
        write(&root, "README.md", "# readme\n");

        let summary = analyze_directory(&root).unwrap();

        assert_eq!(summary.file_count, 5);
        assert_eq!(summary.name, root.file_name().unwrap().to_string_lossy());
        assert!(summary.total_bytes > 0);
        assert!(!summary.truncated);

        let rust = summary
            .languages
            .iter()
            .find(|language| language.language == "Rust")
            .unwrap();
        assert_eq!(rust.files, 2);
        assert!((rust.share - 0.4).abs() < f32::EPSILON);

        let total_share: f32 = summary
            .languages
            .iter()
            .map(|language| language.share)
            .sum();
        assert!((total_share - 1.0).abs() < 1e-5);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn skips_vendor_and_hidden_directories() {
        let root = fixture("skips");
        write(&root, "src/index.ts", "export const x = 1;\n");
        write(
            &root,
            "node_modules/left-pad/index.js",
            "module.exports = 1;\n",
        );
        write(&root, "target/debug/app", "binary\n");
        write(&root, ".git/config", "[core]\n");

        let summary = analyze_directory(&root).unwrap();

        assert_eq!(summary.file_count, 1);
        assert_eq!(summary.languages[0].language, "TypeScript");

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reports_truncation_when_file_limit_is_reached() {
        let root = fixture("truncated");
        write(&root, "a.rs", "fn a() {}\n");
        write(&root, "b.rs", "fn b() {}\n");
        write(&root, "c.rs", "fn c() {}\n");

        let options = AnalyzeOptions {
            max_files: 2,
            ..AnalyzeOptions::default()
        };
        let summary = analyze_directory_with(&root, options).unwrap();

        assert_eq!(summary.file_count, 2);
        assert!(summary.truncated);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn missing_path_is_reported() {
        let root = std::env::temp_dir().join(format!("atlas-core-missing-{}", std::process::id()));
        let error = analyze_directory(&root).unwrap_err();
        assert!(matches!(error, AtlasError::NotFound(_)));
    }

    #[test]
    fn file_root_is_rejected() {
        let root = fixture("file-root");
        let file = root.join("file.txt");
        fs::write(&file, "hello").unwrap();

        let error = analyze_directory(&file).unwrap_err();
        assert!(matches!(error, AtlasError::NotADirectory(_)));

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn read_directory_lists_children_dirs_first() {
        let root = fixture("readdir");
        write(&root, "a.ts", "x\n");
        write(&root, "b.ts", "y\n");
        fs::create_dir_all(root.join("sub")).unwrap();
        write(&root, "sub/c.ts", "z\n");

        let entries = read_directory(&root, "", ExclusionConfig::default()).unwrap();
        let paths: Vec<_> = entries
            .iter()
            .map(|e| match e {
                DirectoryEntry::Directory { path, .. } => path.clone(),
                DirectoryEntry::File { path, .. } => path.clone(),
            })
            .collect();
        assert_eq!(paths, vec!["sub", "a.ts", "b.ts"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn read_directory_excludes_ignored_and_skipped() {
        let root = fixture("ignore");
        fs::write(root.join(".gitignore"), "ignored.txt\n*.log\n").unwrap();
        write(&root, "keep.ts", "x\n");
        write(&root, "ignored.txt", "x\n");
        write(&root, "debug.log", "x\n");
        write(&root, "node_modules/dep/index.js", "x\n");
        write(&root, ".hidden", "x\n");

        let entries = read_directory(&root, "", ExclusionConfig::default()).unwrap();
        let names: Vec<_> = entries
            .iter()
            .map(|e| match e {
                DirectoryEntry::Directory { name, .. } => name.clone(),
                DirectoryEntry::File { name, .. } => name.clone(),
            })
            .collect();
        assert_eq!(names, vec!["keep.ts"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn read_file_returns_contents_and_language() {
        let root = fixture("readfile");
        write(&root, "app.ts", "const x: number = 1;\n");

        let content = read_file(&root, "app.ts", ReadFileOptions::default()).unwrap();
        assert_eq!(content.language, "typescript");
        assert_eq!(content.contents, "const x: number = 1;\n");
        assert!(!content.truncated);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn read_file_flags_truncation() {
        let root = fixture("truncate");
        let long = "a".repeat(100);
        write(&root, "big.txt", &long);

        let content = read_file(&root, "big.txt", ReadFileOptions { max_bytes: 10 }).unwrap();
        assert_eq!(content.contents.len(), 10);
        assert!(content.truncated);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn read_file_rejects_binary() {
        let root = fixture("binary");
        let path = root.join("image.png");
        fs::write(&path, vec![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).unwrap();

        let error = read_file(&root, "image.png", ReadFileOptions::default()).unwrap_err();
        assert!(matches!(error, AtlasError::BinaryFile { .. }));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn open_repository_reports_git_state() {
        let root = fixture("repo");
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join(".git").join("HEAD"), "ref: refs/heads/main\n").unwrap();
        write(&root, "a.ts", "x\n");

        let info = open_repository(&root).unwrap();
        assert!(info.is_git_repo);
        assert_eq!(info.branch.as_deref(), Some("main"));
        assert_eq!(info.file_count, 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn open_repository_rejects_missing_path() {
        let root = std::env::temp_dir().join(format!("atlas-open-missing-{}", std::process::id()));
        let error = open_repository(&root).unwrap_err();
        assert!(matches!(error, AtlasError::NotFound(_)));
    }
}
