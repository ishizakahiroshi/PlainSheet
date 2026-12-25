import { describe, expect, it } from "vitest";
import { columnTitle, headerNames } from "../lib/headerNames";

describe("headerNames and columnTitle", () => {
  it("names come from the first row", () => {
    expect(
      headerNames(
        [
          ["品名", " 数量 ", "単\n価"],
          ["ノート", "3", "120"],
        ],
        true,
      ),
    ).toEqual(["品名", "数量", "単 価"]);
  });

  it("no names without a header row", () => {
    expect(
      headerNames(
        [
          ["品名", " 数量 ", "単\n価"],
          ["ノート", "3", "120"],
        ],
        false,
      ),
    ).toEqual([]);
    expect(headerNames([], true)).toEqual([]);
  });

  it("columnTitle joins letter and name", () => {
    expect(columnTitle(2, ["品名", "分類", "数量"])).toBe("C 数量");
    expect(columnTitle(2, [])).toBe("C");
    expect(columnTitle(1, ["品名", ""])).toBe("B");
  });
});
