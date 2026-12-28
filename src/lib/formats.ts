import { stringify as stringifyYaml } from "yaml";
import type {
  CellValue,
  Delimiter,
  FileFormat,
  MarkdownAlignment,
  MarkdownLayout,
  Newline,
} from "../types/sheet";
import {
  type CsvParseInfo,
  detectDelimiter,
  detectNewline,
  hasTrailingNewline,
  parseCsv,
  serializeCsv,
} from "./csv";
import {
  parseJsonTable,
  parseYamlTable,
  serializeJsonTable,
  serializeYamlTable,
} from "./structured";
import type { SheetMeta, StructuredSource } from "../types/sheet";

export function parseTableText(text: string, format: FileFormat, delimiter: Delimiter): CellValue[][] {
  return parseTableDocument(text, format, delimiter).rows;
}

export type ParsedTableDocument = {
  rows: CellValue[][];
  // What the file looked like apart from its cells, to keep on save.
  meta: Partial<SheetMeta>;
  // A quoted CSV field never closed; its quote was read as a character.
  unterminatedQuote: boolean;
};

/** Parses a table file and records what a save needs to write it back faithfully. */
export function parseTableDocument(
  text: string,
  format: FileFormat,
  delimiter: Delimiter,
): ParsedTableDocument {
  const meta: Partial<SheetMeta> = {};
  if (format !== "csv" && format !== "tsv") {
    meta.newline = detectNewline(text);
  }
  if (format === "json" || format === "yaml") {
    const parsed = format === "json" ? parseJsonTable(text) : parseYamlTable(text);
    meta.structured = parsed.source;
    return { rows: parsed.rows, meta, unterminatedQuote: false };
  }
  if (format === "markdown") {
    meta.markdown = parseMarkdownLayout(text);
    return { rows: parseMarkdownTable(text), meta, unterminatedQuote: false };
  }
  const info: CsvParseInfo = {};
  const rows = parseCsv(text, delimiter, info);
  meta.newline = info.newline ?? "LF";
  meta.trailingNewline = hasTrailingNewline(text);
  return { rows, meta, unterminatedQuote: info.unterminatedQuote === true };
}

export type SerializeOptions = {
  sanitizeFormulas?: boolean;
  omitEmptyCells?: boolean;
  // Markdown only: the document the table came from. Without it the file is
  // written as the table alone.
  markdown?: MarkdownLayout;
  // CSV / TSV: end the file with a line break.
  trailingNewline?: boolean;
  // JSON / YAML: the values the file held when it was read.
  structured?: StructuredSource;
};

export function serializeTableText(
  rows: readonly (readonly CellValue[])[],
  format: FileFormat,
  delimiter: Delimiter,
  newline: Newline,
  options: SerializeOptions = {},
): string {
  const {
    sanitizeFormulas = false,
    omitEmptyCells = false,
    markdown,
    trailingNewline = false,
    structured,
  } = options;
  const source = structured?.format === format ? structured : undefined;
  if (format === "json") {
    const json = source
      ? serializeJsonTable(rows, objectKeys(rows, source), source, omitEmptyCells)
      : JSON.stringify(rowsToObjects(rows, omitEmptyCells), null, 2);
    // JSON.stringify always emits LF; rewrite every break when the sheet asks for CRLF
    // (YAML path already does a full replace).
    return newline === "CRLF" ? `${json.replace(/\n/g, "\r\n")}\r\n` : `${json}\n`;
  }
  if (format === "yaml") {
    const yaml =
      (source && serializeYamlTable(rows, objectKeys(rows, source), source, omitEmptyCells)) ??
      stringifyYaml(rowsToObjects(rows, omitEmptyCells));
    return newline === "CRLF" ? yaml.replace(/\r?\n/g, "\r\n") : yaml.replace(/\r\n/g, "\n");
  }
  if (format === "markdown") {
    return markdown
      ? serializeMarkdownDocument(rows, newline, markdown)
      : serializeMarkdownTable(rows, newline);
  }
  const text = serializeCsv(rows, delimiter, newline, sanitizeFormulas, trailingNewline);
  // CSV reopens with an inferred delimiter. Quote competing separators only
  // when they would change that choice, without enabling the formula guard.
  if (format === "csv" && !sanitizeFormulas && detectDelimiter(text) !== delimiter) {
    return serializeCsv(rows, delimiter, newline, false, trailingNewline, true);
  }
  return text;
}

// The object keys a sheet writes: its header row, widened to the widest row.
// A header that is a key of the file it was read from stays exactly as written.
function objectKeys(
  rows: readonly (readonly CellValue[])[],
  source?: StructuredSource,
): string[] {
  const maxCols = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return uniqueHeaders(
    Array.from({ length: maxCols }, (_, index) => rows[0]?.[index] ?? ""),
    source ? (header) => Object.hasOwn(source.kinds, header) : undefined,
  );
}

