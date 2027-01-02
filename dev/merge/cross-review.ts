// cross-review.yml は、文を PR から、コードを main から読む。新しいパスは main に入るまで使えないので、workflow のパスを直すまで残す（#684 の作業 3）。
export * from "../tasks/auto-merge/cross-review.ts";
