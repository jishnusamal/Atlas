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
  ContentHit,
  DependencyGraph,
  DirectoryEntry,
  FileContent,
  IndexingResultDto,
  IndexStatusRecord,
  ProjectSummary,
  RepoInfo,
  RepositoryOverviewDto,
  SearchFilters,
  SearchScope,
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

  searchSymbols: (path: string, filters: SearchFilters) =>
    call<SymbolRow[]>("search_symbols", {
      path,
      name: filters.name,
      kind: filters.kind,
      directory: filters.directory,
      file: filters.file,
      is_export: filters.isExport,
      limit: filters.limit,
    }),

  searchFiles: (path: string, query: string, limit?: number) =>
    call<string[]>("search_files", { path, query, limit }),

  searchContent: (path: string, query: string, limit?: number) =>
    call<ContentHit[]>("search_content", { path, query, limit }),

  getDependencyGraph: (path: string) => call<DependencyGraph>("get_dependency_graph", { path }),

  getRepositoryOverview: (path: string) =>
    call<RepositoryOverviewDto>("get_repository_overview", { path }),

  /** Unified search across symbols, files, and content. Results are tagged by scope. */
  search: async (
    path: string,
    query: string,
    scopes: SearchScope[] = ["symbols", "files", "content"],
  ): Promise<{ symbols: SymbolRow[]; files: string[]; content: ContentHit[] }> => {
    const [symbols, files, content] = await Promise.all([
      scopes.includes("symbols")
        ? bridge.searchSymbols(path, { name: query, limit: 200 })
        : Promise.resolve({ ok: true, data: [] }),
      scopes.includes("files")
        ? bridge.searchFiles(path, query, 200)
        : Promise.resolve({ ok: true, data: [] }),
      scopes.includes("content")
        ? bridge.searchContent(path, query, 200)
        : Promise.resolve({ ok: true, data: [] }),
    ]);
    if (!symbols.ok || !files.ok || !content.ok) {
      return { symbols: [], files: [], content: [] };
    }
    return {
      symbols: symbols.data,
      files: files.data,
      content: content.data,
    };
  },
};
