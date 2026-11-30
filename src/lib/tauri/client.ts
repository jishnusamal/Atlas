// Typed boundary between the frontend and Tauri commands.
//
// Commands return a discriminated `{ ok, data } | { ok, error }` envelope so
// callers handle success and failure explicitly. Errors carry a stable `code`
// defined on the Rust side.

import { invoke, isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

import type {
  AppError,
  AppInfo,
  DirectoryEntry,
  FileContent,
  IndexingResultDto,
  IndexStatusRecord,
  ProjectSummary,
  RepoInfo,
  SymbolRow,
} from "./types";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: AppError };

function desktopOnly(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

function mapError(error: unknown): AppError {
  if (typeof error === "string") {
    return { code: "invoke_error", message: error };
  }
  if (error instanceof Error) {
    return { code: error.name || "invoke_error", message: error.message };
  }
  return { code: "unknown_error", message: String(error ?? "An unknown error occurred.") };
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<ApiResult<T>> {
  if (!desktopOnly()) {
    return {
      ok: false,
      error: {
        code: "not_desktop",
        message: "This command requires the Tauri desktop runtime.",
      },
    };
  }

  try {
    const data = await invoke<T>(command, args ?? {});
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: mapError(error) };
  }
}

/** Thin client over the registered Tauri commands. */
export const bridge = {
  getAppInfo: () => call<AppInfo>("app_info"),

  analyzeWorkspace: (path: string) => call<ProjectSummary>("analyze_workspace", { path }),

  openRepository: (path: string) => call<RepoInfo>("open_repository", { path }),

  readDirectory: (path: string, relativeDir: string) =>
    call<DirectoryEntry[]>("read_directory", { path, relative_dir: relativeDir }),

  readFile: (path: string, relativePath: string) =>
    call<FileContent>("read_file", { path, relative_path: relativePath }),

  pickDirectory: async (): Promise<ApiResult<string | null>> => {
    if (!desktopOnly()) {
      return {
        ok: false,
        error: {
          code: "not_desktop",
          message: "Folder selection requires the Tauri desktop runtime.",
        },
      };
    }

    try {
      const selected = await open({ directory: true, multiple: false });
      return { ok: true, data: selected ?? null };
    } catch (error) {
      return { ok: false, error: mapError(error) };
    }
  },

  indexRepository: (path: string) => call<IndexingResultDto>("index_repository", { path }),

  cancelIndexing: () => call<void>("cancel_indexing", {}),

  reindexRepository: (path: string) => call<IndexingResultDto>("reindex_repository", { path }),

  getIndexStatus: (path: string) => call<IndexStatusRecord | null>("get_index_status", { path }),

  getSymbols: (path: string, relativePath?: string) =>
    call<SymbolRow[]>("get_symbols", { path, relative_path: relativePath }),
};
