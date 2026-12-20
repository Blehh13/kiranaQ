import { writeFileSync } from "node:fs";
import { contract, type Endpoint } from "../src";
const groups = new Map<string, Endpoint[]>();
for (const e of Object.values(contract) as Endpoint[]) { const g = e.path.split("/")[1]!; groups.set(g, [...(groups.get(g) ?? []), e]); }
const who = (a: Endpoint["auth"]) => (a === false ? "public" : a === true ? "signed in" : a.join(", "));
let md = `# API\n\nGenerated from \`packages/api-client/src/contract.ts\` by \`pnpm docs:api\`. Do not edit by hand.\n\nAll paths are under \`/api\`. Send JSON. The web app authenticates with an httpOnly cookie; the mobile app sends \`Authorization: Bearer <token>\`. Errors look like \`{"error":{"code","message","details"}}\`. Money is integer paise, quantities are thousandths of a unit and times are ISO 8601 UTC.\n\nEndpoints marked *idempotent* accept an \`Idempotency-Key\` header. The live event stream is \`GET /api/events?laneId=…\` (Server-Sent Events).\n`;
for (const [g, es] of groups) { md += `\n## ${g}\n\n| Request | Who | What |\n|---|---|---|\n`; for (const e of es) md += `| \`${e.method} ${e.path}\` | ${who(e.auth)} | ${e.summary}${e.idempotent ? " *(idempotent)*" : ""}${e.rate ? ` *(${e.rate}/min)*` : ""} |\n`; }
writeFileSync(new URL("../../../docs/API.md", import.meta.url), md);
console.log(`${Object.keys(contract).length} endpoints documented`);
