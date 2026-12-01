import { describe, expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AppShell } from "@/app/AppShell";

describe("AppShell", () => {
  it("renders the shell and switches between views", () => {
    render(<AppShell />);

    expect(screen.getByRole("link", { name: /explore workspace/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /repository/i }));
    expect(screen.getByText(/No repository open/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /symbols/i }));
    expect(screen.getByRole("heading", { name: /Symbols/i })).toBeInTheDocument();
  });
});
