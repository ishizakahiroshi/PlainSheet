import { describe, expect, it } from "vitest";
import {
  allowedValues,
  blankFilter,
  columnValueCounts,
  matchFilterValues,
  shortText,
} from "../lib/filterChoice";

describe("filterChoice helpers", () => {
  const rows = [["分類"], ["文具"], ["紙"], ["文具"], [""]];

  it("counts values in first-seen order without the header", () => {
    expect(columnValueCounts(rows, 0, { headerRow: true })).toEqual([
      { value: "文具", count: 2 },
      { value: "紙", count: 1 },
      { value: "", count: 1 },
    ]);
  });

  it("finds blanks by their label", () => {
    const values = columnValueCounts(rows, 0, { headerRow: true });
    expect(matchFilterValues(values, "空白", "(空白)")).toEqual([{ value: "", count: 1 }]);
  });

  it("typing keeps only the shown values", () => {
    const values = columnValueCounts(rows, 0, { headerRow: true });
    const matching = matchFilterValues(values, "文具", "(空白)");
    const result = allowedValues(
      values,
      matching,
      {
        checked: new Set(values.map((v) => v.value)),
        term: "文具",
        excluded: new Set(),
        addToCurrent: false,
      },
      null,
    );
    expect(result).toEqual(new Set(["文具"]));
  });

  it("a value unticked while typing is left out", () => {
    const values = [
      { value: "文具", count: 2 },
      { value: "画具", count: 1 },
      { value: "紙", count: 1 },
    ];
    const matching = matchFilterValues(values, "具", "(空白)");
    const result = allowedValues(
      values,
      matching,
      {
        checked: new Set(values.map((v) => v.value)),
        term: "具",
        excluded: new Set(["画具"]),
        addToCurrent: false,
      },
      null,
    );
    expect(result).toEqual(new Set(["文具"]));
  });

  it("adds to the current filter", () => {
    const values = columnValueCounts(rows, 0, { headerRow: true });
    const matching = matchFilterValues(values, "紙", "(空白)");
    const result = allowedValues(
      values,
      matching,
      {
        checked: new Set(["文具"]),
        term: "紙",
        excluded: new Set(),
        addToCurrent: true,
      },
      new Set(["文具"]),
    );
    expect(result).toEqual(new Set(["文具", "紙"]));
  });

  it("every value means no filter", () => {
    const values = [
      { value: "文具", count: 2 },
      { value: "画具", count: 1 },
    ];
    const matching = matchFilterValues(values, "具", "(空白)");
    const result = allowedValues(
      values,
      matching,
      {
        checked: new Set(values.map((v) => v.value)),
        term: "具",
        excluded: new Set(),
        addToCurrent: false,
      },
      null,
    );
    expect(result).toBeNull();
  });

  it("splits blanks", () => {
    const values = columnValueCounts(rows, 0, { headerRow: true });
    expect(blankFilter(values, "only")).toEqual(new Set([""]));
    expect(blankFilter(values, "without")).toEqual(new Set(["文具", "紙"]));
  });

  it("shortens long text", () => {
    expect(shortText("あいうえおかきくけこさしす")).toBe("あいうえおかきくけこさし…");
    expect(shortText("a\nb")).toBe("a b");
  });
});
