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
