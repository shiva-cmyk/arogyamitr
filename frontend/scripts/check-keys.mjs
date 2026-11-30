// Fails (exit 1) when code uses a literal i18n key (t("..."), i18n.t("..."),
// i18nKey="...", labelKey: "...") that does not exist in the English
// catalogue. Dynamic keys (template literals) are not checked.
// Usage: node scripts/check-keys.mjs [srcDir]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const loc = path.join(src, "locales", "en");

const catalogue = {};
for (const file of fs.readdirSync(loc)) {
    if (file.endsWith(".json")) {
        catalogue[file.replace(".json", "")] = JSON.parse(fs.readFileSync(path.join(loc, file), "utf8"));
    }
}

const lookup = (ns, key) => key.split(".").reduce((node, part) => node?.[part], catalogue[ns]);

const has = (ns, key) => {
    if (lookup(ns, key) !== undefined) return true;
    // Plural keys live as key_one / key_other.
    const parts = key.split(".");
    const last = parts.pop();
    const parent = parts.length ? lookup(ns, parts.join(".")) : catalogue[ns];
    return Boolean(parent) && Object.keys(parent).some((k) => k.startsWith(`${last}_`));
};

const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
            ? entry.name === "locales"
                ? []
                : walk(path.join(dir, entry.name))
            : [path.join(dir, entry.name)]
    );

const missing = [];
let count = 0;
const pattern = /(?:\bt\(\s*|i18nKey=\{?\s*|labelKey:\s*|i18n\.t\(\s*)["'`]([\w:.-]+)["'`]/g;

for (const file of walk(src).filter((f) => /\.(jsx?|mjs)$/.test(f))) {
    const text = fs.readFileSync(file, "utf8");
    const defaultNs = text.match(/useTranslation\(\s*["'](\w+)["']/)?.[1] || "common";
    let match;

    while ((match = pattern.exec(text))) {
        let key = match[1];
        let ns = defaultNs;

        if (key.includes(":")) {
            [ns, key] = key.split(":");
        } else if (match[0].includes("i18n.t(")) {
            ns = text.slice(match.index, match.index + 200).match(/ns:\s*["'](\w+)["']/)?.[1] || "common";
        }

        if (!catalogue[ns] || key.endsWith(".")) continue;
        count++;
        // fallbackNS is common, so a key may also resolve there.
        if (!has(ns, key) && !has("common", key)) missing.push(`${path.relative(src, file)}: ${ns}:${key}`);
    }
}

if (missing.length) {
    console.error(`Unknown i18n keys (${missing.length}):\n${missing.join("\n")}`);
    process.exit(1);
}

console.log(`Keys OK: ${count} literal keys used in code all exist in en.`);
