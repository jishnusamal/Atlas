//! SQLite index store owned by the desktop shell.
//!
//! The analysis engine produces symbols in memory; this layer persists them
//! (plus repository, file, and indexing-status metadata) in SQLite so the
//! index survives app restarts.

use std::path::Path;

use atlas_core::{EdgeKind, RawModuleEdge, Symbol, SymbolKind};
use rusqlite::Connection;
use serde::Serialize;

/// Current index schema version. Bump this when the schema changes and add a
/// migration in [`IndexStore::open`].
const INDEX_SCHEMA_VERSION: &str = "3";

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS schema_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS repositories (
    id         INTEGER PRIMARY KEY,
    root_path  TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
    id           INTEGER PRIMARY KEY,
    repo_id      INTEGER NOT NULL REFERENCES repositories(id),
    relative_path TEXT NOT NULL,
    language     TEXT NOT NULL,
    fts_rowid    INTEGER,
    UNIQUE (repo_id, relative_path)
);

CREATE TABLE IF NOT EXISTS symbols (
    id           INTEGER PRIMARY KEY,
    file_id      INTEGER NOT NULL REFERENCES files(id),
    name         TEXT NOT NULL,
    kind         TEXT NOT NULL,
    start_line   INTEGER NOT NULL,
    end_line     INTEGER NOT NULL,
    start_column INTEGER NOT NULL,
    end_column   INTEGER NOT NULL,
    parent_name  TEXT,
    parent_kind  TEXT,
    is_export    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS module_edges (
    repo_id     INTEGER NOT NULL,
    source_file TEXT NOT NULL,
    specifier   TEXT NOT NULL,
    line        INTEGER NOT NULL,
    kind        TEXT NOT NULL,
    symbol      TEXT,
    UNIQUE (repo_id, source_file, specifier, line)
);

CREATE TABLE IF NOT EXISTS index_status (
    repo_id       INTEGER PRIMARY KEY REFERENCES repositories(id),
    status        TEXT NOT NULL,
    files_indexed INTEGER NOT NULL DEFAULT 0,
    total_files   INTEGER NOT NULL DEFAULT 0,
    symbols_count INTEGER NOT NULL DEFAULT 0,
    updated_at    INTEGER NOT NULL
);
"#;

/// Full-text search index for file contents.
///
/// A standalone FTS5 table populated alongside the `files` table during
/// indexing. Kept in sync per-file via [`IndexStore::replace_symbols_for_file`]
/// using the `fts_rowid` back-reference on `files`.
const CODE_FTS_SCHEMA: &str =
    "CREATE VIRTUAL TABLE IF NOT EXISTS code_fts USING fts5(repo_id, file_path, content);";

/// A content search hit returned by [`IndexStore::search_content`].
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentHit {
    /// Relative path of the matching file.
    pub file_path: String,
    /// FTS5 snippet with `<mark>` around matched terms.
    pub snippet: String,
    /// BM25 relevance score (lower is more relevant).
    pub score: f64,
}

/// A persisted symbol joined to its file.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolRow {
    pub file_path: String,
    pub name: String,
    pub kind: String,
    pub start_line: i64,
    pub end_line: i64,
    pub start_column: i64,
    pub end_column: i64,
    pub parent_name: Option<String>,
    pub parent_kind: Option<String>,
    pub is_export: bool,
}

/// A persisted raw (unresolved) module dependency edge.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModuleEdgeRow {
    /// File containing the import/export statement (relative to repo root).
    pub source_file: String,
    /// The module specifier string as written in source.
    pub specifier: String,
    /// 1-based line of the statement.
    pub line: i64,
    /// Import or re-export.
    pub kind: String,
    /// Optional imported/exported symbol name.
    pub symbol: Option<String>,
}

/// A persisted indexing status for a repository.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatusRecord {
    pub status: String,
    pub files_indexed: i64,
    pub total_files: i64,
    pub symbols_count: i64,
    pub updated_at: i64,
}

/// Repository identity and git state returned alongside overview data.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfoDto {
    pub root: String,
    pub name: String,
    pub is_git_repo: bool,
    pub branch: Option<String>,
    pub file_count: u64,
    pub directory_count: u64,
    pub total_bytes: u64,
}

/// Language distribution for a repository, aggregated from indexed files.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageStatRow {
    pub language: String,
    pub file_count: u64,
}

/// Handle to the SQLite index database.
pub struct IndexStore {
    conn: Connection,
    /// Whether the FTS5 virtual table is available (bundled SQLite may omit it).
    fts_available: bool,
}

