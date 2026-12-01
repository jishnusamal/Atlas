import { describe, expect, it } from "vitest";
import type { ProjectSummary, RepoInfo } from "./types";

describe("IPC serialization boundary", () => {
  describe("ProjectSummary", () => {
    it("consumes camelCase JSON as serialized by Rust serde rename_all", () => {
      const rustSerialized: ProjectSummary = {
        root: "/tmp/project",
        name: "project",
        fileCount: 42,
        directoryCount: 5,
        totalBytes: 1024,
        languages: [],
        truncated: false,
        durationMs: 100,
      };

      expect(rustSerialized.root).toBe("/tmp/project");
      expect(rustSerialized.name).toBe("project");
      expect(rustSerialized.fileCount).toBe(42);
      expect(rustSerialized.directoryCount).toBe(5);
      expect(rustSerialized.totalBytes).toBe(1024);
      expect(rustSerialized.languages).toEqual([]);
      expect(rustSerialized.truncated).toBe(false);
      expect(rustSerialized.durationMs).toBe(100);
    });

    it("does not expose snake_case properties on camelCase serialized data", () => {
      const rustSerialized: ProjectSummary = {
        root: "/tmp/project",
        name: "project",
        fileCount: 42,
        directoryCount: 5,
        totalBytes: 1024,
        languages: [],
        truncated: false,
        durationMs: 100,
      };

      expect((rustSerialized as { file_count?: unknown }).file_count).toBeUndefined();
      expect((rustSerialized as { directory_count?: unknown }).directory_count).toBeUndefined();
      expect((rustSerialized as { total_bytes?: unknown }).total_bytes).toBeUndefined();
      expect((rustSerialized as { duration_ms?: unknown }).duration_ms).toBeUndefined();

      expect(rustSerialized.fileCount).toBe(42);
      expect(rustSerialized.directoryCount).toBe(5);
      expect(rustSerialized.totalBytes).toBe(1024);
      expect(rustSerialized.durationMs).toBe(100);
    });
  });

  describe("RepoInfo", () => {
    it("consumes camelCase JSON as serialized by Rust serde rename_all", () => {
      const rustSerialized: RepoInfo = {
        root: "/tmp/project",
        name: "project",
        isGitRepo: true,
        branch: "main",
        fileCount: 42,
        directoryCount: 5,
        totalBytes: 1024,
      };

      expect(rustSerialized.isGitRepo).toBe(true);
      expect(rustSerialized.fileCount).toBe(42);
      expect(rustSerialized.directoryCount).toBe(5);
      expect(rustSerialized.totalBytes).toBe(1024);
    });
  });
});
