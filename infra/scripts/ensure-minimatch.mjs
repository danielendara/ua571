import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";

const PINNED = "11.0.10";
const hoisted = "node_modules/minimatch";
const nested = "node_modules/aws-cdk-lib/node_modules/minimatch";

if (!existsSync(hoisted)) {
  process.exit(0);
}

let nestedVersion;
try {
  nestedVersion = JSON.parse(readFileSync(`${nested}/package.json`, "utf8")).version;
} catch {
  nestedVersion = undefined;
}

if (nestedVersion === PINNED) {
  process.exit(0);
}

rmSync(nested, { recursive: true, force: true });
cpSync(hoisted, nested, { recursive: true });