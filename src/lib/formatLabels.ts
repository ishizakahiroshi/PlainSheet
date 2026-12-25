import type { Encoding } from "../types/sheet";

const ENCODING_LABELS: Record<Encoding, string> = {
  "utf-8": "UTF-8",
  "utf-8-bom": "UTF-8 BOM",
  cp932: "Shift_JIS",
  "euc-jp": "EUC-JP",
  "latin-1": "Latin-1",
};

export function encodingLabel(encoding: Encoding): string {
  return ENCODING_LABELS[encoding];
}
