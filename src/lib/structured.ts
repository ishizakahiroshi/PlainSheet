// JSON and YAML files hold typed values (numbers, booleans, null, nested
// objects), but the sheet edits text. This module remembers what each cell was
// in the file, so a save writes cells the user did not touch exactly as they
// were, and writes an edited cell with the type its column used.
import {
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  Scalar,
  type Document,
  type Node as YamlNode,
  type Pair,
  YAMLMap,
} from "yaml";
import type { CellValue, StructuredSource, StructuredValue, ValueKind } from "../types/sheet";
import { knownRowId, rowId } from "./rowIdentity";

// --- JSON source text -------------------------------------------------------

// JSON.parse loses how a value was written (large integers, 1.50, 1e3, -0, the
// key order of nested objects). This scanner reads the text JSON.parse already
// accepted and returns, for each record of the top-level array, the source text
// of every key's value. Values are found by key, not by position: engines move
// index-like keys ("1", "2024") to the front, and a repeated key keeps its last
// value, as JSON.parse does.

const QUOTE = 0x22;
const BACKSLASH = 0x5c;

function isJsonSpace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function skipJsonSpace(text: string, index: number): number {
  while (index < text.length && isJsonSpace(text.charCodeAt(index))) {
    index += 1;
  }
  return index;
}

// `index` is at an opening quote; returns the index after the closing quote.
function skipJsonString(text: string, index: number): number {
  let cursor = index + 1;
  while (cursor < text.length) {
    const code = text.charCodeAt(cursor);
    if (code === BACKSLASH) {
      cursor += 2;
    } else if (code === QUOTE) {
      return cursor + 1;
    } else {
      cursor += 1;
    }
  }
  return cursor;
}

// `index` is at the first character of a value; returns the index after it.
// Iterative, so deep nesting cannot overflow the stack.
function skipJsonValue(text: string, index: number): number {
  let depth = 0;
  let cursor = index;
  while (cursor < text.length) {
    const char = text[cursor]!;
    if (char === '"') {
      cursor = skipJsonString(text, cursor);
      if (depth === 0) return cursor;
    } else if (char === "{" || char === "[") {
      depth += 1;
      cursor += 1;
    } else if (char === "}" || char === "]") {
      depth -= 1;
      cursor += 1;
      if (depth <= 0) return cursor;
    } else if (depth === 0) {
      // A number, true, false or null.
      while (cursor < text.length && !/[\s,\]}]/.test(text[cursor]!)) {
        cursor += 1;
      }
      return cursor;
    } else {
      cursor += 1;
    }
  }
  return cursor;
}

/** The source text of each key's value, per item of the top-level array (null for non-objects). */
function scanRecordSources(text: string): (Map<string, string> | null)[] {
  const records: (Map<string, string> | null)[] = [];
  let index = skipJsonSpace(text, 0);
  if (text[index] !== "[") {
    return records;
  }
  index = skipJsonSpace(text, index + 1);
  while (index < text.length && text[index] !== "]") {
    if (text[index] === "{") {
      const values = new Map<string, string>();
      index = skipJsonSpace(text, index + 1);
      while (index < text.length && text[index] !== "}") {
        const keyEnd = skipJsonString(text, index);
        const key = JSON.parse(text.slice(index, keyEnd)) as string;
        index = skipJsonSpace(text, skipJsonSpace(text, keyEnd) + 1); // past ':'
        const valueEnd = skipJsonValue(text, index);
        values.set(key, text.slice(index, valueEnd));
        index = skipJsonSpace(text, valueEnd);
        if (text[index] === ",") {
          index = skipJsonSpace(text, index + 1);
        }
      }
      records.push(values);
      index += 1; // past '}'
    } else {
      index = skipJsonValue(text, index);
      records.push(null);
    }
    index = skipJsonSpace(text, index);
    if (text[index] === ",") {
      index = skipJsonSpace(text, index + 1);
    }
  }
  return records;
}

const JSON_STRING_OR_SPACE = /"(?:[^"\\]|\\.)*"|[ \t\n\r]+/g;

// A nested value's text on one line, as written (numbers and escapes kept).
function compactJson(source: string): string {
  return source.replace(JSON_STRING_OR_SPACE, (match) => (match[0] === '"' ? match : ""));
}

