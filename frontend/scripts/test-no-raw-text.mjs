// Self-test for eslint-rules/no-raw-text.js (run: npm run test:i18n).
import { RuleTester } from "eslint";

import rule from "../eslint-rules/no-raw-text.js";

const tester = new RuleTester({
    languageOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        parserOptions: { ecmaFeatures: { jsx: true } },
    },
});

const error = { messageId: "text" };

tester.run("no-raw-text", rule, {
    valid: [
        "<p>{t('home.title')}</p>",
        "<span>Arogya Mitra</span>",
        "<span>SOS</span>",
        "<span>{value} mmHg</span>",
        "<span>108 · 112</span>",
        "<span> — </span>",
        "<input aria-label={t('search')} />",
        "<div className=\"row stack\" />",
        "const x = { value: 'MALE', label: t('gender.male') }",
        "<option lang=\"hi\">हिन्दी</option>",
        "window.confirm(t('sure'))",
    ],
    invalid: [
        { code: "<p>Hello there</p>", errors: [error] },
        { code: "<th>Date</th>", errors: [error] },
        { code: "<p>नमस्ते</p>", errors: [error] },
        { code: "<p>నమస్తే</p>", errors: [error] },
        { code: "<button aria-label=\"Close\" />", errors: [error] },
        { code: "<Card title=\"Vitals\" />", errors: [error] },
        { code: "<input placeholder={'Search doctors'} />", errors: [error] },
        { code: "<p>{'Saved'}</p>", errors: [error] },
        { code: "<p>{busy ? 'Saving' : t('save')}</p>", errors: [error] },
        { code: "<p>{`${n} yrs`}</p>", errors: [error] },
        { code: "const nav = [{ path: '', label: 'Home' }]", errors: [error] },
        { code: "window.confirm('Delete this report?')", errors: [error] },
    ],
});

console.log("no-raw-text rule: all cases pass.");
