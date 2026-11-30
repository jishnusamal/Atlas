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
  file_count: number;
  directory_count: number;
  total_bytes: number;
  languages: LanguageStat[];
  truncated: boolean;
  duration_ms: number;
}

export interface RepoInfo {
  root: string;
  name: string;
  is_git_repo: boolean;
  branch: string | null;
  file_count: number;
  directory_count: number;
  total_bytes: number;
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

export interface AppError {
  code: string;
  message: string;
}