impl IndexStore {
    /// Open (creating if needed) the index database at `db_path` and ensure
    /// the schema is present at the current version.
    pub fn open(db_path: &Path) -> rusqlite::Result<Self> {
        if let Some(parent) = db_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(db_path)?;
        conn.execute_batch(SCHEMA)?;

        // Migration from schema v1: add the fts_rowid back-reference column.
        let _ = conn.execute("ALTER TABLE files ADD COLUMN fts_rowid INTEGER", []);

        // FTS5 may be unavailable in some SQLite builds; tolerate its absence so
        // indexing still works (content search simply reports no results).
        let fts_available = conn.execute_batch(CODE_FTS_SCHEMA).is_ok();

        conn.execute(
            "INSERT OR REPLACE INTO schema_meta (key, value) VALUES (?1, ?2)",
            ("index_schema_version", INDEX_SCHEMA_VERSION),
        )?;
        conn.execute(
            "INSERT OR REPLACE INTO schema_meta (key, value) VALUES (?1, ?2)",
            ("parser_version", atlas_core::VERSION),
        )?;

        Ok(Self {
            conn,
            fts_available,
        })
    }

    /// Insert or update a repository and return its id.
    pub fn upsert_repository(&mut self, root_path: &str, name: &str) -> rusqlite::Result<i64> {
        let now = now_seconds();
        self.conn.execute(
            "INSERT INTO repositories (root_path, name, created_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(root_path) DO UPDATE SET name=excluded.name",
            (root_path, name, now),
        )?;
        let id: i64 = self.conn.query_row(
            "SELECT id FROM repositories WHERE root_path = ?1",
            (root_path,),
            |r| r.get(0),
        )?;
        Ok(id)
    }

    /// Insert or update a file and return its id.
    pub fn upsert_file(
        &mut self,
        repo_id: i64,
        relative_path: &str,
        language: &str,
    ) -> rusqlite::Result<i64> {
        self.conn.execute(
            "INSERT INTO files (repo_id, relative_path, language)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(repo_id, relative_path) DO UPDATE SET language=excluded.language",
            (repo_id, relative_path, language),
        )?;
        let id: i64 = self.conn.query_row(
            "SELECT id FROM files WHERE repo_id = ?1 AND relative_path = ?2",
            (repo_id, relative_path),
            |r| r.get(0),
        )?;
        Ok(id)
    }

    /// Replace all symbols for a file within a transaction, and keep the
    /// FTS5 content index in sync for that file.
    pub fn replace_symbols_for_file(
        &mut self,
        file_id: i64,
        content: &str,
        symbols: &[Symbol],
    ) -> rusqlite::Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM symbols WHERE file_id = ?1", (file_id,))?;
        let mut stmt = tx.prepare(
            "INSERT INTO symbols
             (file_id, name, kind, start_line, end_line, start_column, end_column, parent_name, parent_kind, is_export)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        )?;
        for symbol in symbols {
            stmt.execute((
                file_id,
                &symbol.name,
                symbol_kind_to_str(symbol.kind),
                symbol.start_line as i64,
                symbol.end_line as i64,
                symbol.start_column as i64,
                symbol.end_column as i64,
                symbol.parent_name.as_deref(),
                symbol.parent_kind.map(symbol_kind_to_str),
                symbol.is_export as i64,
            ))?;
        }
        drop(stmt);

        if self.fts_available {
            // Remove any prior FTS row for this file, then (re)index its content.
            let old_rowid: Option<i64> = tx
                .query_row(
                    "SELECT fts_rowid FROM files WHERE id = ?1",
                    (file_id,),
                    |r| r.get(0),
                )
                .ok()
                .flatten();
            if let Some(old) = old_rowid {
                let _ = tx.execute("DELETE FROM code_fts WHERE rowid = ?1", (old,));
            }
            let (repo_id, relative_path): (i64, String) = tx.query_row(
                "SELECT repo_id, relative_path FROM files WHERE id = ?1",
                (file_id,),
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            tx.execute(
                "INSERT INTO code_fts (repo_id, file_path, content) VALUES (?1, ?2, ?3)",
                (repo_id, relative_path, content),
            )?;
            let new_rowid: i64 = tx.last_insert_rowid();
            tx.execute(
                "UPDATE files SET fts_rowid = ?1 WHERE id = ?2",
                (new_rowid, file_id),
            )?;
        }

        tx.commit()?;
        Ok(())
    }

