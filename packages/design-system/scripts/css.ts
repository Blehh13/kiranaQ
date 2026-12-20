import { writeFileSync } from "node:fs";
import { css } from "../src/index";
writeFileSync(new URL("../src/tokens.css", import.meta.url), css());
