// A row that is cut and pasted takes its file record (comments, quoting, value
// types) with it, and the line it was cut from becomes a new row (audit
// 2026-11-29, U2-B4). All values are synthetic.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { cloneRows, useSheet } from "../hooks/useSheet";
import { cloneHistoryEntry } from "../hooks/useHistory";
import { parseTableDocument, serializeTableText } from "../lib/formats";
import type { CellValue, FileFormat, StructuredSource } from "../types/sheet";

function open(text: string, format: FileFormat) {
  const parsed = parseTableDocument(text, format, ",");
  const hook = renderHook(useSheet);
  act(() => hook.result.current.loadData(parsed.rows, parsed.meta));
  return { sheet: hook.result, structured: parsed.meta.structured };
}

function write(rows: CellValue[][], structured: StructuredSource | undefined, format: FileFormat) {
  return serializeTableText(rows, format, ",", "LF", { structured });
}

const yaml = "- name: b # keep-b\n  code: '42'\n- name: a\n  code: 7\n";

describe("a cut and pasted row takes its record with it (U2-B4)", () => {
  it("writes the pasted YAML row with its comment and quoting, and the typed emptied row as new", () => {
    const { sheet, structured } = open(yaml, "yaml");
    act(() => sheet.current.cutTargets([1], [0, 1]));
    act(() => sheet.current.insertRows(3));
    act(() => sheet.current.pasteGrid(3, 0, [["b", "42"]]));
    act(() => sheet.current.updateCell(1, 0, "q"));
    expect(write(sheet.current.rows, structured, "yaml")).toBe(
      "- name: q\n- name: a\n  code: 7\n- name: b # keep-b\n  code: '42'\n",
    );
  });

  it("moves the record when the emptied row is typed into before the paste", () => {
    const { sheet, structured } = open(yaml, "yaml");
    act(() => sheet.current.cutTargets([1], [0, 1]));
    act(() => sheet.current.updateCell(1, 0, "q"));
    act(() => sheet.current.insertRows(3));
    act(() => sheet.current.pasteGrid(3, 0, [["b", "42"]]));
    expect(write(sheet.current.rows, structured, "yaml")).toBe(
      "- name: q\n- name: a\n  code: 7\n- name: b # keep-b\n  code: '42'\n",
    );
  });

  it("moves JSON records of several cut rows, keeping their types", () => {
    const { sheet, structured } = open(
      '[{"name":"b","code":"42","note":null},{"name":"a","code":7,"note":"x"},{"name":"c","code":3}]',
      "json",
    );
    act(() => sheet.current.cutTargets([1, 2], [0, 1, 2]));
    act(() => sheet.current.insertRows(4, 2));
    act(() =>
      sheet.current.pasteGrid(4, 0, [
        ["b", "42", ""],
        ["a", "7", "x"],
      ]),
    );
    act(() => sheet.current.updateCell(1, 0, "q"));
    act(() => sheet.current.updateCell(2, 1, "8"));
    expect(JSON.parse(write(sheet.current.rows, structured, "json"))).toEqual([
      { name: "q", code: "", note: "" },
      { name: "", code: 8, note: "" },
      { name: "c", code: 3 },
      { name: "b", code: "42", note: null },
      { name: "a", code: 7, note: "x" },
    ]);
  });

  it("moves records when the pasted rows overlap the rows they were cut from", () => {
    const { sheet, structured } = open(
      "- name: b # keep-b\n  code: '42'\n- name: a # keep-a\n  code: 7\n",
      "yaml",
    );
    act(() => sheet.current.cutTargets([1, 2], [0, 1]));
    act(() =>
      sheet.current.pasteGrid(2, 0, [
        ["b", "42"],
        ["a", "7"],
      ]),
    );
    expect(write(sheet.current.rows, structured, "yaml")).toBe(
      "- {}\n- name: b # keep-b\n  code: '42'\n- name: a # keep-a\n  code: 7\n",
    );
  });

  it("does not move the record when the pasted cells differ from the cut cells", () => {
    const { sheet, structured } = open(yaml, "yaml");
    act(() => sheet.current.cutTargets([1], [0, 1]));
    act(() => sheet.current.insertRows(3));
    act(() => sheet.current.pasteGrid(3, 0, [["b", "43"]]));
    const out = write(sheet.current.rows, structured, "yaml");
    expect(out.endsWith("- name: b\n  code: 43\n")).toBe(true);
  });

  it("does not move the record of a row that was cut only in part", () => {
    const { sheet, structured } = open(yaml, "yaml");
    act(() => sheet.current.cutTargets([1], [0]));
    act(() => sheet.current.insertRows(3));
    act(() => sheet.current.pasteGrid(3, 0, [["b"]]));
    const out = write(sheet.current.rows, structured, "yaml");
    expect(out).toBe('- name: "" # keep-b\n  code: \'42\'\n- name: a\n  code: 7\n- name: b\n');
    expect(out.match(/keep-b/g)).toHaveLength(1);
  });

  it("treats a paste after the cut was undone as a copy", () => {
    const { sheet, structured } = open(yaml, "yaml");
    const before = cloneHistoryEntry({ rows: sheet.current.rows, selection: { row: 0, col: 0 } });
    act(() => sheet.current.cutTargets([1], [0, 1]));
    act(() => sheet.current.restoreState(before.rows, sheet.current.meta, {}));
    act(() => sheet.current.insertRows(3));
    act(() => sheet.current.pasteGrid(3, 0, [["b", "42"]]));
    const out = write(sheet.current.rows, structured, "yaml");
    expect(out.startsWith("- name: b # keep-b\n  code: '42'\n- name: a\n  code: 7\n")).toBe(true);
    expect(out.match(/keep-b/g)).toHaveLength(1);
  });

  it("keeps the record with a row cut in part and pasted into a row holding the rest", () => {
    const { sheet, structured } = open(yaml, "yaml");
    act(() => sheet.current.cutTargets([1], [0]));
    act(() => sheet.current.insertRows(3));
    act(() => sheet.current.updateCell(3, 1, "42"));
    act(() => sheet.current.pasteGrid(3, 0, [["b"]]));
    const out = write(sheet.current.rows, structured, "yaml");
    expect(out.startsWith("- name: \"\" # keep-b\n  code: '42'\n")).toBe(true);
    expect(out.match(/keep-b/g)).toHaveLength(1);
  });

  it("treats a paste as a copy after the cut was undone and the row edited", () => {
    const { sheet, structured } = open(yaml, "yaml");
    const before = { rows: cloneRows(sheet.current.rows), cut: sheet.current.cutMemo() };
    act(() => sheet.current.cutTargets([1], [0, 1]));
    // Undo, as the app does it: the rows and the cut memo recorded before the cut.
    act(() => sheet.current.restoreState(before.rows, sheet.current.meta, {}, before.cut));
    act(() => sheet.current.updateCell(1, 0, "bb"));
    act(() => sheet.current.insertRows(3));
    act(() => sheet.current.pasteGrid(3, 0, [["b", "42"]]));
    const out = write(sheet.current.rows, structured, "yaml");
    expect(out.startsWith("- name: bb # keep-b\n  code: '42'\n")).toBe(true);
    expect(out.match(/keep-b/g)).toHaveLength(1);
  });

  it("moves the record again when the paste is undone and pasted again", () => {
    const { sheet, structured } = open(yaml, "yaml");
    act(() => sheet.current.cutTargets([1], [0, 1]));
    act(() => sheet.current.insertRows(3));
    const beforePaste = { rows: cloneRows(sheet.current.rows), cut: sheet.current.cutMemo() };
    act(() => sheet.current.pasteGrid(3, 0, [["b", "42"]]));
    // Undo the paste, as the app does it, then paste again.
    act(() =>
      sheet.current.restoreState(beforePaste.rows, sheet.current.meta, {}, beforePaste.cut),
    );
    act(() => sheet.current.pasteGrid(3, 0, [["b", "42"]]));
    act(() => sheet.current.updateCell(1, 0, "q"));
    expect(write(sheet.current.rows, structured, "yaml")).toBe(
      "- name: q\n- name: a\n  code: 7\n- name: b # keep-b\n  code: '42'\n",
    );
  });

  it("forgets the cut when another state is restored without one (a tab switch)", () => {
    const { sheet } = open(yaml, "yaml");
    act(() => sheet.current.cutTargets([1], [0, 1]));
    expect(sheet.current.cutMemo()).not.toBeNull();
    act(() => sheet.current.restoreState(sheet.current.rows, sheet.current.meta, {}));
    expect(sheet.current.cutMemo()).toBeNull();
  });

  it("moves the record only once", () => {
    const { sheet, structured } = open(yaml, "yaml");
    act(() => sheet.current.cutTargets([1], [0, 1]));
    act(() => sheet.current.insertRows(3));
    act(() => sheet.current.pasteGrid(3, 0, [["b", "42"]]));
    act(() => sheet.current.updateCell(3, 0, "bb"));
    act(() => sheet.current.insertRows(4));
    act(() => sheet.current.pasteGrid(4, 0, [["b", "42"]]));
    const out = write(sheet.current.rows, structured, "yaml");
    expect(out).toContain("- name: bb # keep-b\n  code: '42'\n");
    expect(out.match(/keep-b/g)).toHaveLength(1);
  });
});
