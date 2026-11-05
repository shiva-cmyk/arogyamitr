"""
Lab report analysis: document -> structured, validated lab results.

Pipeline:
1. Text PDFs: extract text locally and redact identifiers before anything
   leaves the service. Scanned PDFs and images are only sent to the model
   when the caller explicitly allows it (the patient consented to AI
   processing of document images).
2. The LLM transcribes tests into a strict JSON schema. It is told never to
   infer or invent values or ranges.
3. Deterministic code then validates every value against the reference
   interval printed on the report, checks text-extracted values actually
   occur in the source, and maps names to canonical test codes.
4. The patient-facing summary is built from the validated results, never
   from the model's own opinion.
"""

import base64
import io
import re
from typing import Any, Literal

from pypdf import PdfReader

from app.services.lab_names import canonical_code, label_for
from app.services.llm import LLMError, get_llm
from app.services.reference_range_validator import validate_reference_range

MIN_TEXT_CHARS = 120
MAX_TEXT_CHARS = 40000
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

SUPPORTED_MIME_TYPES = {"application/pdf", "image/png", "image/jpeg", "text/plain"}

EXTRACTION_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "tests": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "name": {"type": "STRING"},
                    "value": {"type": "NUMBER", "nullable": True},
                    "value_text": {"type": "STRING"},
                    "unit": {"type": "STRING", "nullable": True},
                    "reference_min": {"type": "NUMBER", "nullable": True},
                    "reference_max": {"type": "NUMBER", "nullable": True},
                    "reference_text": {"type": "STRING", "nullable": True},
                },
                "required": ["name", "value_text"],
            },
        },
        "report_date": {"type": "STRING", "nullable": True},
        "lab_name": {"type": "STRING", "nullable": True},
    },
    "required": ["tests"],
}

EXTRACTION_INSTRUCTIONS = """
You transcribe laboratory test results from a medical report into JSON.

Rules:
- Copy ONLY what is printed. Never infer, estimate, convert or invent a
  value, unit or reference range.
- One entry per test result row. Skip headings, comments and patient details.
- value: the numeric result exactly as printed (null if not numeric, e.g.
  "Positive"); value_text: the result exactly as printed.
- reference_min / reference_max: only if the report prints a numeric
  reference interval for that test, e.g. "12.0 - 15.0" -> 12.0 and 15.0,
  "< 200" -> reference_max 200. Otherwise null. Put the printed reference
  text in reference_text.
- unit exactly as printed, or null.
"""

EXPLANATION_INSTRUCTIONS = """
You help a patient in India understand their lab results in plain, calm
language (reading age about 12). You are given ONLY validated results.

Rules:
- Explain what each out-of-range test generally measures and what "above"
  or "below" the lab's range commonly means, in 1-2 short sentences each.
- Do NOT diagnose, name a disease as present, predict outcomes, or suggest
  medicines or doses.
- Mention that one result alone rarely tells the full story and that their
  doctor should interpret it with their history.
- If all results are within range, say so briefly.
- 120-200 words. No headings, no markdown tables.
"""

Language = Literal["en", "hi", "te"]
SUPPORTED_LANGUAGES: tuple[str, ...] = ("en", "hi", "te")

# Added AFTER EXPLANATION_INSTRUCTIONS for non-English output. English keeps
# the original prompt unchanged. These never replace or relax a rule above;
# they only change the output language and reading level.
LANGUAGE_INSTRUCTIONS: dict[str, str] = {
    "hi": """
Language:
- Write the whole explanation in simple Hindi using Devanagari script.
- Use everyday words that a patient with modest literacy understands; avoid
  difficult Sanskritised or technical terms.
- Test names and units may stay in English, or be given in Hindi with the
  English name in brackets, e.g. "हीमोग्लोबिन (Hemoglobin)".
- Write all numbers as digits (0-9), exactly as in the results.
- Every rule above still applies in full, in Hindi: no diagnosis, no disease
  named as present, no predictions, no medicines or doses, and remind them
  that their doctor should interpret the results with their history.
""",
    "te": """
Language:
- Write the whole explanation in simple Telugu using Telugu script.
- Use everyday words that a patient with modest literacy understands; avoid
  difficult or technical terms.
- Test names and units may stay in English, or be given in Telugu with the
  English name in brackets, e.g. "హిమోగ్లోబిన్ (Hemoglobin)".
- Write all numbers as digits (0-9), exactly as in the results.
- Every rule above still applies in full, in Telugu: no diagnosis, no disease
  named as present, no predictions, no medicines or doses, and remind them
  that their doctor should interpret the results with their history.
""",
}

