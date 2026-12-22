import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../src/locales/", import.meta.url);

const flatten = (value, prefix = "") =>
  Object.entries(value).flatMap(([key, v]) =>
    v && typeof v === "object" ? flatten(v, `${prefix}${key}.`) : [[prefix + key, String(v)]],
  );
const load = (file) => new Map(flatten(JSON.parse(readFileSync(new URL(file, dir), "utf8"))));
const placeholders = (text) => new Set(text.match(/\{\{?\w+\}?\}/g) ?? []);

const english = load("en.json");
let failed = false;

for (const file of readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "en.json")) {
  const path = `src/locales/${file}`;
  const error = (message) => {
    failed = true;
    console.log(`::error file=${path}::${message}`);
  };

  let locale;
  try {
    locale = load(file);
  } catch (e) {
    error(e.message);
    continue;
  }

  const missing = [...english.keys()].filter((key) => !locale.has(key));
  if (missing.length) console.log(`::warning file=${path}::${missing.length} missing: ${missing.join(", ")}`);

  for (const [key, text] of locale) {
    if (!english.has(key)) {
      error(`${key} is not in en.json`);
      continue;
    }
    const known = placeholders(english.get(key));
    for (const p of placeholders(text)) if (!known.has(p)) error(`${key} uses ${p}, which en.json does not`);
  }
  console.log(`${file}: ${english.size - missing.length} of ${english.size}`);
}

process.exit(failed ? 1 : 0);
