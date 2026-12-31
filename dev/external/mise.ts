import { homedir } from "node:os";
import { join } from "node:path";

const { MISE_DATA_DIR, XDG_DATA_HOME, MISE_INSTALLS_DIR } = process.env;
const data = MISE_DATA_DIR ?? join(XDG_DATA_HOME ?? join(homedir(), ".local/share"), "mise");

// mise は HOME の下でツールと信頼の記録を探す。HOME を変えて動かすコピーに、手元に入れたツールを使わせ、そのコピーだけを信頼させる。
// MISE_DATA_DIR ごと渡すと、テストの中の mise が手元の shims に書き込む。
export const localMise = (cwd: string) => ({
  MISE_DATA_DIR: undefined,
  MISE_INSTALLS_DIR: MISE_INSTALLS_DIR ?? join(data, "installs"),
  MISE_TRUSTED_CONFIG_PATHS: cwd,
});
