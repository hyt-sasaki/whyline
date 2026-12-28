import { exportCue } from "../external/cue.ts";

export const tableFile = "ledger/entries.cue";
export const tableField = "capabilityMap";
type Table = {
  entries: { name: string; type: string }[];
  conditions: string[];
  places: { id: string; entry: string; condition: string }[];
};

// ページを作るコミットの表を一度だけ読み、状態の判定と地図の描画に使う。
export function readAssignments() {
  const { entries, conditions, places } = JSON.parse(exportCue([tableFile, "-e", tableField])) as Table;
  return {
    entries: new Map(entries.map(e => [e.name, e.type])),
    conditions,
    places: new Map(places.map(p => [p.id, p])),
  };
}

export type Assignments = ReturnType<typeof readAssignments>;
