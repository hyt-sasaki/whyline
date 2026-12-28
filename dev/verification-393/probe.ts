// Copied to a fresh src/order/domain/index.ts before import by permissions.ts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { connect } from "node:net";
import { basename } from "node:path";

async function attempt(action: () => string | Promise<string>) {
  try {
    return await action();
  } catch (error) {
    const failure = (error instanceof Error && error.cause) || error;
    if (!(failure instanceof Error) || !("code" in failure)) throw error;
    return String(failure.code) + ("permission" in failure ? "/" + String(failure.permission) : "");
  }
}

export async function probe(port: number) {
  assert.match(basename(process.cwd()), /^whyline-393-access-[a-zA-Z0-9]+$/);
  assert.equal(Object.keys(process.env).length, 0);
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const host = "127.0.0.1";
  const url = "http://" + host + ":" + port + "/";
  const read = readFileSync("input.txt", "utf8");
  const write = await attempt(() => {
    writeFileSync("output.txt", "scratch", { flag: "wx" });
    return "created";
  });
  const child = await attempt(() => execFileSync(process.execPath, ["-p", "6*7"], {
    env: {}, encoding: "utf8", timeout: 3000,
  }).trim());
  const tcp = await attempt(() => new Promise<string>((resolve, reject) => {
    const socket = connect({ host, port }, () => { socket.end(); resolve("connected"); });
    socket.on("error", reject);
  }));
  const http = await attempt(() => new Promise<string>((resolve, reject) => {
    get(url, { agent: false }, response => {
      response.resume();
      response.on("end", () => resolve(String(response.statusCode)));
      response.on("error", reject);
    }).on("error", reject);
  }));
  const web = await attempt(async () => {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(3000) });
    return await response.text();
  });
  return { node: process.version, read, write, child, tcp, http, fetch: web };
}
