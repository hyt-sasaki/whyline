import { readFileSync } from "node:fs";

/** 1 つの項目の誤り。path は ID か場所から見た項目の名前で、項目そのものでないときは空になる。 */
export type FieldError = {
  path: string;
  /** unknown：使えない項目。missing：足りない項目。value：使えない値。conflict：定義ファイルの 2 か所で違う値。other：CUE の説明のまま。 */
  kind: "unknown" | "missing" | "value" | "conflict" | "other";
  values: string[];
  /** 使える値。決まっていれば候補、決まっていなければ条件の説明。 */
  allowed: string[];
  /** スキーマか CUE が書いた説明 */
  notes: string[];
  /** 定義ファイルの場所（ファイル:行:列） */
  places: string[];
};
/** 同じ ID の誤り。ID が分からなければ、同じ場所の誤り。 */
export type LedgerError = { section: string; id?: string; fields: FieldError[] };

type Place = { file: string; line: number; column: number; text: string };

const STRING = String.raw`"(?:[^"\\]|\\.)*"`;
const NAME = String.raw`(?:${STRING}|[\p{L}\p{Nd}_$#]+)`; // CUE の項目の名前は、日本語でも引用符なしで書ける。
const PATH = new RegExp(String.raw`^(${NAME}(?:\.${NAME})*): (.*)$`, "u");
const NODE = new RegExp(String.raw`^(nodes|pending)\.(${NAME})(?:\.(.*))?$`, "u");
const CONFLICT = new RegExp(String.raw`^conflicting values (${STRING}|.+?) and (.+?)(?: \(mismatched types [^()]+\))?$`);
const INVALID = /^invalid value (.+) \((?:out of bound|does not satisfy) (.+)\)$/;
const SCALAR = new RegExp(String.raw`^(?:${STRING}|[^\s,{}[\]]+)`);
const LITERAL = new RegExp(String.raw`^(?:${STRING}|-?\d+(?:\.\d+)?|true|false)$`);

