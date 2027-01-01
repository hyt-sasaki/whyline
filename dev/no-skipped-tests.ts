import type { TestEvent } from "node:test/reporters";
import type { TestReport } from "../src/kernel/test-report.ts";
import testReport from "../src/tools/test.ts";

// node --test は、飛ばしたテストがあっても終了コード 0 で終わる。見分け方は whyline test と同じにする。
export default async function* noSkippedTests(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const line of testReport(events)) {
    const report = JSON.parse(line) as TestReport;
    if (!("result" in report) || report.result !== "skip" && report.result !== "todo") continue;
    process.exitCode = 1;
    yield `テスト「${report.name}」が ${report.result} になっています。${report.result} を外し、テストが動くように直してください。\n`;
  }
}
