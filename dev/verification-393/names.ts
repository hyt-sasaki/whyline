// Stand-in for a separate extraction command, with a second, unrelated graph.
import assert from "node:assert/strict";

const order = [
  { from: "draft", to: "placed" },
  { from: "placed", to: "paid" },
  { from: "placed", to: "cancelled" },
  { from: "cancelled", to: "open" },
];
const queue = [{ from: "queued", to: "sent" }];
const payment = { variants: { card: {}, bank: {} } };
const which = process.argv[2];
assert.ok(which === "order" || which === "queue" || which === "empty" || which === "payment");
const edges = which === "order" ? order : which === "queue" ? queue : [];
const names = new Set(which === "payment" ? Object.keys(payment.variants) : edges.flatMap(edge => [edge.from, edge.to]));
console.log(JSON.stringify([...names].sort()));
