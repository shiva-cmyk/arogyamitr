// ESLint rule: user-visible text in JSX must come from t() so it can be
// translated. Flags
//   - JSX text children that contain letters,
//   - string literals in user-facing JSX attributes (aria-label, title,
//     placeholder, label, description…),
//   - string literals in JSX expression containers ({"Save"}),
//   - string literals assigned to user-facing object keys ({ label: "Home" }),
//   - window.confirm / alert / prompt with a literal message.
// Brand names, units, numbers and punctuation are allowed.

const LETTER = /[A-Za-z]|\p{Script=Devanagari}|\p{Script=Telugu}/u;

// Text that is the same in every language.
const ALLOWED = new Set([
    "Arogya Mitra",
    "SOS",
    "ABHA",
    "ABDM",
    "FHIR",
    "PDF",
    "JSON",
    "OTP",
    "BP",
    "SpO₂",
    "SpO2",
    "ECG",
    "MRI",
    "CT",
    "ICU",
    "OPD",
    "EN",
    "x",
    "×",
    "mmHg",
    "bpm",
    "°C",
    "°F",
    "kg",
    "cm",
    "mg/dL",
    "km",
    "m",
    "min",
    "h",
    "/min",
    "@",
    "English",
    "हिन्दी",
    "తెలుగు",
    "₹",
]);

const ATTRIBUTES = new Set([
    "aria-label",
    "aria-description",
    "aria-valuetext",
    "aria-roledescription",
    "title",
    "alt",
    "placeholder",
    "label",
    "description",
    "hint",
    "subtitle",
    "heading",
    "message",
    "emptyText",
    "confirmLabel",
    "cancelLabel",
    "loadingLabel",
    "caption",
    "summary",
    "tooltip",
    "helperText",
    "text",
]);

const OBJECT_KEYS = new Set([
    "label",
    "title",
    "description",
    "hint",
    "placeholder",
    "subtitle",
    "heading",
    "message",
    "body",
    "text",
    "tooltip",
    "confirmLabel",
    "ariaLabel",
    "emptyText",
    "helper",
    "detail",
    "caption",
]);

const DIALOGS = new Set(["confirm", "alert", "prompt"]);

const isAllowed = (raw) => {
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text || !LETTER.test(text)) return true;
    if (ALLOWED.has(text)) return true;
    // Numbers and punctuation around allowed words/units, e.g. "120 mmHg",
    // "(SpO₂)", "· 108".
    const words = text
        .replace(/[\d\s.,:;/%+\-–—·()[\]×!?|'"]+/g, " ")
        .trim()
        .split(" ")
        .filter(Boolean);
    return words.every((word) => ALLOWED.has(word));
};

const literalText = (node) => {
    if (!node) return null;
    if (node.type === "Literal" && typeof node.value === "string") return node.value;
    if (node.type === "TemplateLiteral") return node.quasis.map((q) => q.value.cooked).join(" ");
    return null;
};

const rule = {
    meta: {
        type: "suggestion",
        docs: { description: "Disallow untranslated user-visible text in JSX" },
        schema: [],
        messages: {
            text: "Untranslated text {{text}}: use t() from react-i18next.",
        },
    },
    create(context) {
        const report = (node, text) =>
            context.report({ node, messageId: "text", data: { text: JSON.stringify(text.trim().slice(0, 40)) } });

        return {
            JSXText(node) {
                if (!isAllowed(node.value)) report(node, node.value);
            },
            JSXAttribute(node) {
                const name = node.name.type === "JSXNamespacedName" ? node.name.name.name : node.name.name;
                if (!ATTRIBUTES.has(name) || !node.value) return;
                const value = node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value;
                const text = literalText(value);
                if (text !== null && !isAllowed(text)) report(node, text);
            },
            JSXExpressionContainer(node) {
                if (node.parent?.type === "JSXAttribute") return;
                const text = literalText(node.expression);
                if (text !== null && !isAllowed(text)) report(node, text);
                // {cond && "Text"} / {cond ? "A" : "B"}
                const expression = node.expression;
                const branches =
                    expression?.type === "ConditionalExpression"
                        ? [expression.consequent, expression.alternate]
                        : expression?.type === "LogicalExpression"
                          ? [expression.right]
                          : [];
                branches.forEach((branch) => {
                    const branchText = literalText(branch);
                    if (branchText !== null && !isAllowed(branchText)) report(branch, branchText);
                });
            },
            Property(node) {
                const key = node.key?.type === "Identifier" ? node.key.name : node.key?.value;
                if (!OBJECT_KEYS.has(key)) return;
                const text = literalText(node.value);
                if (text !== null && !isAllowed(text)) report(node.value, text);
            },
            CallExpression(node) {
                const callee = node.callee;
                const name =
                    callee.type === "Identifier"
                        ? callee.name
                        : callee.type === "MemberExpression" && callee.object.name === "window"
                          ? callee.property.name
                          : null;
                if (!DIALOGS.has(name)) return;
                const text = literalText(node.arguments[0]);
                if (text !== null && !isAllowed(text)) report(node, text);
            },
        };
    },
};

export default rule;
