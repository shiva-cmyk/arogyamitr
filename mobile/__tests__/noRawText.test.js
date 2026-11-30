// Guards against untranslated UI text: fails on JSX text with letters, and
// on string literals in user-visible props (accessibilityLabel, placeholder,
// title, ...), in screen options and in Alert.alert(...) calls, in
// src/app/** and src/components/**. Brand names, units, numbers and
// language names are allowed.
const fs = require("fs");
const path = require("path");
const { parse } = require("@babel/parser");

const ROOT = path.join(__dirname, "..", "src");
const SCAN_DIRS = [path.join(ROOT, "app"), path.join(ROOT, "components")];

// Props and option keys whose string values are shown or read aloud.
const TEXT_PROPS = new Set([
    "accessibilityLabel",
    "accessibilityHint",
    "accessibilityValue",
    "placeholder",
    "title",
    "label",
    "hint",
    "headerTitle",
    "tabBarLabel",
    "tabBarAccessibilityLabel",
    "text",
    "message",
]);

// Text that may appear untranslated.
const ALLOWED = [
    "Arogya Mitra",
    "Health Connect",
    "Apple Health",
    "English",
    "हिन्दी",
    "తెలుగు",
    "SOS",
    "108",
    "112",
    "BP",
    "SpO₂",
    "SpO2",
    "HRV",
    "OTP",
    "bpm",
    "mmHg",
    "mg/dL",
    "kg",
    "km",
    "°C",
    "%",
    "—",
];

const hasUntranslatedWords = (text) => {
    let rest = String(text);
    ALLOWED.forEach((token) => {
        rest = rest.split(token).join(" ");
    });
    return /\p{L}/u.test(rest);
};

const walkFiles = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walkFiles(full);
        return /\.(js|jsx)$/.test(entry.name) ? [full] : [];
    });

const visit = (node, callback, parent = null) => {
    if (!node || typeof node.type !== "string") return;
    callback(node, parent);
    Object.keys(node).forEach((key) => {
        if (key === "loc" || key === "start" || key === "end" || key === "extra") return;
        const value = node[key];
        if (Array.isArray(value)) value.forEach((child) => visit(child, callback, node));
        else if (value && typeof value.type === "string") visit(value, callback, node);
    });
};

// Literal strings (and the static parts of template literals) in an expression.
const literalTexts = (node) => {
    if (!node) return [];
    switch (node.type) {
        case "StringLiteral":
            return [node.value];
        case "TemplateLiteral":
            return node.quasis.map((quasi) => quasi.value.cooked);
        case "JSXExpressionContainer":
            return literalTexts(node.expression);
        case "ConditionalExpression":
            return [...literalTexts(node.consequent), ...literalTexts(node.alternate)];
        case "LogicalExpression":
            return [...literalTexts(node.left), ...literalTexts(node.right)];
        case "BinaryExpression":
            return node.operator === "+" ? [...literalTexts(node.left), ...literalTexts(node.right)] : [];
        default:
            return [];
    }
};

const keyName = (key) => (key?.type === "Identifier" ? key.name : key?.type === "StringLiteral" ? key.value : null);

const findRawText = (source, file) => {
    const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
    const problems = [];
    const report = (node, text, where) =>
        problems.push(`${path.relative(ROOT, file)}:${node.loc.start.line} ${where}: ${JSON.stringify(text.trim())}`);

    visit(ast.program, (node) => {
        if (node.type === "JSXText" && hasUntranslatedWords(node.value)) {
            report(node, node.value, "JSX text");
        }
        if (node.type === "JSXExpressionContainer" && node.expression?.type === "StringLiteral") {
            // {"text"} as a child.
            if (hasUntranslatedWords(node.expression.value)) report(node, node.expression.value, "JSX string child");
        }
        if (node.type === "JSXAttribute" && TEXT_PROPS.has(node.name?.name)) {
            literalTexts(node.value)
                .filter(hasUntranslatedWords)
                .forEach((text) => report(node, text, `prop ${node.name.name}`));
        }
        // Screen options, Alert buttons and similar objects: { title: "..." }.
        if (node.type === "ObjectProperty" && TEXT_PROPS.has(keyName(node.key))) {
            literalTexts(node.value)
                .filter(hasUntranslatedWords)
                .forEach((text) => report(node, text, `option ${keyName(node.key)}`));
        }
        // Alert.alert("Title", "Body").
        if (
            node.type === "CallExpression" &&
            node.callee?.type === "MemberExpression" &&
            node.callee.object?.name === "Alert" &&
            node.callee.property?.name === "alert"
        ) {
            node.arguments
                .slice(0, 2)
                .flatMap(literalTexts)
                .filter(hasUntranslatedWords)
                .forEach((text) => report(node, text, "Alert.alert"));
        }
    });

    return problems;
};

describe("no untranslated UI text", () => {
    const files = SCAN_DIRS.flatMap(walkFiles);

    it("finds the screens and components", () => {
        expect(files.some((file) => file.endsWith(path.join("(tabs)", "sos.js")))).toBe(true);
        expect(files.some((file) => file.endsWith("CallButtons.js"))).toBe(true);
    });

    it.each(files.map((file) => [path.relative(ROOT, file), file]))("%s", (_name, file) => {
        expect(findRawText(fs.readFileSync(file, "utf8"), file)).toEqual([]);
    });

    it("catches raw text (self-test)", () => {
        const sample = `
            import { Alert, Text, TextInput } from "react-native";
            export const A = () => (
                <>
                    <Text>Hello there</Text>
                    <Text>{"Plain string"}</Text>
                    <TextInput placeholder="Type here" accessibilityLabel={busy ? "Busy" : t("ok")} />
                    <Button title={\`Open \${name}\`} />
                    <Text>SOS · 108 / 112 · 120 mmHg</Text>
                    <Text>English / हिन्दी / తెలుగు</Text>
                </>
            );
            const options = { title: "Appointments", headerTitle: t("x") };
            Alert.alert("Couldn't cancel", error.message);
        `;
        const problems = findRawText(sample, path.join(ROOT, "sample.js"));
        // Hello there, Plain string, Type here, Busy, Open ..., Appointments, Couldn't cancel.
        expect(problems).toHaveLength(7);
        expect(problems.join("\n")).not.toMatch(/mmHg|हिन्दी/);
    });
});