function rowsToObjects(
  rows: readonly (readonly CellValue[])[],
  omitEmpty = false,
): Record<string, string>[] {
  // Widen the header row to the widest data row so extra cells past the last
  // named column are not dropped on JSON/YAML export (Markdown already keeps them).
  const headers = objectKeys(rows);
  const dataRows = rows.slice(1);
  // Header-only sheets must not serialize to [] — reopen would wipe column names.
  if (dataRows.length === 0 && headers.length > 0) {
    return [Object.fromEntries(headers.map((header) => [header, ""]))];
  }
  return dataRows.map((row, dataIndex) => {
    const entries = headers
      .map((header, index): [string, string] => [header, row[index] ?? ""])
      // Per-row omit drops empty values, but the first data row keeps every
      // header so a save-and-reopen round-trip preserves the original column
      // order (parseObjectList unions keys in first-appearance order).
      .filter(([, value]) => !omitEmpty || value !== "" || dataIndex === 0);
    return Object.fromEntries(entries);
  });
}

// Object keys must be unique, so build a 1:1 list of column keys: fill blanks
// with column_N and give any remaining duplicate a numeric suffix. Without
// this, same-named columns collapse to one key and silently drop data when a
// sheet is exported to JSON/YAML.
// Keys the file already had (isFileKey) keep their spaces, and an empty one
// stays empty; other headers are trimmed.
function uniqueHeaders(
  headerRow: readonly CellValue[],
  isFileKey?: (header: string) => boolean,
): string[] {
  const names = headerRow.map((header) => (isFileKey?.(header) ? header : header.trim()));
  const usable = (name: string, index: number) => name !== "" || isFileKey?.(headerRow[index]!) === true;
  const reserved = new Set(names.filter(usable));
  const used = new Set<string>();
  return headerRow.map((_header, index) => {
    const trimmed = names[index]!;
    if (usable(trimmed, index) && !used.has(trimmed)) {
      used.add(trimmed);
      return trimmed;
    }
    const base = trimmed || `column_${index + 1}`;
    let name = base;
    let suffix = 2;
    while (used.has(name) || reserved.has(name)) {
      name = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(name);
    return name;
  });
}

type MarkdownLine = { text: string; eol: string };

// Splits text into lines and keeps each line's own break, so the parts of a
// Markdown document around the table can be written back byte for byte.
// Indexes match text.split(/\r\n|\n|\r/).
function splitMarkdownLines(text: string): MarkdownLine[] {
  const lines: MarkdownLine[] = [];
  const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    lines.push({ text: match[1]!, eol: match[2]! });
    if (match[2] === "") {
      break;
    }
  }
  return lines;
}

// The first table: its header line index and the index just past its last row.
function locateMarkdownTable(lines: readonly string[]): { start: number; end: number } | null {
  const start = lines.findIndex(
    (line, index) => isMarkdownRow(line) && isSeparatorRow(lines[index + 1] ?? ""),
  );
  if (start === -1) {
    return null;
  }
  let end = start;
  while (end < lines.length && isMarkdownRow(lines[end]!)) {
    end += 1;
  }
  return { start, end };
}

function parseMarkdownTable(text: string): CellValue[][] {
  const lines = text.split(/\r\n|\n|\r/);
  const table = locateMarkdownTable(lines);
  if (!table) {
    return [];
  }

  const rows: CellValue[][] = [];
  for (let index = table.start; index < table.end; index += 1) {
    if (index === table.start + 1) {
      continue; // separator row
    }
    rows.push(splitMarkdownRow(lines[index]!));
  }
  return rows;
}

/**
 * Records what surrounds the first table of a Markdown document, so a save
 * rewrites only the table and keeps headings, prose, other tables and the
 * column alignments. A document without a table is kept whole in `before`.
 */
export function parseMarkdownLayout(text: string): MarkdownLayout {
  const lines = splitMarkdownLines(text);
  const table = locateMarkdownTable(lines.map((line) => line.text));
  if (!table) {
    return { hasTable: false, before: text, after: "", alignments: [] };
  }
  const join = (part: readonly MarkdownLine[]) =>
    part.map((line) => line.text + line.eol).join("");
  return {
    hasTable: true,
    before: join(lines.slice(0, table.start)),
    after: lines[table.end - 1]!.eol + join(lines.slice(table.end)),
    alignments: splitMarkdownRow(lines[table.start + 1]!.text).map(alignmentOf),
  };
}

function alignmentOf(cell: string): MarkdownAlignment {
  const token = cell.trim();
  const left = token.startsWith(":");
  const right = token.endsWith(":");
  if (left && right) {
    return "center";
  }
  if (left) {
    return "left";
  }
  return right ? "right" : "none";
}

