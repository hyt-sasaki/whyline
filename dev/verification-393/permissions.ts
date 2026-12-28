// Argument: absolute path to the second, already verified Node.js binary.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
assert.equal(process.version, "v24.23.0");
const newer = process.argv[2];
assert.ok(newer && isAbsolute(newer), "Pass the absolute path to the comparison Node.js binary");
let connections = 0;
let requests = 0;
const server = createServer((req, res) => {
  assert.equal(req.socket.remoteAddress, "127.0.0.1");
  requests++;
  res.writeHead(200, { Connection: "close" }).end("ok");
});
server.on("connection", () => { connections++; });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address !== "string");
const port = String(address.port);

async function measure(binary: string, mode: "control" | "read" | "net") {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-393-access-"));
  try {
    const domain = join(cwd, "src/order/domain");
    mkdirSync(domain, { recursive: true });
    copyFileSync(join(import.meta.dirname, "probe.ts"), join(domain, "index.ts"));
    writeFileSync(join(cwd, "input.txt"), "read-ok");
    writeFileSync(join(cwd, "read.mjs"),
      'import { probe } from "./src/order/domain/index.ts";\n' +
      'console.log(JSON.stringify(await probe(Number(process.argv[2]))));\n');
    const args = mode === "control" ? [] : ["--permission", "--allow-fs-read=" + cwd];
    if (mode === "net") args.push("--allow-net");
    args.push("read.mjs", port);
    const before = { connections, requests };
    const { stdout, stderr } = await exec(binary, args, {
      cwd, env: {}, timeout: 10_000, encoding: "utf8",
    });
    if (mode === "net") {
      const warning = stderr.replace(/^\(node:\d+\) /, "");
      assert.equal(warning, "ExperimentalWarning: The flag --allow-net is under experimental phase.\n" +
        "(Use `node --trace-warnings ...` to show where the warning was created)\n");
      console.log(warning.trim());
    } else {
      assert.equal(stderr, "");
    }
    const row = JSON.parse(stdout);
    const created = existsSync(join(cwd, "output.txt"));
    const tcpCount = connections - before.connections;
    const httpCount = requests - before.requests;
    console.log(mode, stdout.trim(), "file=" + created, "connections=" + tcpCount, "requests=" + httpCount);
    assert.equal(row.node, binary === process.execPath ? process.version : "v26.15.1");
    assert.equal(row.read, "read-ok");
    const control = mode === "control";
    assert.equal(created, control);
    if (created) assert.equal(readFileSync(join(cwd, "output.txt"), "utf8"), "scratch");
    assert.equal(row.write, control ? "created" : "ERR_ACCESS_DENIED/FileSystemWrite");
    assert.equal(row.child, control ? "42" : "ERR_ACCESS_DENIED/ChildProcess");
    const reached = binary === process.execPath || mode !== "read";
    assert.equal(tcpCount, reached ? 3 : 0);
    assert.equal(httpCount, reached ? 2 : 0);
    if (reached) {
      assert.deepEqual([row.tcp, row.http, row.fetch], ["connected", "200", "ok"]);
    } else {
      for (const error of [row.tcp, row.http, row.fetch]) assert.equal(error, "ERR_ACCESS_DENIED");
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

try {
  for (const binary of [process.execPath, newer]) {
    await measure(binary, "control");
    await measure(binary, "read");
  }
  await measure(newer, "net");
} finally {
  server.close();
  server.closeAllConnections();
}
