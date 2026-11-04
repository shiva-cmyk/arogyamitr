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
from typing import Any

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


def build_summary(results: list[dict[str, Any]]) -> str:
    """Deterministic, factual summary of the validated results."""
    if not results:
        return "No lab values could be read from this document."

    def fmt(r):
        unit = f" {r['unit']}" if r["unit"] else ""
        rng = ""
        if r["reference_min"] is not None and r["reference_max"] is not None:
            rng = f" (lab range {r['reference_min']:g}–{r['reference_max']:g})"
        elif r["reference_max"] is not None:
            rng = f" (lab range below {r['reference_max']:g})"
        elif r["reference_min"] is not None:
            rng = f" (lab range above {r['reference_min']:g})"
        return f"{r['display_name']} {r['value']:g}{unit}{rng}"

    high = [fmt(r) for r in results if r["flag"] == "HIGH"]
    low = [fmt(r) for r in results if r["flag"] == "LOW"]
    evaluated = [r for r in results if r["flag"] != "NOT_EVALUATED"]

    parts = [
        f"{len(results)} test result(s) read; {len(evaluated)} could be compared with the lab's own reference range."
    ]

    if high:
        parts.append("Above range: " + "; ".join(high) + ".")
    if low:
        parts.append("Below range: " + "; ".join(low) + ".")
    if evaluated and not high and not low:
        parts.append("All compared values are within the lab's reference ranges.")

    return " ".join(parts)


def _explain(llm, results: list[dict[str, Any]]) -> str | None:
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
            [{"text": EXPLANATION_INSTRUCTIONS + "\n\nResults:\n" + "\n".join(lines)}],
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
    llm=None,
) -> dict[str, Any]:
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
        warnings.append(
            "Values were read from an image. Please check each value against "
            "your report before relying on it."
        )

    extracted = llm.generate_json(parts, json_schema=EXTRACTION_SCHEMA)
    tests = extracted.get("tests") if isinstance(extracted, dict) else None

    if not isinstance(tests, list):
        raise LLMError("The AI provider returned an unexpected structure.")

    results = validate_results(tests, source_text)

    unverified = [r["name"] for r in results if not r["verified_in_source"]]
    if unverified:
        warnings.append(
            "Some values could not be matched to the document text and were "
            "not evaluated: " + ", ".join(unverified[:10])
        )

    return {
        "source": source,
        "lab_results": results,
        "summary": build_summary(results),
        "explanation": _explain(llm, results) if explain else None,
        "report_date": extracted.get("report_date"),
        "warnings": warnings,
        "model": getattr(llm, "model", None),
        "medical_notice": (
            "These results are transcribed from your report for your "
            "understanding. They are not a diagnosis; please discuss them "
            "with your doctor."
        ),
    }
