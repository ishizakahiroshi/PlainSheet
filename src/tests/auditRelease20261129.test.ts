// @vitest-environment node
// Regression tests for the 2026-11-29 audit of the release workflow: only a
// pushed tag publishes, a re-run never replaces a published asset (U5-B1), and
// a prerelease tag is not marked as the Latest release (U5-B2).
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const repoRoot = resolve(__dirname, "..", "..");
const workflow = parseYaml(
  readFileSync(join(repoRoot, ".github", "workflows", "tauri-release.yml"), "utf8"),
);
const releaseJob = workflow.jobs.release;
const publishScript: string = releaseJob.steps.find(
  (step: { name?: string }) => step.name === "Create or update GitHub Release",
).run;

// The step runs under bash on an Ubuntu runner and uses mapfile (bash 4+).
// macOS ships bash 3.2, so these tests are skipped where mapfile is missing.
// On Windows, Git for Windows' bash.
function findBash(): string | null {
  const candidate = process.platform === "win32" ? "C:\\Program Files\\Git\\bin\\bash.exe" : "bash";
  return spawnSync(candidate, ["-c", "type mapfile"]).status === 0 ? candidate : null;
}
const bash = findBash();
const posix = (path: string) => path.replace(/\\/g, "/");

// A stand-in for gh: the release is the folder $FAKE_RELEASE (absent = no
// release yet), and every call is written to $FAKE_LOG.
const fakeGh = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
case "$1 $2" in
  "release view")
    [ -d "$FAKE_RELEASE" ] || exit 1
    if [ "\${5:-}" = "assets" ]; then ls -1 "$FAKE_RELEASE"; fi
    if [ "\${5:-}" = "body" ]; then echo "notes"; fi
    ;;
  "release download")
    cp "$FAKE_RELEASE/$5" "$7/$5"
    ;;
  "release upload")
    shift 3
    for file in "$@"; do cp "$file" "$FAKE_RELEASE/"; done
    ;;
  "release create")
    mkdir -p "$FAKE_RELEASE"
    shift 3
    for file in "$@"; do
      case "$file" in --*) break ;; esac
      cp "$file" "$FAKE_RELEASE/"
    done
    ;;
esac
`;

let scratch = "";
afterEach(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  scratch = "";
});

function runPublish(
  tag: string,
  built: Record<string, string>,
  published: Record<string, string> | null,
) {
  scratch = mkdtempSync(join(tmpdir(), "plainsheet-release-test-"));
  const bin = join(scratch, "bin");
  const assets = join(scratch, "work", "dist", "assets");
  const release = join(scratch, "release");
  const temp = join(scratch, "runner-temp");
  const log = join(scratch, "gh.log");
  for (const dir of [bin, assets, temp]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(bin, "gh"), fakeGh);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(temp, "changelog-section.md"), "Changes\n");
  writeFileSync(join(scratch, "publish.sh"), publishScript);
  for (const [name, body] of Object.entries(built)) writeFileSync(join(assets, name), body);
  if (published) {
    mkdirSync(release);
    for (const [name, body] of Object.entries(published)) writeFileSync(join(release, name), body);
  }
  writeFileSync(log, "");
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  const env: NodeJS.ProcessEnv = { ...process.env };
  env[pathKey] = `${bin}${process.platform === "win32" ? ";" : ":"}${process.env[pathKey] ?? ""}`;
  const result = spawnSync(bash!, [posix(join(scratch, "publish.sh"))], {
    cwd: join(scratch, "work"),
    env: {
      ...env,
      GITHUB_REF_NAME: tag,
      RUNNER_TEMP: posix(temp),
      FAKE_RELEASE: posix(release),
      FAKE_LOG: posix(log),
    },
    encoding: "utf8",
    timeout: 60_000,
  });
  const calls = readFileSync(log, "utf8").split("\n").filter(Boolean);
  const contents = existsSync(release)
    ? Object.fromEntries(
        readdirSync(release).map((name) => [name, readFileSync(join(release, name), "utf8")]),
      )
    : null;
  return { status: result.status, output: `${result.stdout}${result.stderr}`, calls, contents };
}

describe("release job trigger (U5-B1)", () => {
  it("publishes only for a pushed tag, not for a manual run started from a tag", () => {
    expect(releaseJob.if).toBe(
      "github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')",
    );
  });

  it("never replaces release assets with --clobber", () => {
    expect(publishScript).not.toContain("--clobber");
  });
});

// Each test starts bash several times; on a loaded Windows machine that can take
// longer than the default 5 seconds.
describe.skipIf(bash === null)("publishing the release assets", { timeout: 60_000 }, () => {
  const built = { "app.zip": "build 2", "SHA256SUMS.txt": "sums 2" };

  it("creates a new release with every asset", () => {
    const run = runPublish("v0.2.0", built, null);
    expect(run.status, run.output).toBe(0);
    expect(run.contents).toEqual(built);
    const create = run.calls.find((call) => call.startsWith("release create v0.2.0 "));
    expect(create).toBeDefined();
    expect(create).not.toContain("--prerelease");
  });

  it("marks a prerelease tag as a prerelease that is not the Latest release (U5-B2)", () => {
    const run = runPublish("v0.2.0-rc.1", built, null);
    expect(run.status, run.output).toBe(0);
    const create = run.calls.find((call) => call.startsWith("release create v0.2.0-rc.1 "));
    expect(create).toContain("--prerelease --latest=false");
  });

  it("stops instead of replacing a published asset with different bytes", () => {
    const published = { "app.zip": "build 1", "SHA256SUMS.txt": "sums 1" };
    const run = runPublish("v0.2.0", built, published);
    expect(run.status).not.toBe(0);
    expect(run.contents).toEqual(published);
    expect(run.calls.some((call) => call.startsWith("release upload"))).toBe(false);
    expect(run.calls.some((call) => call.startsWith("release edit"))).toBe(false);
  });

  it("adds only the assets an earlier, unfinished run did not upload", () => {
    const run = runPublish("v0.2.0", built, { "app.zip": "build 2" });
    expect(run.status, run.output).toBe(0);
    expect(run.contents).toEqual(built);
    expect(run.calls.filter((call) => call.startsWith("release upload"))).toEqual([
      "release upload v0.2.0 SHA256SUMS.txt",
    ]);
  });
});
