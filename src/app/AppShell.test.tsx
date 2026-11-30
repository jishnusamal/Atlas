import { describe, expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AppShell } from "@/app/AppShell";

describe("AppShell", () => {
  it("renders the shell and switches between views", () => {
    render(<AppShell />);

    expect(screen.getByRole("link", { name: /overview/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: /Atlas/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /explore workspace/i }));
    expect(screen.getByText(/Pick a folder/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /settings/i }));
    expect(screen.getByText(/Application/i)).toBeInTheDocument();
  });
});
