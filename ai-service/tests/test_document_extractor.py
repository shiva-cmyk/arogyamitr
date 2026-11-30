import base64

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import document_extractor
from app.services.document_extractor import (
    DocumentError,
    analyze_document,
    extract_pdf_text,
    redact,
)
from app.services.lab_names import canonical_code

REPORT_TEXT = """
City Diagnostics, Hyderabad
Patient: Asha Reddy   Phone: 9876543210   Email: asha@example.com
Aadhaar: 123412341234

Test                 Result   Unit     Reference
Hemoglobin           11.2     g/dL     12.0 - 15.0
HbA1c                6.6      %        4.0 - 5.6
HDL Cholesterol      48       mg/dL    > 40
Total Cholesterol    182      mg/dL    < 200
"""


class FakeLLM:
    model = "fake-llm"

    def __init__(self, tests):
        self.tests = tests
        self.calls = []

    def generate_json(self, parts, *, json_schema, **kwargs):
        self.calls.append(parts)
        return {"tests": self.tests}

    def generate(self, parts, **kwargs):
        self.calls.append(parts)
        return "Plain-language explanation."


EXTRACTED = [
    {"name": "Hemoglobin", "value": 11.2, "value_text": "11.2", "unit": "g/dL",
     "reference_min": 12.0, "reference_max": 15.0, "reference_text": "12.0 - 15.0"},
    {"name": "HbA1c", "value": 6.6, "value_text": "6.6", "unit": "%",
     "reference_min": 4.0, "reference_max": 5.6, "reference_text": "4.0 - 5.6"},
    {"name": "HDL Cholesterol", "value": 48, "value_text": "48", "unit": "mg/dL",
     "reference_min": 40, "reference_max": None, "reference_text": "> 40"},
    {"name": "Total Cholesterol", "value": 182, "value_text": "182", "unit": "mg/dL",
     "reference_min": None, "reference_max": 200, "reference_text": "< 200"},
    # Not in the report: a hallucinated row must not be trusted.
    {"name": "Vitamin D", "value": 9.9, "value_text": "9.9", "unit": "ng/mL",
     "reference_min": 30, "reference_max": 100},
]


def b64(text_or_bytes):
    data = text_or_bytes.encode() if isinstance(text_or_bytes, str) else text_or_bytes
    return base64.b64encode(data).decode()


def make_text_pdf(text: str) -> bytes:
    """A minimal single-page PDF with a real text layer."""
    lines = [line.replace("(", "").replace(")", "") for line in text.strip().splitlines()]
    content = "BT /F1 10 Tf 40 800 Td 12 TL " + " ".join(f"({line}) '" for line in lines) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
        "/Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = "%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n"
    out += "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    out += f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
    return out.encode("latin-1")


def test_canonical_codes_never_confuse_hdl_with_total_cholesterol():
    assert canonical_code("HDL Cholesterol") == "hdl"
    assert canonical_code("Total Cholesterol") == "total_cholesterol"
    assert canonical_code("Haemoglobin (Hb)") == "hemoglobin"
    assert canonical_code("Glycated Hemoglobin") == "hba1c"
    assert canonical_code("Something unknown") is None


def test_redaction_removes_identifiers():
    text = redact(REPORT_TEXT, ["Asha Reddy"])

    assert "Asha Reddy" not in text
    assert "9876543210" not in text
    assert "asha@example.com" not in text
    assert "123412341234" not in text
    assert "Hemoglobin           11.2" in text


def test_text_report_is_validated_deterministically():
    llm = FakeLLM(EXTRACTED)

    result = analyze_document(
        b64(REPORT_TEXT), "text/plain", redact_terms=["Asha Reddy"], llm=llm
    )

    by_code = {r["code"]: r for r in result["lab_results"]}
    assert by_code["hemoglobin"]["flag"] == "LOW"
    assert by_code["hba1c"]["flag"] == "HIGH"
    assert by_code["hdl"]["flag"] == "WITHIN_RANGE"
    assert by_code["total_cholesterol"]["flag"] == "WITHIN_RANGE"

    vitamin_d = by_code["vitamin_d"]
    assert vitamin_d["verified_in_source"] is False
    assert vitamin_d["flag"] == "NOT_EVALUATED"
    assert any("could not be matched" in w for w in result["warnings"])

    assert result["source"] == "TEXT"
    assert "Below range: Hemoglobin 11.2 g/dL" in result["summary"]
    assert result["explanation"] == "Plain-language explanation."

    # Nothing identifying left the service.
    sent = str(llm.calls)
    assert "Asha Reddy" not in sent
    assert "9876543210" not in sent


