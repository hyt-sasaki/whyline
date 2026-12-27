import { strict as assert } from "node:assert";
import { test } from "node:test";
import { applyAutolinks, configuredLinks, confirmMain, type Api } from "./autolinks-apply.ts";
import { idFormat } from "./id-format.ts";

const root = "repos/hyt-sasaki/whyline";
const endpoint = `${root}/autolinks`;
const req = {
  key_prefix: "REQ-", is_alphanumeric: true,
  url_template: "https://github.com/search?type=code&q=repo%3Ahyt-sasaki%2Fwhyline+%22REQ-<num>%22",
};
const dec = { ...req, key_prefix: "DEC-", url_template: "https://example.com/dec/<num>" };
const previous = { ...req, id: 7, is_alphanumeric: false };
const outside = { ...req, id: 8, key_prefix: "OTHER-" };

test("autolinks match #ID and search for each full ID in this repository", () => {
  for (const link of configuredLinks()) {
    assert.deepEqual(link, { ...req, key_prefix: link.key_prefix, url_template: req.url_template.replace("REQ-", link.key_prefix) });
  }
});

test("schema drift names the prefixes to add and remove, and the local command", () => {
  const config = Object.fromEntries(idFormat().prefixes.map((prefix) => [prefix, req.url_template]));
  assert.throws(() => configuredLinks({ ...config, "REQ-": "https://example.org/" }), /REQ-.*<num>/);
  delete config["GROUP-"];
  assert.throws(() => configuredLinks(config), /足す接頭辞（GROUP-）.*消す接頭辞（なし）.*mise run autolinks:apply/);
  config["OLD-"] = req.url_template;
  assert.throws(() => configuredLinks(config), /足す接頭辞（GROUP-）.*消す接頭辞（OLD-）.*mise run autolinks:apply/);
});

function stub(current = [previous, outside]) {
  const calls: Parameters<Api>[] = [];
  const lines: string[] = [];
  const api: Api = (...args) => {
    calls.push(args);
    if (args[0] === "GET") return current;
  };
  return { api, calls, lines, print: (line: string) => lines.push(line) };
}

test("preview only reads, and distinguishes replacements from unmanaged links", () => {
  const { api, calls, lines, print } = stub();
  applyAutolinks([req, dec], false, api, print, () => assert.fail("checked write access"));
  assert.deepEqual(calls, [["GET", endpoint]]);
  assert.match(lines.join("\n"), /管理外（残す） OTHER-.*\n- REQ-.*数字.*\n\+ REQ-.*英数字.*\n\+ DEC-.*\n.*--yes/);
});

test("--yes only replaces matching prefixes and adds missing ones, without resending IDs", () => {
  const old = { ...dec, id: 3, url_template: "https://example.org/old/<num>" };
  const { api, calls, print } = stub([previous, outside, old]);
  const group = { key_prefix: "GROUP-", url_template: "https://example.org/group/<num>", is_alphanumeric: true };
  let confirmed = false;
  applyAutolinks([req, dec, group], true, api, print, () => { confirmed = true; });
  assert.ok(confirmed);
  assert.deepEqual(calls, [
    ["GET", endpoint], ["GET", endpoint],
    ["DELETE", endpoint + "/7"], ["POST", endpoint, req],
    ["DELETE", endpoint + "/3"], ["POST", endpoint, dec],
    ["POST", endpoint, group],
  ]);
});

test("matching and unmanaged links alone never cause a write", () => {
  const { api, calls, print, lines } = stub([{ ...req, id: 7 }, outside]);
  applyAutolinks([req], true, api, print, () => assert.fail("nothing to apply"));
  assert.deepEqual(calls, [["GET", endpoint]]);
  assert.match(lines[0], /管理外.*OTHER-/);
});

test("ambiguous or changed remote state stops the first write", () => {
  for (const current of [[previous, previous], [previous, { ...outside, id: 7 }], [{ ...previous, id: -1 }]]) {
    const { api, calls, print } = stub(current);
    assert.throws(() => applyAutolinks([req], true, api, print, () => {}), /不正/);
    assert.deepEqual(calls, [["GET", endpoint]]);
  }
  const current = [previous];
  const { api, calls, print } = stub(current);
  assert.throws(() => applyAutolinks([req], true, api, print, () => current.push(outside)), /変わりました/);
  assert.deepEqual(calls, [["GET", endpoint], ["GET", endpoint]]);
});

test("only the unedited registry on the current GitHub main is eligible", () => {
  const sha = "a".repeat(40);
  const api: Api = (method, path) => {
    assert.deepEqual([method, path], ["GET", root + "/git/ref/heads/main"]);
    return { object: { sha } };
  };
  const confirm = (branch: string, head: string, status: string) => confirmMain(api, (command, ...args) => {
    if (command === "branch") return branch;
    if (command === "rev-parse") return head;
    assert.deepEqual([command, ...args], ["status", "--porcelain", "--", ".github/autolinks.json"]);
    return status;
  });
  assert.throws(() => confirm("feature", sha, ""), /main/);
  assert.throws(() => confirm("main", "b".repeat(40), ""), /main/);
  assert.throws(() => confirm("main", sha, " M .github/autolinks.json"), /未編集/);
  confirm("main", sha, "");
});
