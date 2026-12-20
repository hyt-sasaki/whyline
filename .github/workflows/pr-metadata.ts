import { artifactsStatus, neededArtifacts } from "./artifacts-needed.ts";

export type PullSnapshot = {
  head: string;
  base: string;
  body: string;
  open: boolean;
  changedFileCount: number;
};

type Status = ReturnType<typeof artifactsStatus>;

type Source = {
  readPull(): Promise<PullSnapshot>;
  readFiles(): Promise<{ filename: string; previous_filename?: string }[]>;
  readArtifacts(head: string): Promise<unknown>;
  publish(head: string, status: Status): Promise<void>;
};

export async function publishArtifactsStatus(source: Source): Promise<void> {
  const pr = await source.readPull();
  if (!pr.open) return;

  let result: Status;
  try {
    const files = await source.readFiles();
    if (files.length !== pr.changedFileCount) throw new Error("PR の変更ファイルをすべて取得できません。");
    const paths = files.flatMap(({ filename, previous_filename }) =>
      previous_filename ? [filename, previous_filename] : [filename]);
    const required = neededArtifacts(paths, pr.body);
    result = artifactsStatus(required, pr.head, required.length ? await source.readArtifacts(pr.head) : []);
  } catch {
    result = {
      state: "pending",
      description: "PR の差分または Artifacts を読めません。実行ログを確認してください。",
    };
  }

  const latest = await source.readPull();
  if (latest.open && latest.head === pr.head && latest.base === pr.base && latest.body === pr.body) {
    await source.publish(pr.head, result);
    if (result.state === "pending" && result.description.startsWith("PR の差分")) {
      throw new Error(result.description);
    }
  }
}
