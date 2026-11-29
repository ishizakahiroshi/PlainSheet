// Regression tests for the 2026-11-29 audit findings on JSON / YAML round trips
// (U2-S2, U2-B3, U2-B5, U2-B4, U2-B2). All values are synthetic.
import { describe, expect, it } from "vitest";
import { parseTableDocument, serializeTableText } from "../lib/formats";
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
