// Types mirrored from the Rust command surface so the frontend can branch on
// stable error codes instead of parsing human readable messages.

export interface LanguageStat {
  language: string;
  files: number;
  bytes: number;
  share: number;
}

export interface ProjectSummary {
  root: string;
  name: string;
  fileCount: number;
  directoryCount: number;
  totalBytes: number;
  languages: LanguageStat[];
  truncated: boolean;
  durationMs: number;
}

export interface SymbolKindCount {
  kind: string;
  count: number;
}

export interface DependencyStats {
  total: number;
  resolved: number;
  ambiguous: number;
  unresolved: number;
  cycle_count: number;
}

export interface RepositoryOverviewDto {
  repo: RepoInfoDto;
  index_status: IndexStatusRecord | null;
  symbol_kind_counts: SymbolKindCount[];
  total_symbols: number;
  dependency_stats: DependencyStats;
  languages: LanguageStat[];
}

export interface RepoInfoDto {
  root: string;
  name: string;
  is_git_repo: boolean;
  branch: string | null;
  file_count: number;
  directory_count: number;
  total_bytes: number;
}

export interface RepoInfo {
  root: string;
  name: string;
  isGitRepo: boolean;
  branch: string | null;
  fileCount: number;
  directoryCount: number;
  totalBytes: number;
}

export interface DirectoryEntryDirectory {
  kind: "directory";
  name: string;
  path: string;
}

export interface DirectoryEntryFile {
  kind: "file";
  name: string;
  path: string;
  size: number;
}

export type DirectoryEntry = DirectoryEntryDirectory | DirectoryEntryFile;

export interface FileContent {
  path: string;
  language: string;
  contents: string;
  truncated: boolean;
}

export interface AppInfo {
  name: string;
  version: string;
  identifier: string;
  platform: string;
  engine_version: string;
  log_directory: string | null;
}

export type SymbolKind =
  | "function"
  | "class"
  | "method"
  | "interface"
  | "type_alias"
  | "enum"
  | "variable"
  | "import"
  | "export";

export interface Symbol {
  name: string;
  kind: SymbolKind;
  filePath: string;
  startLine: number;
  endLine: number;
  startColumn: number;
  endColumn: number;
  parentName: string | null;
  parentKind: SymbolKind | null;
  isExport: boolean;
}

export interface IndexStatusRecord {
  status: string;
  filesIndexed: number;
  totalFiles: number;
  symbolsCount: number;
  updatedAt: number;
}

export interface SymbolRow {
  filePath: string;
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  startColumn: number;
  endColumn: number;
  parentName: string | null;
  parentKind: string | null;
  isExport: boolean;
}

export type SearchScope = "symbols" | "files" | "content";

export interface ContentHit {
  filePath: string;
  snippet: string;
  score: number;
}

export interface SearchFilters {
  name?: string;
  kind?: SymbolKind;
  directory?: string;
  file?: string;
  isExport?: boolean;
  limit?: number;
}

export interface IndexingResultDto {
  status: string;
  files: number;
  symbols: number;
  errors: number;
}

export interface AppError {
  code: string;
  message: string;
}

export type GraphNodeKind = "repository" | "file" | "symbol";

export type GraphEdgeKind = "import" | "re_export" | "symbol_ref";

export type GraphEdgeResolution = "resolved" | "ambiguous" | "unresolved";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  filePath: string | null;
  symbolName: string | null;
  startLine: number | null;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  resolution: GraphEdgeResolution;
  candidates: string[];
  sourceFile: string;
  line: number;
}

export interface DependencyGraph {
  repoRoot: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  cycles: string[][];
}
