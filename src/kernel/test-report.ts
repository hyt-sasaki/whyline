type Outcome = { name: string; result: "pass" | "fail" | "error" | "skip" | "todo"; detail?: string };

export type TestReport = Outcome | { file: string };