# Patient-facing fixed strings. "en" must stay byte-identical to the
# original English output.
_TEXT: dict[str, dict[str, str]] = {
    "en": {
        "no_results": "No lab values could be read from this document.",
        "range_both": " (lab range {min}–{max})",
        "range_below": " (lab range below {max})",
        "range_above": " (lab range above {min})",
        "counts": "{total} test result(s) read; {evaluated} could be compared with the lab's own reference range.",
        "above": "Above range: {items}.",
        "below": "Below range: {items}.",
        "all_within": "All compared values are within the lab's reference ranges.",
        "vision_warning": (
            "Values were read from an image. Please check each value against "
            "your report before relying on it."
        ),
        "unverified_warning": (
            "Some values could not be matched to the document text and were "
            "not evaluated: {names}"
        ),
        "medical_notice": (
            "These results are transcribed from your report for your "
            "understanding. They are not a diagnosis; please discuss them "
            "with your doctor."
        ),
    },
    "hi": {
        "no_results": "इस रिपोर्ट से कोई भी लैब मान पढ़ा नहीं जा सका।",
        "range_both": " (लैब की सीमा {min}–{max})",
        "range_below": " (लैब की सीमा {max} से कम)",
        "range_above": " (लैब की सीमा {min} से अधिक)",
        "counts": "{total} जाँच परिणाम पढ़े गए; इनमें से {evaluated} की तुलना लैब की अपनी सामान्य सीमा से की जा सकी।",
        "above": "सीमा से ऊपर: {items}।",
        "below": "सीमा से नीचे: {items}।",
        "all_within": "जिन मानों की तुलना हो सकी, वे सभी लैब की सामान्य सीमा के अंदर हैं।",
        "vision_warning": (
            "ये मान एक फ़ोटो/स्कैन से पढ़े गए हैं। इन पर भरोसा करने से पहले "
            "हर मान को अपनी रिपोर्ट से मिलाकर देख लें।"
        ),
        "unverified_warning": (
            "कुछ मान रिपोर्ट के लिखे हुए हिस्से में नहीं मिले, इसलिए उनकी "
            "जाँच नहीं की गई: {names}"
        ),
        "medical_notice": (
            "ये परिणाम आपकी समझ के लिए आपकी रिपोर्ट से लिए गए हैं। यह कोई "
            "निदान (diagnosis) नहीं है; कृपया इनके बारे में अपने डॉक्टर से बात करें।"
        ),
    },
    "te": {
        "no_results": "ఈ రిపోర్ట్ నుండి ఏ ల్యాబ్ విలువనూ చదవలేకపోయాము.",
        "range_both": " (ల్యాబ్ పరిధి {min}–{max})",
        "range_below": " (ల్యాబ్ పరిధి {max} కంటే తక్కువ)",
        "range_above": " (ల్యాబ్ పరిధి {min} కంటే ఎక్కువ)",
        "counts": "{total} పరీక్ష ఫలితాలు చదివాము; వాటిలో {evaluated} ఫలితాలను ల్యాబ్ సొంత సాధారణ పరిధితో పోల్చగలిగాము.",
        "above": "పరిధి కంటే ఎక్కువ: {items}.",
        "below": "పరిధి కంటే తక్కువ: {items}.",
        "all_within": "పోల్చిన విలువలన్నీ ల్యాబ్ సాధారణ పరిధిలోనే ఉన్నాయి.",
        "vision_warning": (
            "ఈ విలువలు ఫోటో/స్కాన్ నుండి చదవబడ్డాయి. వాటిపై ఆధారపడే ముందు "
            "ప్రతి విలువను మీ రిపోర్ట్‌తో సరిచూసుకోండి."
        ),
        "unverified_warning": (
            "కొన్ని విలువలు రిపోర్ట్‌లోని అక్షరాలలో కనిపించలేదు, కాబట్టి వాటిని "
            "పరిశీలించలేదు: {names}"
        ),
        "medical_notice": (
            "ఈ ఫలితాలు మీ అవగాహన కోసం మీ రిపోర్ట్ నుండి తీసుకోబడ్డాయి. ఇది "
            "రోగ నిర్ధారణ (diagnosis) కాదు; దయచేసి వీటి గురించి మీ డాక్టర్‌తో మాట్లాడండి."
        ),
    },
}


