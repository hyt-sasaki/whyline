// 「要点」の図のうち、whyline だけの段。ほかの段と図の形は、配るスキルが決める。
import { group, level, named, type Change, type EntryDiff, type Level } from "../../../apm/.apm/skills/whyline-explainer/scripts/public.ts";

/** delivered は、利用者に渡すファイルと、変えた行数を添えた文。 */
export function interfaceLevel(diff: EntryDiff, keys: string[], delivered: Map<string, string>, changes: Map<string, Change>): Level {
  const commands = keys.filter(key => key.startsWith("コマンド ")).length;
  const files = (test: (change: Change) => boolean) => [...delivered].filter(([path]) => test(changes.get(path)!)).map(([, text]) => text);
  const title = "利用者に渡す文、ひな型、ルール、設定";
  return level(`コマンド ${commands}、タスクと設定の項目 ${keys.length - commands}`, {
    gone: [...group("コマンド、タスク、設定の項目", named(diff.removed)), ...group(title, files(({ after }) => after === undefined))],
    changed: [...group("コマンド、タスク、設定の項目", named(diff.changed)), ...group(title, files(({ before, after }) => before !== undefined && after !== undefined))],
    added: [...group("コマンド、タスク、設定の項目", named(diff.added)), ...group(title, files(({ before }) => before === undefined))],
  }, [...delivered.keys()], []);
}

/** 何が変わるかは差分を読んで描くので、関数と型の数だけを出す。 */
export function behaviorLevel(diff: EntryDiff, total: number): Level {
  const count = (entries: { name: string }[]) => entries.length ? [`src/ の関数と型：${entries.length} 件`] : [];
  const names = named([...diff.removed, ...diff.changed, ...diff.added]);
  if (!names.length) return level(`関数と型 ${total}`, { gone: [], changed: [], added: [] }, [], []);
  return { columns: { gone: count(diff.removed), changed: count(diff.changed), added: count(diff.added) }, shown: names.map(name => name.split(" の ")[0]), unread: [] };
}
