// "Replace all" with a regular expression runs in a worker, like the search,
// and is stopped after the same time limit: a slow pattern must not freeze the
// window, and a search that stopped at its hit limit does not prove the
// pattern is fast on the rest of the sheet.
import type { ReplaceResult } from "./search";
import type { ReplaceRequest } from "./search.worker";

export type ReplaceOutcome =
  | { kind: "done"; result: ReplaceResult | null }
  | { kind: "timeout" }
  // No worker in this environment: the caller replaces on the main thread.
  | { kind: "unavailable" };

export function replaceOffThread(
  request: Omit<ReplaceRequest, "type">,
  timeoutMs: number,
): Promise<ReplaceOutcome> {
  if (typeof Worker === "undefined") {
    return Promise.resolve({ kind: "unavailable" });
  }
  let worker: Worker;
  try {
    worker = new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return Promise.resolve({ kind: "unavailable" });
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (outcome: ReplaceOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      resolve(outcome);
    };
    const timer = setTimeout(() => finish({ kind: "timeout" }), timeoutMs);
    worker.onmessage = (event: MessageEvent<{ result: ReplaceResult | null }>) =>
      finish({ kind: "done", result: event.data.result });
    worker.onerror = () => finish({ kind: "unavailable" });
    const message: ReplaceRequest = { type: "replace", ...request };
    worker.postMessage(message);
  });
}
