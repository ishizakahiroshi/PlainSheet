import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GridCellKind, type DataEditorProps } from "@glideapps/glide-data-grid";
import App from "../App";
import { SearchPanel } from "../components/SearchPanel";
import { setLocale } from "../lib/i18n";
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from "../lib/settings";

const harness = vi.hoisted(() => ({
  grid: null as DataEditorProps | null,
  // The cell whose editor is open. The grid draws the editor in #portal and
  // commits it when the pointer goes down anywhere else.
  editing: null as [number, number] | null,
}));

vi.mock("@glideapps/glide-data-grid", async (original) => {
  const actual = await original<typeof import("@glideapps/glide-data-grid")>();
  return {
    ...actual,
    DataEditor: React.forwardRef((props: DataEditorProps, ref) => {
      harness.grid = props;
      const canvas = React.useRef<HTMLButtonElement>(null);
      const editor = React.useRef<HTMLTextAreaElement>(null);
      React.useImperativeHandle(ref, () => ({
        scrollTo: vi.fn(),
        getBounds: () => ({ x: 30, y: 30, width: 120, height: 28 }),
        focus: () => canvas.current?.focus(),
      }));
      React.useEffect(() => {
        const commit = (event: MouseEvent) => {
          if (!harness.editing || editor.current?.contains(event.target as Node)) return;
          const cell = harness.editing;
          harness.editing = null;
          props.onCellEdited?.(cell, {
            kind: actual.GridCellKind.Text,
            data: editor.current!.value,
            displayData: editor.current!.value,
            allowOverlay: true,
          });
        };
        document.addEventListener("mousedown", commit, true);
        return () => document.removeEventListener("mousedown", commit, true);
      });
      return (
        <>
          <button ref={canvas} data-testid="canvas-boundary">
            Test canvas boundary
          </button>
          <div id="portal">
            <textarea ref={editor} aria-label="cell editor" />
          </div>
        </>
      );
    }),
  };
});

const written: string[] = [];
const showOpenFilePicker = vi.fn();

function csvHandle(csv: string, name = "rows.csv") {
  const bytes = new TextEncoder().encode(csv);
  const file = { name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer };
  return {
    name,
    getFile: async () => file as unknown as File,
    createWritable: async () => ({
      write: async (data: string) => void written.push(data),
      close: async () => undefined,
    }),
  };
}

beforeEach(() => {
  harness.grid = null;
  harness.editing = null;
  written.length = 0;
  localStorage.clear();
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_SETTINGS, locale: "en", useHeaderRow: false }),
  );
  setLocale("en");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  });
  showOpenFilePicker.mockReset().mockResolvedValue([csvHandle("a,b\nc,d\n")]);
  (window as unknown as Record<string, unknown>).showOpenFilePicker = showOpenFilePicker;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
  setLocale("ja");
});

async function openSheet() {
  render(<App />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open" })));
  await waitFor(() => expect(readCell(0, 0)).toBe("a"));
}

function readCell(col: number, row: number) {
  const value = harness.grid?.getCellContent([col, row]);
  return value?.kind === GridCellKind.Text ? value.data : "";
}

const press = (target: Element, key: string, init: KeyboardEventInit = {}) =>
  act(async () => void fireEvent.keyDown(target, { key, ...init }));

describe("shortcuts when nothing has the focus", () => {
  it("opens a file with Ctrl+O right after the app started", async () => {
    render(<App />);
    expect(document.body).toHaveFocus();
    await press(document.body, "o", { ctrlKey: true });
    expect(showOpenFilePicker).toHaveBeenCalledTimes(1);
  });

  it("runs a shortcut pressed inside the app once", async () => {
    await openSheet();
    await press(screen.getByTestId("canvas-boundary"), "o", { ctrlKey: true });
    expect(showOpenFilePicker).toHaveBeenCalledTimes(2);
  });

  it("does not run shortcuts behind an open dialog", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    await press(document.body, "o", { ctrlKey: true });
    expect(showOpenFilePicker).not.toHaveBeenCalled();
  });
});

describe("keyboard focus returns to the grid", () => {
  it("after Enter and Escape in the cell content bar", async () => {
    await openSheet();
    const bar = screen.getByRole("textbox", { name: "Cell content" });
    act(() => bar.focus());
    fireEvent.change(bar, { target: { value: "edited" } });
    await press(bar, "Enter");
    expect(readCell(0, 0)).toBe("edited");
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();

    act(() => bar.focus());
    fireEvent.change(bar, { target: { value: "dropped" } });
    await press(bar, "Escape");
    expect(readCell(0, 0)).toBe("edited");
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();
  });

  it("after a jump from the name box", async () => {
    await openSheet();
    const box = screen.getByRole("textbox", { name: "Name box" });
    act(() => box.focus());
    fireEvent.change(box, { target: { value: "B2" } });
    await press(box, "Enter");
    expect(box).toHaveValue("B2");
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();
  });

  it("when the search is closed", async () => {
    await openSheet();
    await press(screen.getByTestId("canvas-boundary"), "f", { ctrlKey: true });
    const find = screen.getByRole("textbox", { name: "Find" });
    expect(find).toHaveFocus();
    await press(find, "Escape");
    expect(screen.queryByRole("textbox", { name: "Find" })).not.toBeInTheDocument();
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();

    await press(screen.getByTestId("canvas-boundary"), "f", { ctrlKey: true });
    const regex = screen.getByRole("checkbox", { name: "Regex" });
    act(() => regex.focus());
    await press(regex, "Escape");
    expect(regex).not.toBeInTheDocument();
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();
  });
});