// The same text for the cell: strings shown decoded, numbers as written.
function displayJson(compact: string): string {
  return compact.replace(JSON_STRING_OR_SPACE, (match) =>
    match[0] === '"' ? JSON.stringify(JSON.parse(match)) : "",
  );
}

// --- reading ----------------------------------------------------------------

function kindOf(value: unknown): ValueKind {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number" || typeof value === "bigint") return "number";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "object") return "object";
  return "string";
}

function cellOf(value: unknown): CellValue {
  if (value == null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export type ParsedStructured = {
  rows: CellValue[][];
  source: StructuredSource | undefined;
};

function buildRows(
  records: Record<string, StructuredValue>[],
  format: StructuredSource["format"],
  text: string,
): ParsedStructured {
  const headers = Array.from(new Set(records.flatMap((record) => Object.keys(record))));
  // Empty objects still need one row each, even when there are no headers.
  if (records.length === 0) {
    return { rows: [], source: undefined };
  }
  // Keys come from the file: "toString" or "__proto__" must not reach Object.prototype.
  const kinds: Record<string, ValueKind[]> = Object.create(null) as Record<string, ValueKind[]>;
  for (const record of records) {
    for (const [key, value] of Object.entries(record)) {
      const list = (kinds[key] ??= []);
      if (!list.includes(value.kind)) {
        list.push(value.kind);
      }
    }
  }
  const dataRows = records.map((record) =>
    headers.map((header) => (Object.hasOwn(record, header) ? record[header]!.cell : "")),
  );
  return {
    rows: [headers, ...dataRows],
    source: {
      format,
      records,
      kinds,
      text: format === "yaml" ? text : undefined,
      rowIds: dataRows.map(rowId),
    },
  };
}

/**
 * The source for a file that was just written from `rows`: its records are in
 * the order of the rows, so each record is tied to the row it was written from.
 */
export function withWrittenRows(
  source: StructuredSource,
  rows: readonly (readonly CellValue[])[],
): StructuredSource {
  return { ...source, rowIds: rows.slice(1).map(rowId) };
}

function requireObjectList(value: unknown): Record<string, unknown>[] | null {
  // An empty YAML document (or comment-only file) parses to null: an empty sheet.
  if (value == null) {
    return null;
  }
  if (!Array.isArray(value)) {
    throw new Error("Expected an array of objects");
  }
  // A list that holds anything but plain objects (arrays, scalars, a mix) is
  // not a table this importer understands; dropping those items would lose rows.
  if (!value.every((item) => typeof item === "object" && item !== null && !Array.isArray(item))) {
    throw new Error("Expected an array of objects");
  }
  return value as Record<string, unknown>[];
}

export function parseJsonTable(text: string): ParsedStructured {
  const value: unknown = JSON.parse(text);
  const list = requireObjectList(value);
  if (!list) {
    return { rows: [], source: undefined };
  }
  const sources = scanRecordSources(text);
  const records = list.map((record, recordIndex) => {
    const written = sources[recordIndex];
    const entries = Object.entries(record).map(([key, item]): [string, StructuredValue] => {
      const kind = kindOf(item);
      const source = written?.get(key);
      if (kind === "number") {
        const number = source !== undefined && Number(source) === item ? source : String(item);
        return [key, { kind, cell: number, json: number }];
      }
      if (kind === "object" && source !== undefined && /^[[{]/.test(source)) {
        const compact = compactJson(source);
        return [key, { kind, cell: displayJson(compact), json: compact }];
      }
      return [key, { kind, cell: cellOf(item), json: JSON.stringify(item) }];
    });
    return Object.fromEntries(entries);
  });
  return buildRows(records, "json", text);
}

export function parseYamlTable(text: string): ParsedStructured {
  const doc = parseDocument(text, { intAsBigInt: true });
  if (doc.errors.length > 0) {
    throw doc.errors[0];
  }
  const list = requireObjectList(doc.toJS());
  if (!list) {
    return { rows: [], source: undefined };
  }
  const seq = doc.contents;
  const records = list.map((record, rowIndex) => {
    const node = isSeq(seq) ? seq.items[rowIndex] : undefined;
    const entries = Object.entries(record).map(([key, item]): [string, StructuredValue] => {
      const kind = kindOf(item);
      // Nested values may hold BigInt (intAsBigInt), which JSON.stringify rejects.
      let cell =
        kind === "object"
          ? JSON.stringify(item, (_key, inner: unknown) =>
              typeof inner === "bigint" ? Number(inner) : inner,
            )
          : cellOf(item);
      if ((kind === "number" || kind === "boolean") && isMap(node)) {
        // Keep the number as written (1.50 stays 1.50).
        const valueNode = node.get(key, true);
        if (isScalar(valueNode) && typeof valueNode.source === "string") {
          cell = valueNode.source;
        }
      }
      return [key, { kind, cell }];
    });
    return Object.fromEntries(entries);
  });
  return buildRows(records, "yaml", text);
}

// --- writing ----------------------------------------------------------------

function kindsOf(source: StructuredSource | undefined, key: string): ValueKind[] | undefined {
  return source && Object.hasOwn(source.kinds, key) ? source.kinds[key] : undefined;
}

const JSON_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

type Typed =
  | { type: "string"; value: string }
  | { type: "number"; raw: string }
  | { type: "boolean"; value: boolean }
  | { type: "null" }
  | { type: "object"; value: unknown };

// The type to write an edited cell with: the column's type in the file when
// the text fits it, otherwise text.
function inferTyped(cell: CellValue, kinds: readonly ValueKind[] | undefined): Typed {
  if (!kinds) {
    return { type: "string", value: cell };
  }
  if (cell === "" && kinds.includes("null") && !kinds.includes("string")) {
    return { type: "null" };
  }
  if (kinds.includes("number") && JSON_NUMBER.test(cell)) {
    return { type: "number", raw: cell };
  }
  if (kinds.includes("boolean") && (cell === "true" || cell === "false")) {
    return { type: "boolean", value: cell === "true" };
  }
  if (kinds.includes("object") && /^[[{]/.test(cell)) {
    try {
      return { type: "object", value: JSON.parse(cell) };
    } catch {
      // Not JSON: keep it as text.
    }
  }
  return { type: "string", value: cell };
}

function typedJson(typed: Typed): string {
  switch (typed.type) {
    case "number":
      return typed.raw;
    case "boolean":
      return String(typed.value);
    case "null":
      return "null";
    case "object":
      return JSON.stringify(typed.value);
    default:
      return JSON.stringify(typed.value);
  }
}

/**
 * Which record of the file each data row came from. Sorting, inserting and
 * deleting rows move rows away from their record's position, and an edited row
 * no longer shows its record's cells, so a row is tied to its record by the
 * row's identity (lib/rowIdentity), which copies of the row keep. In order:
 *
 * 1. A row whose identity is its record's and whose cells are still the
 *    record's cells takes that record.
 * 2. A row without its own record (a new row, or one rebuilt by a path that
 *    drops the identity) takes a record that shows exactly the same cells and
 *    that no row took, preferring the one at its own position. A cut and
 *    paste of whole rows moves the identity with the row (useSheet
 *    cutTargets); a row whose cells were cleared and pasted into a new line
 *    another way shows its record's cells but not its identity, and this step
 *    gives it the record before the emptied line it came from. A record whose
 *    own row still shows cells (an edited row) is left to step 3.
 * 3. A row whose identity is its record's takes it when no row took it yet.
 * 4. Only when the source does not know which row each record was (rowIds is
 *    missing), a row left over takes the record at its own position if no
 *    other row took it. With rowIds, a row left over is a new row: it must not
 *    take the comments, keys or types of a deleted record that sat there.
 */
function matchRecords(
  dataRows: readonly (readonly CellValue[])[],
  headers: readonly string[],
  source: StructuredSource,
): (number | undefined)[] {
  const { records } = source;
  const taken = new Array<boolean>(records.length).fill(false);
  const matched = new Array<number | undefined>(dataRows.length).fill(undefined);
  const recordOfRow = new Map<number, number>();
  source.rowIds?.forEach((id, recordIndex) => {
    if (recordIndex < records.length) recordOfRow.set(id, recordIndex);
  });
  const ownRecord = dataRows.map((row) => {
    const id = knownRowId(row);
    return id === undefined ? undefined : recordOfRow.get(id);
  });
  const recordKey = (record: Record<string, StructuredValue>) =>
    JSON.stringify(
      headers.map((header) => (Object.hasOwn(record, header) ? record[header]!.cell : "")),
    );
  const rowKey = (row: readonly CellValue[]) =>
    JSON.stringify(headers.map((_header, index) => row[index] ?? ""));
  const recordKeys = records.map(recordKey);
  const rowKeys = dataRows.map(rowKey);
  const bind = (index: number, recordIndex: number) => {
    matched[index] = recordIndex;
    taken[recordIndex] = true;
  };
  // 1. Own record, cells unchanged.
  ownRecord.forEach((recordIndex, index) => {
    if (
      recordIndex !== undefined &&
      !taken[recordIndex] &&
      recordKeys[recordIndex] === rowKeys[index]
    ) {
      bind(index, recordIndex);
    }
  });
  // 2. Rows without their own record: same cells, own position first. A record
  // whose own row still shows cells stays with that row (step 3): only a row
  // emptied by a cut gives its record up.
  const emptyKey = rowKey([]);
  const keptByOwnRow = new Array<boolean>(records.length).fill(false);
  ownRecord.forEach((recordIndex, index) => {
    if (recordIndex !== undefined && rowKeys[index] !== emptyKey) keptByOwnRow[recordIndex] = true;
  });
  const free = (recordIndex: number) => !taken[recordIndex] && !keptByOwnRow[recordIndex];
  rowKeys.forEach((key, index) => {
    if (ownRecord[index] !== undefined || matched[index] !== undefined) return;
    if (index < records.length && free(index) && recordKeys[index] === key) {
      bind(index, index);
    }
  });
  const byKey = new Map<string, number[]>();
  recordKeys.forEach((key, index) => {
    if (free(index)) {
      const list = byKey.get(key);
      if (list) list.push(index);
      else byKey.set(key, [index]);
    }
  });
  rowKeys.forEach((key, index) => {
    if (ownRecord[index] !== undefined || matched[index] !== undefined) return;
    const list = byKey.get(key);
    while (list?.length && taken[list[0]!]) list.shift();
    const recordIndex = list?.shift();
    if (recordIndex !== undefined) bind(index, recordIndex);
  });
  // 3. Own record, edited.
  ownRecord.forEach((recordIndex, index) => {
    if (recordIndex !== undefined && matched[index] === undefined && !taken[recordIndex]) {
      bind(index, recordIndex);
    }
  });
  // 4. By position, only for a source that cannot tell new rows apart.
  if (!source.rowIds) {
    matched.forEach((recordIndex, index) => {
      if (recordIndex === undefined && index < records.length && !taken[index]) {
        bind(index, index);
      }
    });
  }
  return matched;
}

/**
 * Writes rows as a JSON array of objects. Cells unchanged since the file was
 * read keep their original JSON text; keys the record did not have stay absent
 * while their cell is empty.
 */
export function serializeJsonTable(
  rows: readonly (readonly CellValue[])[],
  headers: readonly string[],
  source: StructuredSource | undefined,
  omitEmpty: boolean,
): string {
  const dataRows = rows.slice(1);
  if (dataRows.length === 0) {
    // Header-only sheets keep their column names as one empty object.
    return JSON.stringify([Object.fromEntries(headers.map((header) => [header, ""]))], null, 2);
  }
  const indentNested = (json: string) => json.replace(/\n/g, "\n    ");
  const matched = source ? matchRecords(dataRows, headers, source) : [];
  const objects = dataRows.map((row, dataIndex) => {
    const recordIndex = matched[dataIndex];
    const original = recordIndex === undefined ? undefined : source?.records[recordIndex];
    const lines: string[] = [];
    headers.forEach((header, index) => {
      const cell = row[index] ?? "";
      const before = original && Object.hasOwn(original, header) ? original[header] : undefined;
      if (original && !before && cell === "" && kindsOf(source, header)) {
        return; // the record never had this key
      }
      if (omitEmpty && cell === "" && dataIndex > 0) {
        return;
      }
      let json: string;
      if (before && before.cell === cell && before.json !== undefined) {
        json = before.json;
      } else {
        const typed = inferTyped(cell, kindsOf(source, header));
        json =
          typed.type === "object"
            ? indentNested(JSON.stringify(typed.value, null, 2))
            : typedJson(typed);
      }
      lines.push(`    ${JSON.stringify(header)}: ${json}`);
    });
    return lines.length === 0 ? "  {}" : `  {\n${lines.join(",\n")}\n  }`;
  });
  return `[\n${objects.join(",\n")}\n]`;
}

function yamlNode(doc: Document, typed: Typed): YamlNode {
  switch (typed.type) {
    case "number": {
      const number = Number(typed.raw);
      const integer = /^-?\d+$/.test(typed.raw);
      if (integer && !Number.isSafeInteger(number)) {
        return new Scalar(BigInt(typed.raw));
      }
      const scalar = new Scalar(number);
      const fraction = /\.(\d+)$/.exec(typed.raw);
      if (fraction) {
        scalar.minFractionDigits = fraction[1]!.length;
      }
      return scalar;
    }
    case "boolean":
      return new Scalar(typed.value);
    case "null":
      return new Scalar(null);
    case "object":
      return doc.createNode(typed.value) as YamlNode;
    default:
      return doc.createNode(typed.value) as YamlNode;
  }
}

/**
 * Writes rows as a YAML list of maps. When the file was YAML, the original
 * document is edited in place: comments, quoting and number formats of cells
 * the user did not touch are kept.
 */
export function serializeYamlTable(
  rows: readonly (readonly CellValue[])[],
  headers: readonly string[],
  source: StructuredSource | undefined,
  omitEmpty: boolean,
): string | null {
  if (!source?.text) {
    return null;
  }
  const doc = parseDocument(source.text, { intAsBigInt: true });
  const seq = doc.contents;
  if (doc.errors.length > 0 || !isSeq(seq)) {
    return null;
  }
  const dataRows = rows.slice(1);
  if (dataRows.length === 0) {
    return null;
  }
  // Rows the sheet added are new maps, so the list holds parsed and new nodes.
  // A moved row takes its own map, comments included.
  const items = seq.items as unknown[];
  const originalItems = [...items];
  const matched = matchRecords(dataRows, headers, source);
  dataRows.forEach((row, dataIndex) => {
    const recordIndex = matched[dataIndex];
    const original = recordIndex === undefined ? undefined : source.records[recordIndex];
    const existing = recordIndex === undefined ? undefined : originalItems[recordIndex];
    const yamlMap: YAMLMap = isMap(existing) ? existing : new YAMLMap();
    items[dataIndex] = yamlMap;
    headers.forEach((header, index) => {
      const cell = row[index] ?? "";
      const before = original && Object.hasOwn(original, header) ? original[header] : undefined;
      const pairIndex = yamlMap.items.findIndex(
        (pair) => isScalar(pair.key) && String(pair.key.value) === header,
      );
      const pair =
        pairIndex === -1 ? undefined : (yamlMap.items[pairIndex] as Pair<unknown, unknown>);
      if (
        (!before && cell === "" && kindsOf(source, header)) ||
        (omitEmpty && cell === "" && dataIndex > 0)
      ) {
        if (pair) {
          yamlMap.items.splice(pairIndex, 1);
        }
        return;
      }
      if (before && pair && before.cell === cell) {
        return; // untouched: keep the node as written
      }
      const node = yamlNode(doc, inferTyped(cell, kindsOf(source, header)));
      if (pair) {
        const old = pair.value as YamlNode | null;
        if (old && "comment" in old && old.comment) {
          node.comment = old.comment;
        }
        pair.value = node;
      } else {
        yamlMap.items.push(doc.createPair(header, node) as Pair<unknown, unknown>);
      }
    });
    // Columns that were deleted or renamed.
    yamlMap.items = yamlMap.items.filter(
      (pair) => !isScalar(pair.key) || headers.includes(String(pair.key.value)),
    );
  });
  items.length = dataRows.length;
  return doc.toString();
}
