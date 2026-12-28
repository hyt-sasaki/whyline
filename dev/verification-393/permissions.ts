// Pass a verified second Node.js binary, or --isolate to compare the same pinned Node across namespaces.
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
const testNamespace = newer === "--isolate";
assert.ok(testNamespace || (newer && isAbsolute(newer)), "Pass the absolute path to the comparison Node.js binary");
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

async function measure(binary: string, mode: "control" | "read" | "net" | "isolated") {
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
    const isolated = mode === "isolated";
    if (isolated) args.unshift("--user", "--net", binary);
    const before = { connections, requests };
    const { stdout, stderr } = await exec(isolated ? "/usr/bin/unshare" : binary, args, {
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
    const denied = binary === newer && mode === "read";
    const reached = !denied && !isolated;
    assert.equal(tcpCount, reached ? 3 : 0);
    assert.equal(httpCount, reached ? 2 : 0);
    if (reached) {
      assert.deepEqual([row.tcp, row.http, row.fetch], ["connected", "200", "ok"]);
    } else {
      const expected = isolated ? /^(ENETUNREACH|EHOSTUNREACH|ECONNREFUSED)$/ : /^ERR_ACCESS_DENIED$/;
      for (const error of [row.tcp, row.http, row.fetch]) assert.match(error, expected);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

try {
  if (!testNamespace) await measure(process.execPath, "control");
  await measure(process.execPath, "read");
  if (testNamespace) {
    await measure(process.execPath, "isolated");
  } else {
    await measure(newer, "control");
    await measure(newer, "read");
    await measure(newer, "net");
  }
} finally {
  server.close();
  server.closeAllConnections();
}