    /// Record the indexing status for a repository.
    pub fn set_index_status(
        &mut self,
        repo_id: i64,
        status: &str,
        files_indexed: i64,
        total_files: i64,
        symbols_count: i64,
    ) -> rusqlite::Result<()> {
        let now = now_seconds();
        self.conn.execute(
            "INSERT INTO index_status (repo_id, status, files_indexed, total_files, symbols_count, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(repo_id) DO UPDATE SET
               status=excluded.status,
               files_indexed=excluded.files_indexed,
               total_files=excluded.total_files,
               symbols_count=excluded.symbols_count,
               updated_at=excluded.updated_at",
            (repo_id, status, files_indexed, total_files, symbols_count, now),
        )?;
        Ok(())
    }

    /// Remove a repository and all of its files, symbols, and status rows.
    pub fn delete_repository(&mut self, root_path: &str) -> rusqlite::Result<()> {
        let tx = self.conn.transaction()?;
        let repo_id: Option<i64> = match tx.query_row(
            "SELECT id FROM repositories WHERE root_path = ?1",
            (root_path,),
            |r| r.get(0),
        ) {
            Ok(id) => Some(id),
            Err(rusqlite::Error::QueryReturnedNoRows) => None,
            Err(e) => return Err(e),
        };
        if let Some(repo_id) = repo_id {
            if self.fts_available {
                let _ = tx.execute("DELETE FROM code_fts WHERE repo_id = ?1", (repo_id,));
            }
            tx.execute("DELETE FROM module_edges WHERE repo_id = ?1", (repo_id,))?;
            tx.execute("DELETE FROM index_status WHERE repo_id = ?1", (repo_id,))?;
            tx.execute(
                "DELETE FROM symbols WHERE file_id IN (SELECT id FROM files WHERE repo_id = ?1)",
                (repo_id,),
            )?;
            tx.execute("DELETE FROM files WHERE repo_id = ?1", (repo_id,))?;
            tx.execute("DELETE FROM repositories WHERE id = ?1", (repo_id,))?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Look up a repository id by root path.
    pub fn repo_id_for_path(&self, root_path: &str) -> rusqlite::Result<Option<i64>> {
        match self.conn.query_row(
            "SELECT id FROM repositories WHERE root_path = ?1",
            (root_path,),
            |r| r.get(0),
        ) {
            Ok(id) => Ok(Some(id)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Query the relative paths of all indexed files for a repository.
    pub fn get_files(&self, repo_id: i64) -> rusqlite::Result<Vec<String>> {
        let mut rows: Vec<String> = Vec::new();
        let mut stmt = self.conn.prepare(
            "SELECT relative_path FROM files
             WHERE repo_id = ?1
             ORDER BY relative_path",
        )?;
        let iter = stmt.query_map((repo_id,), |r| r.get(0))?;
        for path in iter {
            rows.push(path?);
        }
        Ok(rows)
    }

    /// Query language distribution for a repository: language name and file count.
    pub fn get_language_stats(&self, repo_id: i64) -> rusqlite::Result<Vec<LanguageStatRow>> {
        let mut rows: Vec<LanguageStatRow> = Vec::new();
        let mut stmt = self.conn.prepare(
            "SELECT language, COUNT(*) as file_count
             FROM files
             WHERE repo_id = ?1
             GROUP BY language
             ORDER BY file_count DESC, language ASC",
        )?;
        let iter = stmt.query_map((repo_id,), |r| {
            Ok(LanguageStatRow {
                language: r.get(0)?,
                file_count: r.get::<_, i64>(1)? as u64,
            })
        })?;
        for row in iter {
            rows.push(row?);
        }
        Ok(rows)
    }

    /// Query the indexing status for a repository root path.
    pub fn get_index_status(&self, root_path: &str) -> rusqlite::Result<Option<IndexStatusRecord>> {
        let row = self.conn.query_row(
            "SELECT status, files_indexed, total_files, symbols_count, updated_at
                 FROM index_status
                 JOIN repositories ON repositories.id = index_status.repo_id
                 WHERE repositories.root_path = ?1",
            (root_path,),
            |r| {
                Ok(IndexStatusRecord {
                    status: r.get(0)?,
                    files_indexed: r.get(1)?,
                    total_files: r.get(2)?,
                    symbols_count: r.get(3)?,
                    updated_at: r.get(4)?,
                })
            },
        );
        match row {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Query persisted symbols for a repository, optionally filtered to one file.
    pub fn get_symbols(
        &self,
        repo_id: i64,
        relative_path: Option<&str>,
    ) -> rusqlite::Result<Vec<SymbolRow>> {
        let mut rows: Vec<SymbolRow> = Vec::new();
        match relative_path {
            Some(path) => {
                let mut stmt = self.conn.prepare(
                    "SELECT f.relative_path, s.name, s.kind, s.start_line, s.end_line, s.start_column, s.end_column,
                            s.parent_name, s.parent_kind, s.is_export
                     FROM symbols s
                     JOIN files f ON f.id = s.file_id
                     WHERE f.repo_id = ?1 AND f.relative_path = ?2
                     ORDER BY s.start_line, s.name",
                )?;
                let symbol_iter = stmt.query_map((repo_id, path), |r| {
                    Ok(SymbolRow {
                        file_path: r.get(0)?,
                        name: r.get(1)?,
                        kind: r.get(2)?,
                        start_line: r.get(3)?,
                        end_line: r.get(4)?,
                        start_column: r.get(5)?,
                        end_column: r.get(6)?,
                        parent_name: r.get(7)?,
                        parent_kind: r.get(8)?,
                        is_export: r.get::<_, i64>(9)? != 0,
                    })
                })?;
                for symbol in symbol_iter {
                    rows.push(symbol?);
                }
            }
            None => {
                let mut stmt = self.conn.prepare(
                    "SELECT f.relative_path, s.name, s.kind, s.start_line, s.end_line, s.start_column, s.end_column,
                            s.parent_name, s.parent_kind, s.is_export
                     FROM symbols s
                     JOIN files f ON f.id = s.file_id
                     WHERE f.repo_id = ?1
                     ORDER BY f.relative_path, s.start_line, s.name",
                )?;
                let symbol_iter = stmt.query_map((repo_id,), |r| {
                    Ok(SymbolRow {
                        file_path: r.get(0)?,
                        name: r.get(1)?,
                        kind: r.get(2)?,
                        start_line: r.get(3)?,
                        end_line: r.get(4)?,
                        start_column: r.get(5)?,
                        end_column: r.get(6)?,
                        parent_name: r.get(7)?,
                        parent_kind: r.get(8)?,
                        is_export: r.get::<_, i64>(9)? != 0,
                    })
                })?;
                for symbol in symbol_iter {
                    rows.push(symbol?);
                }
            }
        }
        Ok(rows)
    }

    /// Replace all persisted module edges for a repository within a transaction.
    pub fn save_module_edges(
        &mut self,
        repo_id: i64,
        edges: &[RawModuleEdge],
    ) -> rusqlite::Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM module_edges WHERE repo_id = ?1", (repo_id,))?;
        let mut stmt = tx.prepare(
            "INSERT INTO module_edges
             (repo_id, source_file, specifier, line, kind, symbol)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )?;
        for edge in edges {
            stmt.execute((
                repo_id,
                &edge.source_file,
                &edge.specifier,
                edge.line as i64,
                edge_kind_to_str(edge.kind),
                edge.symbol.as_deref(),
            ))?;
        }
        drop(stmt);
        tx.commit()?;
        Ok(())
    }

    /// Query persisted raw module edges for a repository.
    pub fn get_module_edges(&self, repo_id: i64) -> rusqlite::Result<Vec<ModuleEdgeRow>> {
        let mut rows: Vec<ModuleEdgeRow> = Vec::new();
        let mut stmt = self.conn.prepare(
            "SELECT source_file, specifier, line, kind, symbol
             FROM module_edges
             WHERE repo_id = ?1
             ORDER BY source_file, line, specifier",
        )?;
        let iter = stmt.query_map((repo_id,), |r| {
            Ok(ModuleEdgeRow {
                source_file: r.get(0)?,
                specifier: r.get(1)?,
                line: r.get(2)?,
                kind: r.get(3)?,
                symbol: r.get(4)?,
            })
        })?;
        for edge in iter {
            rows.push(edge?);
        }
        Ok(rows)
    }

    /// Search persisted symbols with optional filters on name, kind, directory,
    /// file, and export status. All filtering happens server-side and results
    /// are capped by `limit` (default 200).
    #[allow(clippy::too_many_arguments)]
    pub fn search_symbols(
        &self,
        repo_id: i64,
        name: Option<&str>,
        kind: Option<&str>,
        directory: Option<&str>,
        file: Option<&str>,
        is_export: Option<bool>,
        limit: Option<usize>,
    ) -> rusqlite::Result<Vec<SymbolRow>> {
        let mut rows: Vec<SymbolRow> = Vec::new();
        let limit = limit.unwrap_or(200);
        let is_export_flag = is_export.map(|e| e as i64);
        let sql = "SELECT f.relative_path, s.name, s.kind, s.start_line, s.end_line, s.start_column, s.end_column,
                s.parent_name, s.parent_kind, s.is_export
             FROM symbols s
             JOIN files f ON f.id = s.file_id
             WHERE f.repo_id = ?1
               AND (?2 IS NULL OR s.name LIKE '%' || ?2 || '%')
               AND (?3 IS NULL OR s.kind = ?3)
               AND (?4 IS NULL OR f.relative_path = ?4 OR f.relative_path LIKE ?4 || '/%')
               AND (?5 IS NULL OR f.relative_path = ?5)
               AND (?6 IS NULL OR s.is_export = ?6)
             ORDER BY f.relative_path, s.start_line, s.name
             LIMIT ?7";
        let mut stmt = self.conn.prepare(sql)?;
        let symbol_iter = stmt.query_map(
            rusqlite::params![repo_id, name, kind, directory, file, is_export_flag, limit],
            |r| {
                Ok(SymbolRow {
                    file_path: r.get(0)?,
                    name: r.get(1)?,
                    kind: r.get(2)?,
                    start_line: r.get(3)?,
                    end_line: r.get(4)?,
                    start_column: r.get(5)?,
                    end_column: r.get(6)?,
                    parent_name: r.get(7)?,
                    parent_kind: r.get(8)?,
                    is_export: r.get::<_, i64>(9)? != 0,
                })
            },
        )?;
        for symbol in symbol_iter {
            rows.push(symbol?);
        }
        Ok(rows)
    }

    /// Search indexed filenames matching `query` (substring, case-insensitive).
    pub fn search_files(
        &self,
        repo_id: i64,
        query: &str,
        limit: Option<usize>,
    ) -> rusqlite::Result<Vec<String>> {
        let mut rows: Vec<String> = Vec::new();
        let limit = limit.unwrap_or(200);
        let sql = "SELECT relative_path FROM files
             WHERE repo_id = ?1
               AND (?2 = '' OR relative_path LIKE '%' || ?2 || '%')
             ORDER BY relative_path
             LIMIT ?3";
        let mut stmt = self.conn.prepare(sql)?;
        let iter = stmt.query_map(rusqlite::params![repo_id, query, limit], |r| r.get(0))?;
        for path in iter {
            rows.push(path?);
        }
        Ok(rows)
    }

    /// Search file contents via FTS5. Returns no results when FTS5 is
    /// unavailable (`fts_available` is false).
    pub fn search_content(
        &self,
        repo_id: i64,
        query: &str,
        limit: Option<usize>,
    ) -> rusqlite::Result<Vec<ContentHit>> {
        let mut rows: Vec<ContentHit> = Vec::new();
        if !self.fts_available {
            return Ok(rows);
        }
        let limit = limit.unwrap_or(200);
        // An empty query matches nothing in FTS5; return empty rather than error.
        if query.trim().is_empty() {
            return Ok(rows);
        }
        let sql = "SELECT file_path,
                          snippet(code_fts, 2, '<mark>', '</mark>', '...', 10),
                          bm25(code_fts)
                   FROM code_fts
                   WHERE repo_id = ?1 AND code_fts MATCH ?2
                   ORDER BY score ASC
                   LIMIT ?3";
        let mut stmt = self.conn.prepare(sql)?;
        let iter = stmt.query_map(rusqlite::params![repo_id, query, limit], |r| {
            Ok(ContentHit {
                file_path: r.get(0)?,
                snippet: r.get(1)?,
                score: r.get(2)?,
            })
        })?;
        for hit in iter {
            rows.push(hit?);
        }
        Ok(rows)
    }
}

fn symbol_kind_to_str(kind: SymbolKind) -> &'static str {
    match kind {
        SymbolKind::Function => "function",
        SymbolKind::Class => "class",
        SymbolKind::Method => "method",
        SymbolKind::Interface => "interface",
        SymbolKind::TypeAlias => "type_alias",
        SymbolKind::Enum => "enum",
        SymbolKind::Variable => "variable",
        SymbolKind::Import => "import",
        SymbolKind::Export => "export",
    }
}

fn edge_kind_to_str(kind: EdgeKind) -> &'static str {
    match kind {
        EdgeKind::Import => "import",
        EdgeKind::ReExport => "re_export",
        EdgeKind::SymbolRef => "symbol_ref",
    }
}

fn now_seconds() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}
