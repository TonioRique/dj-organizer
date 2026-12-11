import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { CamelotKey } from "../lib/camelot";
import { CamelotWheel } from "./CamelotWheel";

function Harness() {
  const [selected, setSelected] = useState<CamelotKey | null>(null);
  return (
    <CamelotWheel
      counts={
        new Map([
          ["8A", 3],
          ["9A", 1],
        ])
      }
      selected={selected}
      current={null}
      onSelect={setSelected}
    />
  );
}

describe("CamelotWheel", () => {
  it("has one tab stop and moves around the wheel with the arrow keys", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const keys = screen.getAllByRole("button");
    expect(keys).toHaveLength(24);
    expect(keys.filter((key) => key.getAttribute("tabindex") === "0")).toHaveLength(1);

    await user.tab();
    expect(document.activeElement).toHaveAccessibleName(/^8A, A minor, 3 tracks/);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toHaveAccessibleName(/^9A, E minor, 1 track$/);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toHaveAccessibleName(/^9B, G major/);
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(document.activeElement).toHaveAccessibleName(/^1B, B major/);
  });

  it("picks a key with Enter, marks its neighbours and clears with Escape", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: /^8A,/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^9A,.*mixes with 8A/ })).toBeInTheDocument();
    expect(screen.getByText("4 tracks mix")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: /^8A,/ })).toHaveAttribute("aria-pressed", "false");
  });
});
