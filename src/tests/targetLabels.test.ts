import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../lib/i18n";
import { insertLabel, targetName } from "../lib/targetLabels";

afterEach(() => {
  setLocale("ja");
});

describe("targetLabels", () => {
  it("names one row and one column", () => {
    setLocale("ja");
    expect(targetName("row", [4])).toBe("5 行目");
    expect(targetName("column", [2])).toBe("C 列");
    setLocale("en");
    expect(targetName("row", [4])).toBe("row 5");
    expect(targetName("column", [2])).toBe("column C");
  });

  it("names a block", () => {
    setLocale("ja");
    expect(targetName("row", [4, 5, 6, 7, 8])).toBe("5〜9 行目");
    expect(targetName("column", [1, 2, 3])).toBe("B〜D 列");
    setLocale("en");
    expect(targetName("row", [4, 5, 6, 7, 8])).toBe("rows 5–9");
    expect(targetName("column", [1, 2, 3])).toBe("columns B–D");
  });

  it("lists up to three blocks", () => {
    setLocale("ja");
    expect(targetName("row", [1, 3, 4])).toBe("2、4〜5 行目");
    expect(targetName("row", [1, 3, 5])).toBe("2、4、6 行目");
    setLocale("en");
    expect(targetName("row", [1, 3, 4])).toBe("rows 2, 4–5");
    expect(targetName("row", [1, 3, 5])).toBe("rows 2, 4, 6");
  });

  it("counts more than three blocks", () => {
    setLocale("ja");
    expect(targetName("row", [0, 2, 4, 6])).toBe("選んだ 4 行");
    setLocale("en");
    expect(targetName("row", [0, 2, 4, 6])).toBe("4 selected rows");
  });

  it("returns nothing for no target", () => {
    expect(targetName("row", [])).toBe("");
  });

  it("words an insert for one and many", () => {
    setLocale("en");
    expect(insertLabel("row", "before", 1)).toBe("Insert 1 row above");
    expect(insertLabel("row", "after", 5)).toBe("Insert 5 rows below");
    expect(insertLabel("column", "after", 1)).toBe("Insert 1 column to the right");
  });
});
