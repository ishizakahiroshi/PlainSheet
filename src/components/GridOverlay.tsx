export type GridViewport = {
  y: number;
  height: number;
  ty: number;
  clientHeight: number | null;
};

type GridOverlayProps = {
  viewport: GridViewport | null;
  rowCount: number;
  dataRowCount: number;
  rowHeight: number;
  headerHeight: number;
  markerWidth: number;
  fontSize: number;
  rowNumberAt: (visibleRow: number) => number;
  isCurrentRow: (visibleRow: number) => boolean;
  hint?: { row: number; text: string } | null;
};

export function GridOverlay({
  viewport,
  rowCount,
  dataRowCount,
  rowHeight,
  headerHeight,
  markerWidth,
  fontSize,
  rowNumberAt,
  isCurrentRow,
  hint,
}: GridOverlayProps) {
  if (!viewport) {
    return null;
  }

  const start = Math.max(0, viewport.y);
  const end = Math.min(viewport.y + viewport.height, rowCount) - 1;
  const rows: number[] = [];
  for (let row = start; row <= end; row += 1) {
    rows.push(row);
  }
  const ty = Math.round(viewport.ty);

  return (
    <>
      <div
        className="glideSheet__rowNumbers"
        aria-hidden="true"
        style={{
          top: headerHeight,
          width: markerWidth,
          ...(viewport.clientHeight !== null
            ? { height: Math.max(0, viewport.clientHeight - headerHeight) }
            : { bottom: 0 }),
        }}
      >
        {rows.map((row) => {
          const classes = [
            "glideSheet__rowNumber",
            isCurrentRow(row) ? "glideSheet__rowNumber--current" : "",
            row >= dataRowCount ? "glideSheet__rowNumber--outside" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <span
              key={row}
              className={classes}
              style={{
                top: (row - viewport.y) * rowHeight + ty,
                height: rowHeight,
                lineHeight: `${rowHeight}px`,
                fontSize,
              }}
            >
              {rowNumberAt(row)}
            </span>
          );
        })}
      </div>
      {hint && hint.row >= start && hint.row <= end ? (
        <div
          className="glideSheet__hint"
          style={{
            left: markerWidth + 12,
            top: headerHeight + (hint.row - viewport.y) * rowHeight + ty,
            height: rowHeight,
            lineHeight: `${rowHeight}px`,
          }}
        >
          {hint.text}
        </div>
      ) : null}
    </>
  );
}
