import { describe, expect, it } from "vitest";
import { isNumberText, NUMERIC_SCAN_ROWS, numericColumns } from "../lib/numericColumns";

describe("numericColumns", () => {
  it("number texts", () => {
    const samples = [
      "260",
      "-3",
      "+5",
      "0",
      "0.5",
      ".5",
      "12.50",
      "35%",
      "1,980",
      "1,050,000",
      "-1,200.5",
    ];
    for (const value of samples) {
      expect(isNumberText(value), value).toBe(true);
    }
  });

  it("codes and dates are not numbers", () => {
    const samples = [
      "00152",
      "007",
      "-01",
      "4901234567894",
      "2026-12-25",
      "2026/12/25",
      "12:30",
      "1,2",
      "1e3",
      "0x10",
      "¥120",
      "5.",
      "-",
      "%",
      "1 000",
      "(500)",
      "１２３",
      "",
    ];
    for (const value of samples) {
      expect(isNumberText(value), value).toBe(false);
    }
  });

  it("skips the header and blanks", () => {
    const cols = numericColumns([["数量"], ["4"], [""], ["1,980"]], 1, true);
    expect([...cols]).toEqual([0]);
  });

  it("a header word keeps the column left without a header row", () => {
    const cols = numericColumns([["数量"], ["4"], [""], ["1,980"]], 1, false);
    expect([...cols]).toEqual([]);
  });

  it("one code keeps the whole column left", () => {
    const cols = numericColumns([["番号"], ["152"], ["00153"]], 1, true);
    expect([...cols]).toEqual([]);
  });

  it("looks at the first 1000 rows only", () => {
    const rows = [
      ["数量"],
      ...Array.from({ length: NUMERIC_SCAN_ROWS }, (_, i) => [String(i + 1)]),
      ["未定"],
    ];
    const cols = numericColumns(rows, 1, true);
    expect([...cols]).toEqual([0]);
  });
});
