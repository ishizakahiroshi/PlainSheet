import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MenuButton } from "../components/MenuButton";
import type { MenuEntry } from "../lib/menu";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MenuButton and MenuList", () => {
  it("opens on the first usable item and runs it after closing", () => {
    const triggerRefHolder = { activeAtRun: null as Element | null };
    const run = vi.fn(() => {
      triggerRefHolder.activeAtRun = document.activeElement;
    });
    const entries = (): MenuEntry[] => [
      { kind: "item", id: "first", label: "First", reason: "Not ready", action: vi.fn() },
      { kind: "item", id: "second", label: "Second", action: run },
    ];
    render(<MenuButton label="Actions" entries={entries} />);
    const button = screen.getByRole("button", { name: "Actions" });
    fireEvent.click(button);

    const second = screen.getByRole("menuitem", { name: "Second" });
    expect(second).toHaveFocus();

    fireEvent.keyDown(second, { key: "Enter" });
    expect(run).toHaveBeenCalledTimes(1);
    expect(triggerRefHolder.activeAtRun).toBe(button);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on Escape, on Tab and on a press outside", () => {
    const entries = (): MenuEntry[] => [
      { kind: "item", id: "one", label: "One", action: vi.fn() },
    ];
    render(
      <div>
        <MenuButton label="Actions" entries={entries} />
        <button type="button">Outside</button>
      </div>,
    );
    const button = screen.getByRole("button", { name: "Actions" });
    const outside = screen.getByRole("button", { name: "Outside" });

    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "One" }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).toHaveFocus();

    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "One" }), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).toHaveFocus();

    fireEvent.click(button);
    outside.focus();
    fireEvent.pointerDown(outside);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).not.toHaveFocus();
  });

  it("toggles with its own button", () => {
    const entries = (): MenuEntry[] => [
      { kind: "item", id: "one", label: "One", action: vi.fn() },
    ];
    render(<MenuButton label="Actions" entries={entries} />);
    const button = screen.getByRole("button", { name: "Actions" });
    fireEvent.click(button);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.pointerDown(button);
    fireEvent.click(button);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("explains a disabled item", () => {
    const entries = (): MenuEntry[] => [
      { kind: "item", id: "locked", label: "Locked", reason: "Select rows first", action: vi.fn() },
    ];
    render(<MenuButton label="Actions" entries={entries} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));

    const item = screen.getByRole("menuitem", { name: /Locked/ });
    expect(item).toBeDisabled();
    expect(item).toHaveTextContent("Select rows first");
  });

  it("opens and leaves a submenu with the arrow keys", () => {
    const entries = (): MenuEntry[] => [
      {
        kind: "submenu",
        id: "more",
        label: "Row menu",
        items: [{ kind: "item", id: "child", label: "Child action", action: vi.fn() }],
      },
    ];
    render(<MenuButton label="Actions" entries={entries} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));

    const parentItem = screen.getByRole("menuitem", { name: "Row menu" });
    expect(parentItem).toHaveFocus();

    fireEvent.keyDown(parentItem, { key: "ArrowRight" });
    const childItem = screen.getByRole("menuitem", { name: "Child action" });
    expect(childItem).toHaveFocus();

    fireEvent.keyDown(childItem, { key: "ArrowLeft" });
    expect(screen.queryByRole("menuitem", { name: "Child action" })).toBeNull();
    expect(parentItem).toHaveFocus();
  });

  it("ignores keys while composing", () => {
    const run = vi.fn();
    const entries = (): MenuEntry[] => [{ kind: "item", id: "one", label: "One", action: run }];
    render(<MenuButton label="Actions" entries={entries} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));

    const item = screen.getByRole("menuitem", { name: "One" });
    fireEvent.keyDown(item, { key: "Enter", isComposing: true });
    fireEvent.keyDown(item, { key: "Escape", isComposing: true });
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("keeps its place while the owner redraws", () => {
    const makeEntries = (): MenuEntry[] => [
      { kind: "item", id: "one", label: "One", action: vi.fn() },
      { kind: "item", id: "two", label: "Two", action: vi.fn() },
    ];
    const { rerender } = render(<MenuButton label="Actions" entries={() => makeEntries()} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));

    const first = screen.getByRole("menuitem", { name: "One" });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    const second = screen.getByRole("menuitem", { name: "Two" });
    expect(second).toHaveFocus();

    rerender(<MenuButton label="Actions" entries={() => makeEntries()} />);
    expect(screen.getByRole("menuitem", { name: "Two" })).toHaveFocus();
  });

  it("opens a submenu once per press and closes everything on select", () => {
    const childAction = vi.fn();
    const entries = (): MenuEntry[] => [
      {
        kind: "submenu",
        id: "sub",
        label: "Submenu",
        items: [{ kind: "item", id: "leaf", label: "Leaf", action: childAction }],
      },
    ];
    render(<MenuButton label="Actions" entries={entries} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));

    const sub = screen.getByRole("menuitem", { name: "Submenu" });
    fireEvent.pointerDown(sub);
    fireEvent.click(sub);
    expect(screen.getByRole("menuitem", { name: "Leaf" })).toBeInTheDocument();

    fireEvent.pointerDown(sub);
    fireEvent.click(sub);
    expect(screen.queryByRole("menuitem", { name: "Leaf" })).toBeNull();

    fireEvent.pointerDown(sub);
    fireEvent.click(sub);
    const leaf = screen.getByRole("menuitem", { name: "Leaf" });
    fireEvent.click(leaf);
    expect(screen.queryAllByRole("menu")).toHaveLength(0);
    expect(childAction).toHaveBeenCalledTimes(1);
  });

  it("closes a submenu when its parent scrolls", () => {
    const entries = (): MenuEntry[] => [
      {
        kind: "submenu",
        id: "sub",
        label: "Submenu",
        items: [{ kind: "item", id: "leaf", label: "Leaf", action: vi.fn() }],
      },
    ];
    render(<MenuButton label="Actions" entries={entries} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));

    const parentMenu = screen.getByRole("menu");
    const sub = screen.getByRole("menuitem", { name: "Submenu" });
    fireEvent.keyDown(sub, { key: "ArrowRight" });
    expect(screen.getAllByRole("menu")).toHaveLength(2);
    expect(screen.getByRole("menuitem", { name: "Leaf" })).toHaveFocus();

    fireEvent.scroll(parentMenu);
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(sub).toHaveFocus();
  });
});
