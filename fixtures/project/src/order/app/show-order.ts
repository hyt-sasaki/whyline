import { describe, type Order } from "../domain/order.ts";

export type OrderStore = { find(id: string): Promise<Order | undefined> };

// 分岐は 1 つで、複雑さは上限の 2。
export async function showOrder(store: OrderStore, id: string): Promise<string> {
  const order = await store.find(id);
  return order ? describe(order) : "見つかりません";
}