const ALIGNMENT_MARKERS: Record<MarkdownAlignment, string> = {
  none: "---",
  left: ":---",
  center: ":---:",
  right: "---:",
};

function serializeMarkdownDocument(
  rows: readonly (readonly CellValue[])[],
  newline: Newline,
  layout: MarkdownLayout,
): string {
  const table = serializeMarkdownTable(rows, newline, layout.alignments);
  if (layout.hasTable) {
    return layout.before + table + layout.after;
  }
  if (table === "") {
    return layout.before;
  }
  // A table added to a document that had none goes after the existing text,
  // separated by a blank line.
  const nl = newline === "CRLF" ? "\r\n" : "\n";
  if (layout.before === "") {
    return table + nl;
  }
  const gap = /(\r\n|\n|\r)$/.test(layout.before) ? nl : nl + nl;
  return layout.before + gap + table + nl;
}

function serializeMarkdownTable(
  rows: readonly (readonly CellValue[])[],
  newline: Newline = "LF",
  alignments: readonly MarkdownAlignment[] = [],
): string {
  if (rows.length === 0) {
    return "";
  }

  // reduce instead of Math.max(...spread): a ~125K-row sheet would exceed the
  // engine's call-argument limit and throw on save.
  const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 1);
  const normalized = rows.map((row) =>
    Array.from({ length: columnCount }, (_, index) => escapeMarkdownCell(row[index] ?? "")),
  );
  const header = normalized[0];
  const separator = Array.from(
    { length: columnCount },
    (_, index) => ALIGNMENT_MARKERS[alignments[index] ?? "none"],
  );
  return [header, separator, ...normalized.slice(1)]
    .map((row) => `| ${row.join(" | ")} |`)
    .join(newline === "CRLF" ? "\r\n" : "\n");
}

// Matches the <br> markers escapeMarkdownCell writes for in-cell newlines.
const BR_MARKER = /^<br\s*\/?>/i;

function splitMarkdownRow(line: string): string[] {
  let trimmed = line.trim().replace(/^\|/, "");
  // Drop the closing pipe, unless an odd run of backslashes escapes it.
  if (trimmed.endsWith("|")) {
    let backslashes = 0;
    while (trimmed[trimmed.length - 2 - backslashes] === "\\") {
      backslashes += 1;
    }
    if (backslashes % 2 === 0) {
      trimmed = trimmed.slice(0, -1);
    }
  }
  const cells: string[] = [];
  let cell = "";
  let escaped = false;
  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (escaped) {
      // escapeMarkdownCell writes only \\, \| and \<br>. Any other backslash
      // belongs to the cell (D:\data, \d+, \*) and is kept.
      if (char === "\\" || char === "|" || (char === "<" && BR_MARKER.test(trimmed.slice(index)))) {
        cell += char;
      } else {
        cell += "\\" + char;
      }
      escaped = false;
    } else if (char === "\\") {
      escaped = true;
    } else if (char === "|") {
      cells.push(stripSerializerPadding(cell));
      cell = "";
    } else if (char === "<") {
      // An unescaped <br> is the newline marker; a user's literal <br> arrives
      // escaped (\<br>) and is handled by the `escaped` branch above, so it
      // never reaches here and is preserved as text.
      const match = BR_MARKER.exec(trimmed.slice(index));
      if (match) {
        cell += "\n";
        index += match[0].length - 1;
      } else {
        cell += char;
      }
    } else {
      cell += char;
    }
  }
  if (escaped) {
    cell += "\\";
  }
  cells.push(stripSerializerPadding(cell));
  return cells;
}

// The serializer always inserts exactly one space of padding around each cell
// (`| a |`), so the parser should strip exactly that one leading and trailing
// space, not greedy whitespace. Greedy trim used to silently drop cells that
// were a single newline, started with a space, or contained only whitespace.
function stripSerializerPadding(cell: string): string {
  let result = cell;
  if (result.startsWith(" ")) {
    result = result.slice(1);
  }
  if (result.endsWith(" ")) {
    result = result.slice(0, -1);
  }
  return result;
}

function escapeMarkdownCell(value: string): string {
  return (
    value
      .replaceAll("\\", "\\\\")
      // Escape any literal <br> the user typed so it round-trips as text and is
      // not decoded as a newline on reopen.
      .replace(/<br\s*\/?>/gi, "\\$&")
      .replaceAll("|", "\\|")
      // Normalize lone CR as well as CRLF/LF so parseMarkdownTable's line split
      // on \r cannot fracture an in-cell carriage return into a broken table.
      .replace(/\r\n|\r|\n/g, "<br>")
  );
}

function isMarkdownRow(line: string): boolean {
  return line.trim().startsWith("|") && line.includes("|");
}

function isSeparatorRow(line: string): boolean {
  const cells = splitMarkdownRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

