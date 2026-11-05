// Fails (exit 1) when a Hindi or Telugu locale file is missing a key that
// English has, has a key English lacks, has an empty value, or drops an
// {{interpolation}} placeholder. Plural keys (_one/_other…) are compared by
// their base key, since languages use different plural categories.
// Usage: node scripts/check-locales.mjs [localesDir]
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = process.argv[2] || join(here, "..", "src", "locales");
const LANGUAGES = ["hi", "te"];
const PLURAL = /_(zero|one|two|few|many|other)$/;

const flatten = (object, prefix = "", out = {}) => {
    for (const [key, value] of Object.entries(object)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (value && typeof value === "object") flatten(value, path, out);
        else out[path] = value;
    }
    return out;
};

const baseKeys = (flat) => {
    const map = new Map();
    for (const [key, value] of Object.entries(flat)) {
        const base = key.replace(PLURAL, "");
        if (!map.has(base)) map.set(base, []);
        map.get(base).push(String(value));
    }
    return map;
};

const placeholders = (values) =>
    new Set(values.flatMap((value) => [...value.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((m) => m[1])));

const load = (file) => JSON.parse(readFileSync(file, "utf8"));

const problems = [];
const namespaces = readdirSync(join(root, "en")).filter((file) => file.endsWith(".json"));
let keyCount = 0;

for (const file of namespaces) {
    const english = baseKeys(flatten(load(join(root, "en", file))));
    keyCount += english.size;

    for (const language of LANGUAGES) {
        const path = join(root, language, file);
        if (!existsSync(path)) {
            problems.push(`${language}/${file}: file missing`);
            continue;
        }

        const other = baseKeys(flatten(load(path)));

        for (const [key, values] of english) {
            const translated = other.get(key);
            if (!translated) {
                problems.push(`${language}/${file}: missing "${key}"`);
                continue;
            }
            if (translated.some((value) => !value.trim())) {
                problems.push(`${language}/${file}: empty "${key}"`);
            }
            const expected = placeholders(values);
            const actual = placeholders(translated);
            for (const name of expected) {
                if (!actual.has(name)) problems.push(`${language}/${file}: "${key}" lost {{${name}}}`);
            }
        }

        for (const key of other.keys()) {
            if (!english.has(key)) problems.push(`${language}/${file}: extra "${key}" not in en`);
        }
    }
}

for (const language of LANGUAGES) {
    for (const file of readdirSync(join(root, language)).filter((f) => f.endsWith(".json"))) {
        if (!namespaces.includes(file)) problems.push(`${language}/${file}: namespace not in en`);
    }
}

if (problems.length) {
    console.error(`Locale check failed (${problems.length} problem(s)):`);
    problems.slice(0, 200).forEach((problem) => console.error(`  - ${problem}`));
    process.exit(1);
}

console.log(`Locales OK: ${namespaces.length} namespaces, ${keyCount} keys, languages en/${LANGUAGES.join("/")}.`);
