import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Graph } from "@/app/views/Graph";
import { AppProvider } from "@/app/AppContext";

vi.mock("@/lib/tauri/client", () => ({
  bridge: {
    getIndexStatus: vi.fn(),
    getDependencyGraph: vi.fn(),
    indexRepository: vi.fn(),
    cancelIndexing: vi.fn(),
  },
}));

describe("Graph", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("renders the index prompt when no repository is set", () => {
    render(
      <AppProvider>
        <Graph />
      </AppProvider>,
    );
    expect(screen.getByRole("heading", { name: /Dependency Graph/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Index$/ })).toBeInTheDocument();
  });
});
