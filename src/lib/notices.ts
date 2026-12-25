import type { LoadResult } from "../hooks/useFile";
import { t } from "./i18n";

export type NoticeAction = {
  label: string;
  run: () => void;
};

export type NoticeTone = "error" | "warning" | "info";

export type Notice = {
  id: string;
  tone: NoticeTone;
  documentId?: string;
  message: string;
  details?: string[];
  actions?: NoticeAction[];
};

const TONE_ORDER: Record<NoticeTone, number> = {
  error: 0,
  warning: 1,
  info: 2,
};

export function putNotice(list: Notice[], notice: Notice): Notice[] {
  const index = list.findIndex((item) => item.id === notice.id);
  if (index === -1) {
    return [...list, notice];
  }
  const next = [...list];
  next[index] = notice;
  return next;
}

export function removeNotice(list: Notice[], id: string): Notice[] {
  if (!list.some((item) => item.id === id)) {
    return list;
  }
  return list.filter((item) => item.id !== id);
}

export function dropDocumentNotices(list: Notice[], documentId: string): Notice[] {
  if (!list.some((item) => item.documentId === documentId)) {
    return list;
  }
  return list.filter((item) => item.documentId !== documentId);
}

export function visibleNotices(list: Notice[], activeId: string): Notice[] {
  return list
    .map((notice, index) => ({ notice, index }))
    .filter(({ notice }) => notice.documentId === undefined || notice.documentId === activeId)
    .sort((a, b) => TONE_ORDER[a.notice.tone] - TONE_ORDER[b.notice.tone] || b.index - a.index)
    .map(({ notice }) => notice);
}

// How long a message stays. Two seconds is enough for "Saved", not for a
// sentence that says what to do about the file's encoding.
export function toastDurationMs(message: string, hasAction: boolean): number {
  if (hasAction) {
    return 8_000;
  }
  return Math.min(10_000, Math.max(2_000, message.length * 100));
}

export function noticesAfterLoad(list: Notice[], results: LoadResult[]): Notice[] {
  let next = list;
  for (const result of results) {
    if (result.status === "loaded") {
      if (result.documentId) {
        next = dropDocumentNotices(next, result.documentId);
      }
      next = removeNotice(next, `load-failed:${result.name}`);
    }
  }
  for (const result of results) {
    if (result.status === "loaded" && result.warning) {
      next = putNotice(next, {
        id: `load-warning:${result.documentId ?? result.name}`,
        tone: "warning",
        documentId: result.documentId,
        message: result.name,
        details: [result.warning],
      });
    }
  }
  const failed = results.filter((result) => result.status === "failed");
  if (failed.length > 0) {
    if (results.length === 1) {
      const item = failed[0]!;
      next = putNotice(next, {
        id: `load-failed:${item.name}`,
        tone: "error",
        message: t("noticeLoadFailed", { name: item.name }),
        details: [item.message ?? t("toastLoadFailed")],
      });
    } else {
      next = putNotice(next, {
        id: `load-failed:${failed.map((item) => item.name).join("\n")}`,
        tone: "error",
        message: t("noticeLoadSomeFailed", { total: results.length, failed: failed.length }),
        details: failed.map((item) =>
          t("noticeLoadFailedItem", {
            name: item.name,
            reason: item.message ?? t("toastLoadFailed"),
          }),
        ),
      });
    }
  }
  return next;
}

export function loadToast(results: LoadResult[]): string | null {
  if (results.some((result) => result.status === "failed")) {
    return null;
  }
  const cleanLoaded = results.filter((result) => result.status === "loaded" && !result.warning);
  if (cleanLoaded.length > 0) {
    return cleanLoaded.find((result) => result.message !== null)?.message ?? t("toastLoaded");
  }
  return (
    results.find((result) => result.status === "cancelled" && result.message !== null)?.message ??
    null
  );
}
