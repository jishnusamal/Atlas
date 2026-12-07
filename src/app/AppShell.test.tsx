import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { AppShell } from "@/app/AppShell";

describe("AppShell", () => {
  it("renders the shell and shows Welcome when no repository is open", () => {
    render(<AppShell />);

    expect(screen.getByRole("heading", { name: /Codebase Studio/i })).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /Open repository/i }).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it("renders the primary navigation links", () => {
    render(<AppShell />);

    expect(screen.getByRole("link", { name: /Overview/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Explorer/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Architecture/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Symbols/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Impact/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Search/i })).toBeInTheDocument();
  });
});
