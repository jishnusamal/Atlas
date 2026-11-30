import { beforeEach, describe, expect, it, vi } from "vitest";
import { bridge } from "@/lib/tauri/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

vi.mock("@tauri-apps/api/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/core")>();
  return {
    ...actual,
    invoke: vi.fn(),
    isTauri: vi.fn(() => true),
  };
});

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
}));

const mockInvoke = vi.mocked(invoke);
const mockIsTauri = vi.mocked(isTauri);
const mockOpen = vi.mocked(open);

describe("bridge.getAppInfo", () => {
  const appInfo = {
    name: "Atlas",
    version: "0.1.0",
    identifier: "com.jishnupsamal.atlas",
    platform: "darwin",
    engine_version: "0.1.0",
    log_directory: null,
  };

  beforeEach(() => {
    mockInvoke.mockReset();
    mockIsTauri.mockReturnValue(true);
  });

  it("wraps a successful invoke in the ok envelope", async () => {
    mockInvoke.mockResolvedValue(appInfo);

    const result = await bridge.getAppInfo();

    expect(result).toEqual({ ok: true, data: appInfo });
    expect(mockInvoke).toHaveBeenCalledWith("app_info", {});
  });

  it("wraps a rejected invoke in the error envelope", async () => {
    mockInvoke.mockRejectedValue(new Error("boom"));

    const result = await bridge.getAppInfo();

    expect(result).toEqual({
      ok: false,
      error: { code: "Error", message: "boom" },
    });
  });
});

describe("bridge.analyzeWorkspace", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockIsTauri.mockReturnValue(true);
  });

  it("forwards the path to the analyse_workspace command", async () => {
    mockInvoke.mockResolvedValue({ name: "x" });

    await bridge.analyzeWorkspace("/tmp/project");

    expect(mockInvoke).toHaveBeenCalledWith("analyze_workspace", { path: "/tmp/project" });
  });

  it("returns not_desktop outside the Tauri runtime", async () => {
    mockIsTauri.mockReturnValue(false);

    const result = await bridge.analyzeWorkspace("/tmp/project");

    expect(result).toEqual({
      ok: false,
      error: {
        code: "not_desktop",
        message: expect.any(String),
      },
    });
    expect(mockInvoke).not.toHaveBeenCalled();
  });
});

describe("bridge.pickDirectory", () => {
  beforeEach(() => {
    mockIsTauri.mockReturnValue(true);
  });

  it("returns null when the user cancels the dialog", async () => {
    mockOpen.mockResolvedValue(null);

    const result = await bridge.pickDirectory();

    expect(result).toEqual({ ok: true, data: null });
  });
});
