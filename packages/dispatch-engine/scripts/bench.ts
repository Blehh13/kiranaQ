import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { runBenchmark } from "../src";

const lanes = Number(process.argv[2] ?? 50);
const out = ([[4, 2, 4, false], [15, 5, 6, false], [30, 8, 6, false], [15, 5, 6, true]] as const).map(([orders, riders, shops, scarce]) => {
  const b = runBenchmark({ orders, riders, shops, scarce, lanes, firstSeed: 1000 });
  console.log(`\n${b.orders} orders, ${b.riders} riders, ${b.shops} shops${b.scarce ? ", scarce stock" : ""}: ${b.variablesMedian} trips, listing ${b.tripGenMsP50.toFixed(0)} ms`);
  console.table(Object.fromEntries(b.rows.map(({ strategy, ...r }) => [strategy, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, +v.toFixed(2)]))])));
  console.table(Object.fromEntries(b.rush.map(({ mode, ...r }) => [mode, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, +v.toFixed(1)]))])));
  return b;
});
writeFileSync(new URL("../benchmark.json", import.meta.url), JSON.stringify({ measuredAt: new Date().toISOString(), cpu: cpus()[0]?.model.trim(), runtime: `node ${process.version}`, results: out }, null, 1));