const unquote = (text: string) => text.startsWith('"') ? text.slice(1, -1).replace(/\\(["\\])/g, "$1") : text;
const isSchema = ({ file }: Place) => /(?:^|[\\/])ledger[\\/]schema\.cue$/.test(file);

function places(lines: string[]): Place[] {
  return lines.flatMap((line) => {
    const found = /^\s+(.+):(\d+):(\d+)$/.exec(line);
    if (!found) return [];
    const file = found[1].replace(/^\.\//, "");
    return { file, line: Number(found[2]), column: Number(found[3]), text: `${file}:${found[2]}:${found[3]}` };
  });
}

// CUE は、食い違う 2 つの値のどちらが書いた値かを言わない。スキーマの説明がある誤りでは、値も言わない。
function sourceAt(place: Place | undefined): string {
  if (!place) return "";
  try {
    const line = readFileSync(place.file).toString("latin1").split("\n")[place.line - 1] ?? "";
    return Buffer.from(line.slice(place.column - 1), "latin1").toString("utf8"); // CUE counts bytes.
  } catch {
    return ""; // The message stays useful without the written value.
  }
}

// 「"a" | "b"」と書かれた候補。1 つでも値でないものがあれば空にする。
function literals(text: string): string[] {
  const parts = text.split(" | ");
  return parts.every((part) => LITERAL.test(part)) ? parts.map(unquote) : [];
}

const types: Record<string, string> = { string: "文字列", int: "整数", number: "数", bool: "true か false" };
function describe(expected: string): string {
  if (LITERAL.test(expected)) return unquote(expected);
  const prefix = /^=~"\^([A-Z]+-)"$/.exec(expected);
  if (prefix) return `${prefix[1]} で始まる ID`;
  if (expected.startsWith('=~"^(GOAL|')) return ANY_ID;
  const limit = /^(strings\.MaxRunes|list\.MaxItems)\((\d+)\)$/.exec(expected);
  if (limit) return `${limit[2]} ${limit[1] === "list.MaxItems" ? "件" : "文字"}以内`;
  if (expected.startsWith("[")) return "リスト";
  if (expected.startsWith("{")) return "{ } で囲んだ項目の並び";
  return types[expected] ?? `${expected} を満たす値`;
}
const ANY_ID = "書式に合う ID";

function readField(description: string, all: Place[]): Omit<FieldError, "path"> | undefined {
  const written = all.filter((place) => !isSchema(place));
  const found = { values: [] as string[], allowed: [] as string[], notes: [] as string[], places: written.map(({ text }) => text) };
  if (/^\d+ errors in empty disjunction/.test(description)) return; // The details follow in their own entries.
  if (description === "field not allowed") return { ...found, kind: "unknown" };
  if (description === "field is required but not present") return { ...found, kind: "missing" };
  if (description.startsWith("incomplete value ")) {
    return { ...found, kind: "missing", allowed: literals(description.slice("incomplete value ".length)) };
  }
  const conflict = CONFLICT.exec(description);
  if (conflict) {
    const sides = [conflict[1], conflict[2]];
    if (written.length === all.length) return { ...found, kind: "conflict", values: sides };
    const source = sourceAt(written[0]);
    const value = sides.filter((side) => source.startsWith(side)).sort((a, b) => b.length - a.length)[0]
      ?? sides[description.includes("(mismatched types ") ? 0 : 1];
    return { ...found, kind: "value", values: [value], allowed: [describe(sides[0] === value ? sides[1] : sides[0])] };
  }
  const invalid = INVALID.exec(description);
  if (invalid) return { ...found, kind: "value", values: [invalid[1]], allowed: [describe(invalid[2])] };
  if (/^incompatible list lengths \((?:0 and \d+|\d+ and 0)\)$/.test(description)) {
    return { ...found, kind: "value", values: ["[]"], allowed: ["1 件以上のリスト"] };
  }
  const value = SCALAR.exec(sourceAt(written[0]))?.[0];
  return description.includes("してください")
    ? { ...found, kind: "value", values: value ? [value] : [], notes: [description] }
    : { ...found, kind: "other", notes: [description] };
}

function merge(fields: FieldError[]): FieldError[] {
  const merged = new Map<string, FieldError>();
  for (const field of fields) {
    const key = JSON.stringify([field.path, field.kind]);
    const same = merged.get(key);
    if (!same) merged.set(key, { ...field });
    else for (const list of ["values", "allowed", "notes", "places"] as const) same[list] = [...new Set([...same[list], ...field[list]])];
  }
  const all = [...merged.values()];
  for (const field of all) {
    if (field.allowed.length > 1) field.allowed = field.allowed.filter((item) => item !== ANY_ID);
  }
  // A default of [] also reports the length of a list whose items are the real mistake.
  return all.filter(({ path, values }) => values[0] !== "[]" || !all.some((other) => other.path.startsWith(`${path}.`)));
}

/** cue vet の出力を、ID ごと（分からなければ場所ごと）の誤りにまとめる。 */
export function ledgerErrors(diagnostic: string): LedgerError[] {
  const groups = new Map<string, LedgerError & { raw: string[] }>();
  const blocks = diagnostic.split(/\n(?=\S)/);
  // jsonld は schema.cue が nodes から作る値なので、利用者が直すのは nodes の側。
  const written = blocks.filter((block) => !block.startsWith("jsonld."));
  for (const block of written.length ? written : blocks) {
    const [first, ...rest] = block.split("\n");
    const head = first.replace(/:+$/, "")
      // 条件（if）で使う項目が足りないときだけ、CUE は項目の名前を文の側に書く。
      .replace(/: required field missing: (\S+)$/, ".$1: field is required but not present");
    const all = places(rest);
    const located = PATH.exec(head);
    const node = located && NODE.exec(located[1]);
    const description = located ? located[2] : head;
    const section = node ? node[1] : located?.[1] ?? "";
    const id = node ? unquote(node[2]) : undefined;
    const key = id === undefined ? section || block : `id ${id}`;
    const group = groups.get(key) ?? { section, id, fields: [], raw: [] };
    groups.set(key, group);
    group.raw.push(description);
    const field = readField(description, all);
    if (!field) continue;
    // 足りない要素は after.0 のように番号で出るが、足りないのはリストの方。
    const path = (node ? node[3] ?? "" : "").replace(field.kind === "missing" ? /\.\d+$/ : /$^/, "");
    if (id !== undefined && !path && field.kind === "unknown") {
      group.fields.push({ ...field, path: section, kind: "value", values: [JSON.stringify(id)], allowed: ["書式に合う REQ- か SPEC- の ID"] });
    } else {
      group.fields.push({ ...field, path });
    }
  }
  return [...groups.values()].map(({ raw, ...group }) => ({
    ...group,
    fields: group.fields.length ? merge(group.fields)
      : [{ path: "", kind: "other", values: [], allowed: [], notes: [...new Set(raw)], places: [] }],
  }));
}
