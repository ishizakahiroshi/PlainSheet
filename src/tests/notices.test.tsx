import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoticeBar } from "../components/NoticeBar";
import { setLocale, t } from "../lib/i18n";
import {
  dropDocumentNotices,
  putNotice,
  removeNotice,
  visibleNotices,
  type Notice,
} from "../lib/notices";

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  cleanup();
  setLocale("ja");
});

describe("notices helpers and NoticeBar", () => {
  it("putNotice replaces the notice with the same id in place", () => {
    const list: Notice[] = [
      { id: "a", tone: "info", message: "first" },
      { id: "b", tone: "warning", message: "second" },
    ];
    const next = putNotice(list, { id: "a", tone: "error", message: "updated" });
    expect(next).toHaveLength(2);
    expect(next[0]).toEqual({ id: "a", tone: "error", message: "updated" });
    expect(next[1]).toEqual(list[1]);
  });

  it("visibleNotices keeps other tabs out and puts errors first", () => {
    let list: Notice[] = [];
    list = putNotice(list, { id: "info-global", tone: "info", message: "info" });
    list = putNotice(list, {
      id: "warn-1",
      tone: "warning",
      documentId: "doc-1",
      message: "warn",
    });
    list = putNotice(list, {
      id: "err-2",
      tone: "error",
      documentId: "doc-2",
      message: "other",
    });
    list = putNotice(list, {
      id: "err-1",
      tone: "error",
      documentId: "doc-1",
      message: "err",
    });
    expect(visibleNotices(list, "doc-1").map((item) => item.id)).toEqual([
      "err-1",
      "warn-1",
      "info-global",
    ]);
  });

  it("removeNotice and dropDocumentNotices return the same list when nothing matches", () => {
    const list: Notice[] = [{ id: "a", tone: "info", documentId: "doc-1", message: "one" }];
    expect(removeNotice(list, "missing")).toBe(list);
    expect(dropDocumentNotices(list, "doc-2")).toBe(list);
  });

  it("NoticeBar shows one notice and opens the rest", () => {
    const notices: Notice[] = [
      { id: "1", tone: "error", message: "first error" },
      { id: "2", tone: "warning", message: "second warning" },
      { id: "3", tone: "info", message: "third info" },
    ];
    render(<NoticeBar notices={notices} onDismiss={vi.fn()} />);
    expect(screen.getAllByRole("alert").length + screen.queryAllByRole("status").length).toBe(1);
    const more = screen.getByRole("button", { name: "Show 2 more" });
    fireEvent.click(more);
    expect(screen.getAllByRole("alert").length + screen.getAllByRole("status").length).toBe(3);
    expect(screen.getByRole("button", { name: "Show one" })).toBeInTheDocument();
  });

  it("NoticeBar runs an action without dismissing", () => {
    const run = vi.fn();
    const onDismiss = vi.fn();
    const notices: Notice[] = [
      {
        id: "retry-1",
        tone: "warning",
        message: "check this",
        actions: [{ label: "もう一度", run }],
      },
    ];
    render(<NoticeBar notices={notices} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss this notice" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith("retry-1");
  });

  it("NoticeBar collapses again after dropping to one or zero notices", () => {
    const first: Notice = { id: "1", tone: "error", message: "first error" };
    const second: Notice = { id: "2", tone: "warning", message: "second warning" };
    const { rerender } = render(<NoticeBar notices={[first, second]} onDismiss={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
    expect(screen.getByRole("button", { name: "Show one" })).toBeInTheDocument();

    rerender(<NoticeBar notices={[first]} onDismiss={vi.fn()} />);
    rerender(<NoticeBar notices={[first, second]} onDismiss={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Show 1 more" })).toBeInTheDocument();
    expect(screen.getAllByRole("alert").length + screen.queryAllByRole("status").length).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
    rerender(<NoticeBar notices={[]} onDismiss={vi.fn()} />);
    rerender(<NoticeBar notices={[first, second]} onDismiss={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Show 1 more" })).toBeInTheDocument();
    expect(screen.getAllByRole("alert").length + screen.queryAllByRole("status").length).toBe(1);
  });

  it("t puts a value in as written", () => {
    setLocale("ja");
    expect(t("rowsCols", { rows: "$&", cols: "{rows}" })).toBe("$&行 × {rows}列");
  });
});