describe("text still being typed when saving", () => {
  it("Ctrl+S writes the text in the cell content bar and keeps the caret there", async () => {
    await openSheet();
    const bar = screen.getByRole("textbox", { name: "Cell content" });
    act(() => bar.focus());
    fireEvent.change(bar, { target: { value: "typed" } });
    await press(bar, "s", { ctrlKey: true });
    await waitFor(() => expect(written).toEqual(["typed,b\nc,d\n"]));
    expect(bar).toHaveFocus();
    expect(within(screen.getByRole("contentinfo")).getByText("Saved")).toBeInTheDocument();
  });

  it("Ctrl+S writes the text in the open cell editor", async () => {
    await openSheet();
    const editor = screen.getByRole("textbox", { name: "cell editor" });
    harness.editing = [1, 1];
    act(() => editor.focus());
    fireEvent.change(editor, { target: { value: "typed" } });
    await press(editor, "s", { ctrlKey: true });
    await waitFor(() => expect(written).toEqual(["a,b\nc,typed\n"]));
  });

  it("asks before the page closes over text that was not committed yet", async () => {
    await openSheet();
    const bar = screen.getByRole("textbox", { name: "Cell content" });
    act(() => bar.focus());
    fireEvent.change(bar, { target: { value: "typed" } });
    const event = new Event("beforeunload", { cancelable: true });
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("typing on in the cell content bar after another file was opened", () => {
  // B2 is selected in the first file; the second one opens with A1 selected.
  async function openSecondFromBar() {
    await openSheet();
    const box = screen.getByRole("textbox", { name: "Name box" });
    act(() => box.focus());
    fireEvent.change(box, { target: { value: "B2" } });
    await press(box, "Enter");
    const bar = screen.getByRole("textbox", { name: "Cell content" });
    act(() => bar.focus());
    showOpenFilePicker.mockResolvedValue([csvHandle("x,y\nz,w\n", "two.csv")]);
    await press(bar, "o", { ctrlKey: true });
    await waitFor(() => expect(readCell(0, 0)).toBe("x"));
    expect(box).toHaveValue("A1");
    expect(bar).toHaveValue("x");
    expect(bar).toHaveFocus();
    fireEvent.change(bar, { target: { value: "typed" } });
    return bar;
  }

  it("Ctrl+S writes the text", async () => {
    const bar = await openSecondFromBar();
    await press(bar, "s", { ctrlKey: true });
    await waitFor(() => expect(written).toEqual(["typed,y\nz,w\n"]));
  });

  it("closing the page asks first", async () => {
    await openSecondFromBar();
    const event = new Event("beforeunload", { cancelable: true });
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
  });

  it("Enter writes to the cell the bar shows", async () => {
    const bar = await openSecondFromBar();
    await press(bar, "Enter");
    expect([readCell(0, 0), readCell(1, 1)]).toEqual(["typed", "w"]);
  });
});

describe("filter list", () => {
  const openMenu = () =>
    act(async () => {
      harness.grid!.onHeaderContextMenu!(0, {
        preventDefault: vi.fn(),
        bounds: { x: 16, y: 16, width: 120, height: 28 },
      } as never);
    });

  it("keeps the filter when a filtered value is gone and as many values remain", async () => {
    showOpenFilePicker.mockResolvedValue([csvHandle("a,1\nb,2\nc,3\n")]);
    await openSheet();
    await openMenu();
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Filter by A/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "c" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    // The only "b" becomes "c": the column now holds a and c, the filter a and b.
    act(() =>
      harness.grid!.onCellEdited!([0, 1], {
        kind: GridCellKind.Text,
        data: "c",
        displayData: "c",
        allowOverlay: true,
      }),
    );
    expect(readCell(0, 1)).toBe("c");

    await openMenu();
    fireEvent.click(
      within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Edit the filter on A/ }),
    );
    expect(screen.getByRole("checkbox", { name: "c" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(readCell(0, 0)).toBe("a");
    expect(readCell(0, 1)).toBe("");
  });

  it("takes the focus when it opens and gives it back on Escape", async () => {
    await openSheet();
    act(() => screen.getByTestId("canvas-boundary").focus());
    await openMenu();
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^Filter by A/ }));
    const list = screen.getByRole("dialog", { name: "Filter" });
    const search = within(list).getByRole("searchbox");
    expect(search).toHaveFocus();
    await press(search, "Escape");
    expect(list).not.toBeInTheDocument();
    expect(screen.getByTestId("canvas-boundary")).toHaveFocus();
  });
});

describe("search box while an input method is composing", () => {
  it("does not take the Enter or Escape that ends the conversion", () => {
    const onNext = vi.fn();
    const onClose = vi.fn();
    render(
      <SearchPanel
        open
        query="a"
        replacement=""
        options={{ regex: false, caseSensitive: false }}
        current={0}
        total={2}
        onQueryChange={vi.fn()}
        onReplacementChange={vi.fn()}
        onOptionsChange={vi.fn()}
        onNext={onNext}
        onPrevious={vi.fn()}
        onReplace={vi.fn()}
        onReplaceAll={vi.fn()}
        onClose={onClose}
      />,
    );
    const find = screen.getByRole("textbox", { name: "Find" });
    fireEvent.keyDown(find, { key: "Enter", isComposing: true });
    fireEvent.keyDown(find, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(find, { key: "Escape", isComposing: true });
    expect(onNext).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(find, { key: "Enter" });
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});