def _texts(language: str) -> dict[str, str]:
    if language not in _TEXT:
        raise ValueError(f"Unsupported language: {language}")
    return _TEXT[language]


def explanation_prompt(language: str = "en") -> str:
    """The full explanation prompt: the safety rules, plus the language rule."""
    _texts(language)  # validates
    return EXPLANATION_INSTRUCTIONS + LANGUAGE_INSTRUCTIONS.get(language, "")


_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)")
_LONG_ID = re.compile(r"(?<!\d)\d{12,16}(?!\d)")  # Aadhaar / ABHA numbers


class DocumentError(ValueError):
    """The document can't be analysed as given."""


def extract_pdf_text(data: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(data))
        pages = [page.extract_text() or "" for page in reader.pages[:20]]
    except Exception as exc:  # pypdf raises many types for bad files
        raise DocumentError("The PDF could not be read.") from exc

    return "\n".join(pages).strip()


def redact(text: str, terms: list[str] | None = None) -> str:
    """Removes the patient's known identifiers and common ID patterns."""
    redacted = _EMAIL.sub("[EMAIL]", text)
    redacted = _PHONE.sub("[PHONE]", redacted)
    redacted = _LONG_ID.sub("[ID]", redacted)

    for term in sorted({t.strip() for t in terms or [] if t and len(t.strip()) >= 3}, key=len, reverse=True):
        redacted = re.sub(rf"(?i)\b{re.escape(term)}\b", "[REDACTED]", redacted)

    return redacted


def _number_appears(value: float, text: str) -> bool:
    """Whether a numeric value is printed in the text (e.g. 11.2, 11.20, 200)."""
    candidates = {f"{value:g}", f"{value:.1f}", f"{value:.2f}"}

    if float(value).is_integer():
        candidates.add(str(int(value)))

    return any(
        re.search(rf"(?<![\d.]){re.escape(c)}(?![\d])", text) for c in candidates
    )


def validate_results(
    tests: list[dict[str, Any]], source_text: str | None
) -> list[dict[str, Any]]:
    results = []

    for test in tests:
        name = (test.get("name") or "").strip()

        if not name:
            continue

        value = test.get("value")
        value = float(value) if isinstance(value, (int, float)) else None
        ref_min = test.get("reference_min")
        ref_max = test.get("reference_max")
        ref_min = float(ref_min) if isinstance(ref_min, (int, float)) else None
        ref_max = float(ref_max) if isinstance(ref_max, (int, float)) else None

        # When we have the source text, a value the model can't point to in
        # it is treated as unverified rather than trusted.
        verified = True
        if source_text is not None and value is not None:
            verified = _number_appears(value, source_text)

        flag = "NOT_EVALUATED"
        if verified:
            # Units and ranges come from the same printed row, so compare
            # without unit conversion.
            flag = validate_reference_range(value, ref_min, ref_max)["flag"]

        code = canonical_code(name)

        results.append(
            {
                "name": name,
                "code": code,
                "display_name": label_for(code) or name,
                "value": value,
                "value_text": test.get("value_text"),
                "unit": (test.get("unit") or None),
                "reference_min": ref_min,
                "reference_max": ref_max,
                "reference_text": test.get("reference_text"),
                "flag": flag,
                "verified_in_source": verified,
            }
        )

    return results


