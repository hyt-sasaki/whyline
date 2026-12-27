import type { Money } from "./money.ts";

export type Order =
  | { state: "draft"; total: Money }
  | { state: "paid"; total: Money; paidAt: string }
  | { state: "cancelled"; reason: string };

// 分岐が 3 つある。業務の分岐は domain に書くので、複雑さの上限に当たらない。
export function describe(order: Order): string {
  switch (order.state) {
    case "draft": return "下書き";
    case "paid": return `支払い済み ${order.paidAt}`;
    case "cancelled": return `取り消し ${order.reason}`;
  }
}
