// Regression tests for the 2026-11-29 audit findings on regular-expression
// search and replace (U3-S1, U3-B5, U3-B6). All values are synthetic.
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SEARCH_TIMEOUT_MS, useSearchHits } from "../hooks/useSearchHits";
import { replaceOffThread } from "../lib/replaceOffThread";
import { findSearchHits, replaceInRows } from "../lib/search";
import type { SearchRequest } from "../lib/search.worker";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Message = SearchRequest | { type: "replace" };

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  messages: Message[] = [];
  terminated = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: Message) {
    this.messages.push(message);
  }
  terminate() {
    this.terminated = true;
  }
}

const options = { caseSensitive: false, regex: true };

describe("replace all off the main thread (U3-S1, U3-B5)", () => {
  it("replaces every visible match and counts them", () => {
    const rows = [
      ["a ", "b"],
      ["c  ", "d "],
    ];
    expect(replaceInRows(rows, "\\s+$", options, "", [], [1])).toEqual({
      changes: [
        [0, 0, "a"],
        [1, 0, "c"],
      ],
      count: 2,
    });
    expect(replaceInRows(rows, "(", options, "", [], [])).toBeNull();
  });

  it("stops a replace that takes too long and ends the worker", async () => {
    vi.useFakeTimers();
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    const outcome = replaceOffThread(
      {
        rows: [["aaaa"]],
        query: "(a+)+$",
        options,
        replacement: "",
        hiddenRows: [],
        hiddenColumns: [],
      },
      SEARCH_TIMEOUT_MS,
    );
    expect(FakeWorker.all).toHaveLength(1);
    expect(FakeWorker.all[0]!.messages[0]).toMatchObject({ type: "replace", query: "(a+)+$" });
    vi.advanceTimersByTime(SEARCH_TIMEOUT_MS);
    await expect(outcome).resolves.toEqual({ kind: "timeout" });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });

  it("returns the worker's result", async () => {
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    const outcome = replaceOffThread(
      { rows: [["x1"]], query: "x", options, replacement: "y", hiddenRows: [], hiddenColumns: [] },
      SEARCH_TIMEOUT_MS,
    );
    const result = { changes: [[0, 0, "y1"]], count: 1 };
    FakeWorker.all[0]!.onmessage?.({ data: { result } } as MessageEvent);
    await expect(outcome).resolves.toEqual({ kind: "done", result });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });
});

describe("a new search while a slow one runs (U3-B6)", () => {
  it("ends the busy worker and runs the new search on a fresh one", async () => {
    vi.useFakeTimers();
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    const rows = [["aaaa!"], ["aa"]];
    const { result, rerender } = renderHook(
      ({ query }: { query: string }) => useSearchHits(rows, query, options, null),
      { initialProps: { query: "(a+)+$" } },
    );
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(FakeWorker.all).toHaveLength(1);
    const slow = FakeWorker.all[0]!;
    rerender({ query: "(a+)$" });
    expect(slow.terminated).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(FakeWorker.all).toHaveLength(2);
    const fresh = FakeWorker.all[1]!;
    const request = fresh.messages[0] as SearchRequest;
    expect(request.query).toBe("(a+)$");
    const hits = findSearchHits(request.rows, request.query, request.options, null);
    await act(async () => {
      fresh.onmessage?.({ data: { id: request.id, hits } } as MessageEvent);
    });
    await act(async () => {
      vi.advanceTimersByTime(SEARCH_TIMEOUT_MS + 500);
    });
    expect(result.current.timedOut).toBe(false);
    expect(result.current.hits).toEqual([{ row: 1, col: 0 }]);
  });

  it("keeps an idle worker for the next search", async () => {
    vi.useFakeTimers();
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    const rows = [["ab"]];
    const { rerender } = renderHook(
      ({ query }: { query: string }) => useSearchHits(rows, query, options, null),
      { initialProps: { query: "a" } },
    );
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    const worker = FakeWorker.all[0]!;
    const request = worker.messages[0] as SearchRequest;
    await act(async () => {
      worker.onmessage?.({ data: { id: request.id, hits: [] } } as MessageEvent);
    });
    rerender({ query: "b" });
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(worker.terminated).toBe(false);
    expect(FakeWorker.all).toHaveLength(1);
    expect(worker.messages).toHaveLength(2);
  });
});
