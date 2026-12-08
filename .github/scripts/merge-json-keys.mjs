// Git merge driver for the generated translation catalogs
// (apps/*/src/i18n/translations/*.json). Upstream and the feature branch both
// append new keys at the end of these files, so a line merge conflicts on
// nearly every rebase. This merges key by key instead, keeps each entry's text
// as formatted, and still fails when one key changed differently on both sides.
// Usage (git config merge.<name>.driver): node merge-json-keys.mjs %O %A %B
import { readFileSync, writeFileSync } from "node:fs";

const ENTRY_START = /^ {2}("(?:[^"\\]|\\.)*"):/;

// The catalogs are one top-level object with one entry per line, or several
// lines for a long array. Each entry keeps its own text.
function readEntries(path) {
  const entries = new Map();
  const lines = readFileSync(path, "utf8").replace(/\r\n/g, "\n").trimEnd().split("\n");
  if (lines.length < 2 || lines[0] !== "{" || lines.at(-1) !== "}") {
    if (lines.join("").trim() === "") return entries;
    throw new Error(`${path} is not a one-object catalog`);
  }
  let key;
  for (const line of lines.slice(1, -1)) {
    const start = ENTRY_START.exec(line);
    if (start) {
      key = JSON.parse(start[1]);
      entries.set(key, [line]);
    } else if (key !== undefined) {
      entries.get(key).push(line);
    } else {
      throw new Error(`${path}: unexpected line ${line}`);
    }
  }
  const parsed = new Map();
  for (const [k, raw] of entries) {
    const text = raw.join("\n").replace(/,$/, "");
    parsed.set(k, { text, value: JSON.stringify(JSON.parse(`{${text}}`)[k]) });
  }
  return parsed;
}

const [basePath, oursPath, theirsPath] = process.argv.slice(2);
const [base, ours, theirs] = [basePath, oursPath, theirsPath].map(readEntries);

const merged = [];
const conflicts = [];
for (const key of new Set([...ours.keys(), ...theirs.keys()])) {
  const [o, a, b] = [base.get(key), ours.get(key), theirs.get(key)];
  const same = (x, y) => x?.value === y?.value;
  const pick = same(a, b) || same(b, o) ? a : same(a, o) ? b : (conflicts.push(key), a);
  if (pick !== undefined) merged.push(pick.text);
}

if (conflicts.length > 0) {
  console.error(`${oursPath}: both sides changed ${conflicts.join(", ")}`);
  process.exit(1);
}
writeFileSync(oursPath, `{\n${merged.join(",\n")}\n}\n`);
