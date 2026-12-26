import { readFile } from "node:fs/promises";
import { fileStore, showOrder } from "../../order/index.ts";
import { title } from "../title.ts";

// notes は domain フォルダーを持たない。フレームワークが決めた app/ という名前でも、3 層の規則は当たらない。
export async function page(path: string, id?: string): Promise<string> {
  if (id) return showOrder(fileStore(path), id);
  const text = await readFile(path, "utf8");
  if (!text) return title("空");
  return title(text);
}
