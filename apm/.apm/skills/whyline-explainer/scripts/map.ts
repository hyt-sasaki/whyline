// 「要点」の図の枠。機械で分かる「検査」と「要件と決定」だけを埋め、残りは書く所だと示す。
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { compareEntries, nodes } from "./entries.ts";
import { checksLevel, decisionsLevel, figure } from "./figure.ts";
import { commits, extract, filesOf, git } from "./git.ts";
import { headings, pendingMarker, weakened, type Change, type Places } from "./weakened.ts";

const testFile = /(?:^|\/)(?:test|tests|spec|__tests__|acceptance)\/|\.(?:test|spec)\.[^/]+$|_test\.[^/]+$|(?:^|\/)test_[^/]*\.[^/]+$/;
const settingFile = /^\.github\/workflows\/|(?:^|\/)(?:package\.json|tsconfig\.json|mise\.toml|pytest\.ini|pyproject\.toml|tox\.ini|setup\.cfg|(?:vitest\.(?:config|workspace)|(?:jest|playwright|cypress)\.config)\.[^/]+)$/;

/** よくある名前に、渡された場所を足す。 */
export function places(tests: string[], checks: string[]): Places {
  const under = (folders: string[]) => {
    const names = folders.map(name => posix.join(name, ".").replace(/\/$/, ""));
    return (path: string) => names.some(name => name === "." || path === name || path.startsWith(name + "/"));
  };
  const [extraTest, extraSetting] = [under(tests), under(checks)];
  const test = (path: string) => testFile.test(path) || extraTest(path);
  return { test, runs: test, setting: path => !test(path) && (settingFile.test(path) || extraSetting(path)) };
}

/** checks は「検査」の段の件数と名前、unread は読めなかった段とその理由。 */
export type Frame = { html: string; checks: { tests: number; settings: number; found: Record<string, string[]> }; unread: string[] };

export function map(before: string, after: string, tests: string[] = [], checks: string[] = []): Frame {
  const { root, commits: [base, head] } = commits(before, after);
  const files = { before: filesOf(root, base), after: filesOf(root, head) };
  const changed = git(["diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", base, head], { cwd: root }).split("\0").filter(Boolean);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "whyline-explainer-")));
  try {
    const side = (name: "before" | "after", commit: string) => {
      const folder = join(dir, name);
      mkdirSync(folder);
      const wanted = new Set(changed);
      extract(root, commit, files[name].filter(path => wanted.has(path) || /^ledger\/[^/]+\.cue$/.test(path)), folder);
      return folder;
    };
    const [old, now] = [side("before", base), side("after", head)];
    const read = (folder: string, path: string) =>
      lstatSync(join(folder, path), { throwIfNoEntry: false })?.isFile() ? readFileSync(join(folder, path), "utf8") : undefined;
    const changes = new Map<string, Change>(changed.map(path => [path, { before: read(old, path), after: read(now, path) }]));
    const where = places(tests, checks);
    const found = weakened(changes, where);
    return {
      ...figure(changed, {
        checks: () => checksLevel(changes, files.after, found, where),
        decisions: () => {
          if (![...files.before, ...files.after].some(path => /^ledger\/.*\.cue$/.test(path))) return { line: "書く場所がない" };
          const [was, is] = [nodes(old), nodes(now)];
          // 実装だけの PR は要件の文を変えない。何を実装したかは、外した実装待ちの印で見せる。
          const done = [...changes].flatMap(([path, change]) => change.after === undefined && pendingMarker.exec(path)?.[1] || []);
          return decisionsLevel(compareEntries(was, is), [...was.keys()], [...is.keys()], done, changes);
        },
      }),
      checks: {
        tests: files.after.filter(where.test).length, settings: files.after.filter(where.setting).length,
        found: Object.fromEntries(Object.entries(headings).flatMap(([key, title]) => {
          const texts = found[key as keyof typeof headings].map(({ text }) => text);
          return texts.length ? [[title, texts]] : [];
        })),
      },
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
