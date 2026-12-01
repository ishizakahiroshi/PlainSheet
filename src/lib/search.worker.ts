// Runs a regular-expression search or replace off the main thread. A pattern
// such as (a+)+$ can take seconds per cell; here the app can stop it instead
// of the window freezing.
import type { SearchOptions } from "../components/SearchPanel";
import type { CellValue } from "../types/sheet";
import { findSearchHits, replaceInRows } from "./search";

export type SearchRequest = {
  id: number;
  rows: CellValue[][];
  query: string;
  options: SearchOptions;
  allowedRows: number[] | null;
};

export type ReplaceRequest = {
  type: "replace";
  rows: CellValue[][];
  query: string;
  options: SearchOptions;
  replacement: string;
  hiddenRows: number[];
  hiddenColumns: number[];
};

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<SearchRequest | ReplaceRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (event) => {
  const request = event.data;
  if ("type" in request && request.type === "replace") {
    const { rows, query, options, replacement, hiddenRows, hiddenColumns } = request;
    scope.postMessage({
      result: replaceInRows(rows, query, options, replacement, hiddenRows, hiddenColumns),
    });
    return;
  }
  const { id, rows, query, options, allowedRows } = request as SearchRequest;
  const hits = findSearchHits(rows, query, options, allowedRows ? new Set(allowedRows) : null);
  scope.postMessage({ id, hits });
};
