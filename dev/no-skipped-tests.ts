import type { TestEvent } from "node:test/reporters";

// node --test は、飛ばしたテストがあっても終了コード 0 で終わる。
export default async function* noSkippedTests(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const { type, data } of events) {
    if (type !== "test:pass" && type !== "test:fail") continue;
    // 理由を書かずに飛ばすと、空の文字列になることがある。
    const mark = data.skip !== undefined ? "skip" : data.todo !== undefined ? "todo" : undefined;
    if (!mark) continue;
    process.exitCode = 1;
    yield `テスト「${data.name}」が ${mark} になっています。${mark} を外し、テストが動くように直してください。\n`;
  }
}
