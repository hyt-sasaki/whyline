type Outcome = { name: string; result: "pass" | "fail" | "error" | "skip" | "todo"; detail?: string };

/** file は、最後まで動いたテストのファイル。tests は、その中で結果が出たテストの数（SPEC-rjm1）。 */
export type TestReport = Outcome | { file: string; tests: number };