def test_text_pdf_is_read_locally():
    pdf = make_text_pdf(REPORT_TEXT)

    assert "Hemoglobin" in extract_pdf_text(pdf)

    result = analyze_document(b64(pdf), "application/pdf", llm=FakeLLM(EXTRACTED[:1]))
    assert result["source"] == "TEXT"
    assert result["lab_results"][0]["flag"] == "LOW"


def test_images_need_explicit_consent():
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64

    with pytest.raises(DocumentError, match="consent"):
        analyze_document(b64(png), "image/png", llm=FakeLLM([]))

    llm = FakeLLM(EXTRACTED[:1])
    result = analyze_document(b64(png), "image/png", allow_vision=True, llm=llm)

    assert result["source"] == "VISION"
    assert any("inline_data" in part for part in llm.calls[0])
    assert any("check each value" in w for w in result["warnings"])


def test_rejects_unsupported_and_invalid_documents():
    with pytest.raises(DocumentError):
        analyze_document(b64("x"), "application/zip", llm=FakeLLM([]))

    with pytest.raises(DocumentError):
        analyze_document("not base64!!", "text/plain", llm=FakeLLM([]))


def test_endpoint_requires_internal_token(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_TOKEN", "secret-token")
    monkeypatch.setattr(document_extractor, "get_llm", lambda: FakeLLM(EXTRACTED[:1]))
    client = TestClient(app)
    body = {"document_base64": b64(REPORT_TEXT), "mime_type": "text/plain"}

    assert client.post("/extract-lab-results", json=body).status_code == 401

    ok = client.post(
        "/extract-lab-results",
        json=body,
        headers={"X-Internal-Token": "secret-token"},
    )
    assert ok.status_code == 200
    assert ok.json()["lab_results"][0]["code"] == "hemoglobin"


# --- Patient language (en / hi / te) ---------------------------------------

EN_SUMMARY = (
    "5 test result(s) read; 4 could be compared with the lab's own reference "
    "range. Above range: HbA1c 6.6 % (lab range 4–5.6). Below range: "
    "Hemoglobin 11.2 g/dL (lab range 12–15)."
)
EN_NOTICE = (
    "These results are transcribed from your report for your understanding. "
    "They are not a diagnosis; please discuss them with your doctor."
)

# Every safety rule of the original explanation prompt, verbatim.
SAFETY_RULES = [
    "Do NOT diagnose, name a disease as present, predict outcomes, or suggest\n  medicines or doses.",
    "Mention that one result alone rarely tells the full story and that their\n  doctor should interpret it with their history.",
    "You are given ONLY validated results.",
    "If all results are within range, say so briefly.",
    "No headings, no markdown tables.",
]


def _explanation_prompt(llm):
    # calls[0] is extraction, calls[1] is the explanation.
    return llm.calls[1][0]["text"]


def test_english_output_is_unchanged_by_default():
    llm = FakeLLM(EXTRACTED)
    result = analyze_document(b64(REPORT_TEXT), "text/plain", llm=llm)

    assert result["language"] == "en"
    assert result["summary"] == EN_SUMMARY
    assert result["medical_notice"] == EN_NOTICE
    assert result["warnings"] == [
        "Some values could not be matched to the document text and were "
        "not evaluated: Vitamin D"
    ]
    prompt = _explanation_prompt(llm)
    assert prompt.startswith(document_extractor.EXPLANATION_INSTRUCTIONS + "\n\nResults:\n")
    assert "Language:" not in prompt

    assert analyze_document(
        b64(REPORT_TEXT), "text/plain", language="en", llm=FakeLLM(EXTRACTED)
    )["summary"] == EN_SUMMARY


@pytest.mark.parametrize(
    "language,script,above,below",
    [
        ("hi", "Devanagari", "सीमा से ऊपर", "सीमा से नीचे"),
        ("te", "Telugu script", "పరిధి కంటే ఎక్కువ", "పరిధి కంటే తక్కువ"),
    ],
)
def test_translated_summary_keeps_the_same_numbers(language, script, above, below):
    llm = FakeLLM(EXTRACTED)
    result = analyze_document(
        b64(REPORT_TEXT), "text/plain", language=language, llm=llm
    )

    summary = result["summary"]
    assert result["language"] == language
    assert summary != EN_SUMMARY
    assert summary.startswith("5 ")
    assert " 4 " in summary
    assert f"{above}: HbA1c 6.6 % (" in summary
    assert "4–5.6" in summary
    assert f"{below}: Hemoglobin 11.2 g/dL (" in summary
    assert "12–15" in summary
    # Lab results themselves are never translated.
    assert {r["flag"] for r in result["lab_results"]} == {
        "LOW", "HIGH", "WITHIN_RANGE", "NOT_EVALUATED"
    }

    assert result["medical_notice"] != EN_NOTICE
    assert "diagnosis" in result["medical_notice"]
    assert result["warnings"][0].endswith(": Vitamin D")
    assert "could not be matched" not in result["warnings"][0]

    prompt = _explanation_prompt(llm)
    assert prompt.startswith(document_extractor.EXPLANATION_INSTRUCTIONS)
    for rule in SAFETY_RULES:
        assert rule in prompt
    assert script in prompt
    assert "digits" in prompt
    assert "in brackets" in prompt
    assert "Every rule above still applies in full" in prompt
    assert prompt.index("Language:") > prompt.index("Do NOT diagnose")


@pytest.mark.parametrize("language", ["hi", "te"])
def test_translated_templates_for_empty_and_all_normal(language):
    from app.services.document_extractor import build_summary

    assert build_summary([], language) != build_summary([])

    normal = [
        {"display_name": "HDL", "value": 48.0, "unit": "mg/dL",
         "reference_min": 40.0, "reference_max": None, "flag": "WITHIN_RANGE"},
        {"display_name": "TC", "value": 182.0, "unit": "mg/dL",
         "reference_min": None, "reference_max": 200.0, "flag": "WITHIN_RANGE"},
    ]
    english = build_summary(normal)
    translated = build_summary(normal, language)
    assert english == (
        "2 test result(s) read; 2 could be compared with the lab's own "
        "reference range. All compared values are within the lab's reference ranges."
    )
    assert translated.count("2") == english.count("2")
    assert translated != english


@pytest.mark.parametrize("language", ["hi", "te"])
def test_translated_vision_warning(language):
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    result = analyze_document(
        b64(png), "image/png", allow_vision=True, language=language,
        llm=FakeLLM(EXTRACTED[:1]),
    )
    assert result["warnings"] and "check each value" not in result["warnings"][0]


def test_unknown_language_is_rejected_by_the_service():
    with pytest.raises(ValueError):
        analyze_document(b64(REPORT_TEXT), "text/plain", language="fr", llm=FakeLLM([]))


def test_endpoint_validates_and_passes_language(monkeypatch):
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    llm = FakeLLM(EXTRACTED[:1])
    monkeypatch.setattr(document_extractor, "get_llm", lambda: llm)
    client = TestClient(app)
    body = {"document_base64": b64(REPORT_TEXT), "mime_type": "text/plain"}

    assert client.post("/extract-lab-results", json={**body, "language": "fr"}).status_code == 422

    default = client.post("/extract-lab-results", json=body)
    assert default.status_code == 200
    assert default.json()["language"] == "en"

    hindi = client.post("/extract-lab-results", json={**body, "language": "hi"})
    assert hindi.status_code == 200
    assert hindi.json()["language"] == "hi"
    assert "सीमा से नीचे: Hemoglobin 11.2 g/dL" in hindi.json()["summary"]
    assert "Devanagari" in llm.calls[-1][0]["text"]
