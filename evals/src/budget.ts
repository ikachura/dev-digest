/**
 * What the OpenRouter key has spent. Free call, never prints the key.
 *
 *   pnpm eval:budget                                     # total usage of the key
 *   pnpm eval:budget --since 1.23 --limit 6 --reserve 0.5  # exit 1 if spent + reserve passes the limit
 */

import { openRouterKey } from "./runtime/env.js";

const arg = (name: string): number | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const n = Number(process.argv[i + 1]);
  if (!Number.isFinite(n)) throw new Error(`--${name} needs a number`);
  return n;
};

const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { authorization: `Bearer ${openRouterKey()}` } });
if (!res.ok) throw new Error(`OpenRouter answered ${res.status}`);
const usage = ((await res.json()) as { data: { usage: number } }).data.usage;
console.log(`usage of the key: $${usage.toFixed(4)}`);

const since = arg("since");
const limit = arg("limit");
if (since === undefined && (limit !== undefined || arg("reserve") !== undefined)) throw new Error("--limit and --reserve need --since");
if (since !== undefined) {
  const spent = usage - since;
  const reserve = arg("reserve") ?? 0;
  console.log(`spent since the start: $${spent.toFixed(4)}${limit !== undefined ? ` of $${limit} (reserve $${reserve})` : ""}`);
  if (limit !== undefined && spent + reserve > limit) {
    console.error("the next batch could pass the limit — do not start it");
    process.exit(1);
  }
}
