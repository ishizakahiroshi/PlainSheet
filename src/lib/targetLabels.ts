import { columnName } from "./columns";
import { t } from "./i18n";

export type TargetAxis = "row" | "column";

export const MAX_NAMED_RANGES = 3;

function formatIndex(axis: TargetAxis, index: number): string {
  return axis === "column" ? columnName(index) : String(index + 1);
}

export function targetName(axis: TargetAxis, indexes: readonly number[]): string {
  if (indexes.length === 0) {
    return "";
  }
  const runs: Array<[number, number]> = [];
  for (const index of indexes) {
    const last = runs[runs.length - 1];
    if (last && index === last[1] + 1) {
      last[1] = index;
    } else {
      runs.push([index, index]);
    }
  }
  if (runs.length > MAX_NAMED_RANGES) {
    return axis === "row"
      ? t("targetRowsCount", { count: indexes.length })
      : t("targetColumnsCount", { count: indexes.length });
  }
  const dash = t("rangeDash");
  const ranges = runs
    .map(([start, end]) =>
      start === end
        ? formatIndex(axis, start)
        : `${formatIndex(axis, start)}${dash}${formatIndex(axis, end)}`,
    )
    .join(t("rangeComma"));
  if (indexes.length === 1) {
    return axis === "row" ? t("targetRowOne", { ranges }) : t("targetColumnOne", { ranges });
  }
  return axis === "row" ? t("targetRows", { ranges }) : t("targetColumns", { ranges });
}

export function sentenceStart(text: string): string {
  if (!text) {
    return "";
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function insertLabel(
  axis: TargetAxis,
  side: "before" | "after",
  count: number,
): string {
  if (axis === "row") {
    if (side === "before") {
      return count === 1 ? t("insertAboveOne") : t("insertAboveMany", { count });
    }
    return count === 1 ? t("insertBelowOne") : t("insertBelowMany", { count });
  }
  if (side === "before") {
    return count === 1 ? t("insertLeftOne") : t("insertLeftMany", { count });
  }
  return count === 1 ? t("insertRightOne") : t("insertRightMany", { count });
}
