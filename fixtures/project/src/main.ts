import { page } from "./notes/index.ts";

console.log(await page("orders.json", process.argv[2]));
