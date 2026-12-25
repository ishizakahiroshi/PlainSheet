import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const appCss = readFileSync(join(root, "src/styles/app.css"), "utf8");
const glideSheetSource = readFileSync(join(root, "src/components/GlideSheet.tsx"), "utf8");

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function extractCssClasses(css: string): string[] {
  const cleaned = stripComments(css);
  const classes = new Set<string>();
  let depth = 0;
  let selectorBuffer = "";

  const flushSelector = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("@")) {
      return;
    }
    const matches = trimmed.matchAll(/\.([A-Za-z][A-Za-z0-9_-]*)/g);
    for (const match of matches) {
      classes.add(match[1]!);
    }
  };

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    if (ch === "{") {
      if (selectorBuffer.trim().startsWith("@")) {
        selectorBuffer = "";
      } else {
        flushSelector(selectorBuffer);
        selectorBuffer = "";
        depth += 1;
      }
    } else if (ch === "}") {
      if (depth > 0) {
        depth -= 1;
      }
      selectorBuffer = "";
    } else if (depth === 0) {
      selectorBuffer += ch;
    }
  }

  return [...classes].sort();
}

function readAppSources(): string {
  const parts: string[] = [
    readFileSync(join(root, "src/App.tsx"), "utf8"),
    readFileSync(join(root, "index.html"), "utf8"),
  ];
  const componentsDir = join(root, "src/components");
  for (const entry of readdirSync(componentsDir)) {
    if (entry.endsWith(".tsx")) {
      parts.push(readFileSync(join(componentsDir, entry), "utf8"));
    }
  }
  return parts.join("\n");
}

function isClassUsed(className: string, sources: string): boolean {
  if (sources.includes(className)) {
    return true;
  }
  const modifierIndex = className.indexOf("--");
  if (modifierIndex > 0) {
    const templatePrefix = `${className.slice(0, modifierIndex + 2)}\${`;
    if (sources.includes(templatePrefix)) {
      return true;
    }
  }
  return false;
}

describe("style tokens and CSS hygiene", () => {
  it("every class in app.css is used by the app", () => {
    const sources = readAppSources();
    const unused = extractCssClasses(appCss).filter(
      (name) => name !== "btn" && !name.startsWith("btn--") && !isClassUsed(name, sources),
    );
    expect(unused).toEqual([]);
  });

  it("app.css takes every colour from variables.css", () => {
    const cleaned = stripComments(appCss);
    const literalColors = [
      ...cleaned.matchAll(/#[0-9a-fA-F]{3,8}\b/g),
      ...cleaned.matchAll(/\brgba?\s*\(/gi),
    ].map((match) => match[0]);
    expect(literalColors).toEqual([]);
  });

  it("GlideSheet takes every colour from gridTheme.ts", () => {
    const literalHex = [...glideSheetSource.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map(
      (match) => match[0],
    );
    expect(literalHex).toEqual([]);
  });

  it("defines every button kind", () => {
    const cleaned = stripComments(appCss);
    for (const kind of [
      ".btn",
      ".btn--primary",
      ".btn--outline",
      ".btn--quiet",
      ".btn--icon",
      ".btn--danger",
      ".btn--large",
    ]) {
      const escaped = kind.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(cleaned).toMatch(new RegExp(`${escaped}(?![A-Za-z0-9_-])[^{]*\\{`));
    }
  });

  it("app.css needs no !important", () => {
    const cleaned = stripComments(appCss);
    const matches = [...cleaned.matchAll(/!important/gi)];
    expect(matches).toHaveLength(0);
  });
});
