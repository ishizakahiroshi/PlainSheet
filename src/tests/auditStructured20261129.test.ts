// Regression tests for the 2026-11-29 audit findings on JSON / YAML round trips
// (U2-S2, U2-B3, U2-B5, U2-B4, U2-B2). All values are synthetic.
import { describe, expect, it } from "vitest";
import { parseTableDocument, serializeTableText } from "../lib/formats";
import { copyRow } from "../lib/rowIdentity";
import type { CellValue, FileFormat } from "../types/sheet";

// Reads a file the way the app does and writes rows back.
function roundTrip(text: string, format: FileFormat) {
  const parsed = parseTableDocument(text, format, ",");
  return {
    rows: parsed.rows,
    write: (rows: CellValue[][] = parsed.rows) =>
      serializeTableText(rows, format, ",", parsed.meta.newline ?? "LF", {
        structured: parsed.meta.structured,
      }),
  };
}

describe("JSON number text tied to its key (U2-S2, U2-B3)", () => {
  it("does not swap number text between an index-like key and another key", () => {
    const { rows, write } = roundTrip(
      '[{"b": 12345678901234567890, "1": 12345678901234567891}]',
      "json",
    );
    const b = rows[0]!.indexOf("b");
    const one = rows[0]!.indexOf("1");
    expect(rows[1]![b]).toBe("12345678901234567890");
    expect(rows[1]![one]).toBe("12345678901234567891");
    const out = write();
    expect(out).toContain('"b": 12345678901234567890');
    expect(out).toContain('"1": 12345678901234567891');
  });

  it("keeps number text across the file when one record has a digit-only key", () => {
    const { write } = roundTrip(
      '[{"id": 9007199254740993, "2024": 5}, {"id": 1.50, "2024": 6}]',
      "json",
    );
    const out = write();
    expect(out).toContain('"id": 9007199254740993');
    expect(out).toContain('"id": 1.50');
    expect(out).toContain('"2024": 5');
  });

  it("uses the text of the last duplicate key, as JSON.parse does", () => {
    const { rows, write } = roundTrip('[{"a": 1.50, "a": 2.50, "z": 1.0}]', "json");
    expect(rows[1]).toEqual(["2.50", "1.0"]);
    expect(write()).toContain('"a": 2.50');
  });
});

describe("moved rows keep their own record (U2-B4)", () => {
  const json =
    '[{"name":"b","age":30,"code":"42","note":null},{"name":"a","code":7,"note":"x"}]';

  it("writes JSON rows that were sorted with their own types and keys", () => {
    const { rows, write } = roundTrip(json, "json");
    const sorted = [rows[0]!, rows[2]!, rows[1]!];
    expect(JSON.parse(write(sorted))).toEqual([
      { name: "a", code: 7, note: "x" },
      { name: "b", age: 30, code: "42", note: null },
    ]);
  });

  it("writes JSON rows around an inserted and a deleted row with their own records", () => {
    const { rows, write } = roundTrip(json, "json");
    const inserted = [rows[0]!, ["c", "", "", ""], rows[1]!, rows[2]!];
    const out = JSON.parse(write(inserted));
    expect(out[1]).toEqual({ name: "b", age: 30, code: "42", note: null });
    expect(out[2]).toEqual({ name: "a", code: 7, note: "x" });
    expect(JSON.parse(write([rows[0]!, rows[2]!]))).toEqual([{ name: "a", code: 7, note: "x" }]);
  });

  it("keeps an edited row on its own record while an identical row stays put", () => {
    // Both records show as ["x", ""]; the second one is the one that has "n".
    const { rows, write } = roundTrip('[{"v":"x"},{"v":"x","n":null}]', "json");
    // An edit keeps the row's identity (the sheet copies rows with copyRow); a
    // fresh array would be a new row.
    const first = copyRow(rows[1]!);
    first[0] = "z";
    const edited = [rows[0]!, first, rows[2]!];
    expect(JSON.parse(write(edited))).toEqual([{ v: "z" }, { v: "x", n: null }]);
  });

  it("moves YAML comments and quoting with their row", () => {
    const yaml = '- name: b # second\n  code: "42"\n- name: a\n  code: 7\n';
    const { rows, write } = roundTrip(yaml, "yaml");
    const out = write([rows[0]!, rows[2]!, rows[1]!]);
    expect(out).toBe('- name: a\n  code: 7\n- name: b # second\n  code: "42"\n');
  });
});

describe("keys with spaces or no name (U2-B2)", () => {
  it("writes JSON keys exactly as the file had them", () => {
    const json = '[{"name":"a"," price":10,"ok ":true,"":1}]';
    const { write } = roundTrip(json, "json");
    expect(JSON.parse(write())).toEqual(JSON.parse(json));
  });

  it("writes YAML keys exactly as the file had them", () => {
    const yaml = '- name: a\n  " price": 10\n  "ok ": true\n';
    expect(roundTrip(yaml, "yaml").write()).toBe(yaml);
  });

  it("still trims a header the user typed for a new column", () => {
    const { rows, write } = roundTrip('[{"a":1}]', "json");
    const widened = [[...rows[0]!, " b "], [...rows[1]!, "x"]];
    expect(JSON.parse(write(widened))).toEqual([{ a: 1, b: "x" }]);
  });
});

describe("JSON nested values keep their text (U2-B5)", () => {
  it("writes a large integer inside a nested object back unchanged", () => {
    const { rows, write } = roundTrip(
      '[{"id": 1, "meta": {"oid": 9007199254740993, "rate": 1.50}}]',
      "json",
    );
    expect(rows[1]![1]).toBe('{"oid":9007199254740993,"rate":1.50}');
    const out = write();
    expect(out).toContain("9007199254740993");
    expect(out).toContain("1.50");
    expect(JSON.parse(out)[0].id).toBe(1);
  });

  it("shows nested strings decoded while writing them as they were", () => {
    const { rows, write } = roundTrip('[{"o": {"s": "\\u0041b", "n": [1, 2.0]}}]', "json");
    expect(rows[1]![0]).toBe('{"s":"Ab","n":[1,2.0]}');
    expect(write()).toContain('"o": {"s":"\\u0041b","n":[1,2.0]}');
  });
});
