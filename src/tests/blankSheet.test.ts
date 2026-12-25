import { describe, expect, it } from "vitest";
import { isBlankRows } from "../lib/blankSheet";
import { serializeTableText } from "../lib/formats";
import type { FileFormat } from "../types/sheet";

describe("blank sheet helpers", () => {
  it("isBlankRows is true only for a sheet with at most one empty cell", () => {
    expect(isBlankRows([])).toBe(true);
    expect(isBlankRows([[]])).toBe(true);
    expect(isBlankRows([[""]])).toBe(true);
    expect(isBlankRows([["", ""]])).toBe(false);
    expect(isBlankRows([[""], [""]])).toBe(false);
    expect(isBlankRows([["品名"]])).toBe(false);
  });

  it.each<[FileFormat, string]>([
    ["csv", ""],
    ["json", "[]\r\n"],
    ["yaml", "# 在庫\n"],
    ["markdown", "# ノート\n"],
  ])("writes the original text back while the sheet is blank (%s)", (format, blankText) => {
    expect(serializeTableText([[""]], format, ",", "LF", { blankText })).toBe(blankText);
  });

  it("writes the cells once something is typed", () => {
    expect(serializeTableText([["品名"]], "csv", ",", "LF", { blankText: "" })).toBe("品名");
  });

  it("keeps writing a blank record for a sheet that was not blank in the file", () => {
    expect(serializeTableText([[""]], "csv", ",", "LF")).toBe('""');
  });
});
