// Rows keep the file record they came from through edits, sorting, row and
// column changes and undo (audit 2026-11-29, U2-B4). All values are synthetic.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSheet } from "../hooks/useSheet";
import { cloneHistoryEntry } from "../hooks/useHistory";
import { parseTableDocument, serializeTableText } from "../lib/formats";
import { sortRows } from "../lib/sort";
import { withWrittenRows } from "../lib/structured";
import type { CellValue, FileFormat, StructuredSource } from "../types/sheet";

const people = '[{"name":"b","age":30,"code":"42","note":null},{"name":"a","code":7,"note":"x"}]';

// Opens a file in a sheet the way the app does.
function open(text: string, format: FileFormat = "json") {
  const parsed = parseTableDocument(text, format, ",");
  const hook = renderHook(useSheet);
  act(() => hook.result.current.loadData(parsed.rows, parsed.meta));
  return { sheet: hook.result, structured: parsed.meta.structured };
}

function write(
  rows: CellValue[][],
  structured: StructuredSource | undefined,
  format: FileFormat = "json",
) {
  return serializeTableText(rows, format, ",", "LF", { structured });
}

describe("rows keep their own record (U2-B4)", () => {
  it("writes a row that was edited and then sorted with its own types", () => {
    const { sheet, structured } = open(people);
    act(() => sheet.current.updateCell(1, 0, "c"));
    act(() =>
      sheet.current.replaceRows(sortRows(sheet.current.rows, 0, "asc", { headerRow: true })),
    );
    expect(JSON.parse(write(sheet.current.rows, structured))).toEqual([
      { name: "a", code: 7, note: "x" },
      { name: "c", age: 30, code: "42", note: null },
    ]);
  });

  it("writes the remaining record when another record shows the same cells", () => {
    const { sheet, structured } = open('[{"id":"1"},{"id":1}]');
    act(() => sheet.current.deleteRows([1]));
    expect(JSON.parse(write(sheet.current.rows, structured))).toEqual([{ id: 1 }]);
  });

  it("keeps records through a moved row and a deleted column", () => {
    const { sheet, structured } = open(people);
    act(() => sheet.current.updateCell(1, 0, "c"));
    act(() => sheet.current.moveTargets("row", [1], 1));
    act(() => sheet.current.deleteColumns([1]));
    expect(JSON.parse(write(sheet.current.rows, structured))).toEqual([
      { name: "a", code: 7, note: "x" },
      { name: "c", code: "42", note: null },
    ]);
  });

  it("keeps records through an inserted column and inserted rows", () => {
    const { sheet, structured } = open(people);
    act(() => sheet.current.insertColumns(0));
    act(() => sheet.current.updateCell(0, 0, "tag"));
    act(() => sheet.current.insertRows(1));
    act(() => sheet.current.updateCell(2, 1, "c"));
    act(() =>
      sheet.current.replaceRows(sortRows(sheet.current.rows, 1, "asc", { headerRow: true })),
    );
    const out = JSON.parse(write(sheet.current.rows, structured));
    expect(out[0]).toEqual({ tag: "", name: "a", code: 7, note: "x" });
    expect(out[1]).toEqual({ tag: "", name: "c", age: 30, code: "42", note: null });
  });

  it("keeps records in rows restored by undo", () => {
    const { sheet, structured } = open(people);
    act(() => sheet.current.updateCell(1, 0, "c"));
    act(() =>
      sheet.current.replaceRows(sortRows(sheet.current.rows, 0, "asc", { headerRow: true })),
    );
    const entry = cloneHistoryEntry({ rows: sheet.current.rows, selection: { row: 0, col: 0 } });
    act(() => sheet.current.updateCell(1, 0, "z"));
    act(() => sheet.current.restoreState(entry.rows, sheet.current.meta, {}));
    expect(JSON.parse(write(sheet.current.rows, structured))).toEqual([
      { name: "a", code: 7, note: "x" },
      { name: "c", age: 30, code: "42", note: null },
    ]);
  });

  it("ties the records of a saved file to the rows they were written from", () => {
    const { sheet, structured } = open(people);
    // Saved once: the next save compares against the file as written.
    const rows = sheet.current.rows;
    const written = parseTableDocument(write(rows, structured), "json", ",").meta.structured!;
    const saved = withWrittenRows(written, rows);
    act(() => sheet.current.updateCell(1, 0, "c"));
    act(() =>
      sheet.current.replaceRows(sortRows(sheet.current.rows, 0, "asc", { headerRow: true })),
    );
    expect(JSON.parse(write(sheet.current.rows, saved))).toEqual([
      { name: "a", code: 7, note: "x" },
      { name: "c", age: 30, code: "42", note: null },
    ]);
  });

  it("moves a YAML row's comment and quoting with the edited row", () => {
    const yaml = '- name: b # second\n  code: "42"\n- name: a\n  code: 7\n';
    const { sheet, structured } = open(yaml, "yaml");
    act(() => sheet.current.updateCell(1, 0, "c"));
    act(() =>
      sheet.current.replaceRows(sortRows(sheet.current.rows, 0, "asc", { headerRow: true })),
    );
    expect(write(sheet.current.rows, structured, "yaml")).toBe(
      '- name: a\n  code: 7\n- name: c # second\n  code: "42"\n',
    );
  });
});
