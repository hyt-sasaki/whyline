import { readFile } from "node:fs/promises";
import type { OrderStore } from "../app/show-order.ts";
import type { Order } from "../domain/order.ts";

export function fileStore(path: string): OrderStore {
  return {
    async find(id) {
      const orders = JSON.parse(await readFile(path, "utf8")) as Record<string, Order>;
      return orders[id];
    },
  };
}
