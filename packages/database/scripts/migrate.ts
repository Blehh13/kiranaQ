import { connect } from "../src";
const url = process.env.DATABASE_URL;
const c = await connect(url ? { url } : { dataDir: "../../.data/pg" });
const done = await c.migrate();
console.log(`${c.driver}: ${done.length ? `applied ${done.join(", ")}` : "already up to date"}`);
await c.close();