def build_summary(results: list[dict[str, Any]], language: str = "en") -> str:
    """Deterministic, factual summary of the validated results."""
    t = _texts(language)

    if not results:
        return t["no_results"]

    def fmt(r):
        unit = f" {r['unit']}" if r["unit"] else ""
        rng = ""
        if r["reference_min"] is not None and r["reference_max"] is not None:
            rng = t["range_both"].format(
                min=f"{r['reference_min']:g}", max=f"{r['reference_max']:g}"
            )
        elif r["reference_max"] is not None:
            rng = t["range_below"].format(max=f"{r['reference_max']:g}")
        elif r["reference_min"] is not None:
            rng = t["range_above"].format(min=f"{r['reference_min']:g}")
        return f"{r['display_name']} {r['value']:g}{unit}{rng}"

    high = [fmt(r) for r in results if r["flag"] == "HIGH"]
    low = [fmt(r) for r in results if r["flag"] == "LOW"]
    evaluated = [r for r in results if r["flag"] != "NOT_EVALUATED"]

    parts = [t["counts"].format(total=len(results), evaluated=len(evaluated))]

    if high:
        parts.append(t["above"].format(items="; ".join(high)))
    if low:
        parts.append(t["below"].format(items="; ".join(low)))
    if evaluated and not high and not low:
        parts.append(t["all_within"])

    return " ".join(parts)


def _explain(llm, results: list[dict[str, Any]], language: str = "en") -> str | None:
    lines = [
        f"- {r['display_name']}: {r['value_text']} {r['unit'] or ''} "
        f"[{r['flag']}] (lab range: {r['reference_text'] or 'not printed'})"
        for r in results
        if r["flag"] != "NOT_EVALUATED"
    ]

    if not lines:
        return None

    try:
        return llm.generate(
            [{"text": explanation_prompt(language) + "\n\nResults:\n" + "\n".join(lines)}],
            temperature=0.2,
            max_output_tokens=600,
        )
    except LLMError:
        # The explanation is optional; the validated results still stand.
        return None


def analyze_document(
    document_base64: str,
    mime_type: str,
    *,
    redact_terms: list[str] | None = None,
    allow_vision: bool = False,
    explain: bool = True,
    language: Language = "en",
    llm=None,
) -> dict[str, Any]:
    texts = _texts(language)

    if mime_type not in SUPPORTED_MIME_TYPES:
        raise DocumentError(f"Unsupported document type: {mime_type}")

    try:
        data = base64.b64decode(document_base64, validate=True)
    except (ValueError, TypeError) as exc:
        raise DocumentError("Document is not valid base64.") from exc

    if not data:
        raise DocumentError("Document is empty.")

    if len(data) > MAX_DOCUMENT_BYTES:
        raise DocumentError("Document is larger than 10 MB.")

    llm = llm or get_llm()
    warnings: list[str] = []
    source_text: str | None = None

    if mime_type == "text/plain":
        source_text = data.decode("utf-8", errors="replace")
    elif mime_type == "application/pdf":
        source_text = extract_pdf_text(data)
        if len(source_text) < MIN_TEXT_CHARS:
            source_text = None  # scanned PDF: no usable text layer

    if source_text is not None:
        safe_text = redact(source_text, redact_terms)[:MAX_TEXT_CHARS]
        parts = [{"text": EXTRACTION_INSTRUCTIONS + "\n\nREPORT TEXT:\n" + safe_text}]
        source = "TEXT"
    else:
        if not allow_vision:
            raise DocumentError(
                "This document is a scan or photo. Reading it requires "
                "consent to send the image for AI processing."
            )

        parts = [
            {"text": EXTRACTION_INSTRUCTIONS},
            {"inline_data": {"mime_type": mime_type, "data": document_base64}},
        ]
        source = "VISION"
        warnings.append(texts["vision_warning"])

    extracted = llm.generate_json(parts, json_schema=EXTRACTION_SCHEMA)
    tests = extracted.get("tests") if isinstance(extracted, dict) else None

    if not isinstance(tests, list):
        raise LLMError("The AI provider returned an unexpected structure.")

    results = validate_results(tests, source_text)

    unverified = [r["name"] for r in results if not r["verified_in_source"]]
    if unverified:
        warnings.append(
            texts["unverified_warning"].format(names=", ".join(unverified[:10]))
        )

    return {
        "source": source,
        "lab_results": results,
        "summary": build_summary(results, language),
        "explanation": _explain(llm, results, language) if explain else None,
        "language": language,
        "report_date": extracted.get("report_date"),
        "warnings": warnings,
        "model": getattr(llm, "model", None),
        "medical_notice": texts["medical_notice"],
    }
