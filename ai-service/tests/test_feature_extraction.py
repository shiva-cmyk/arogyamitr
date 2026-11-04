import pytest

from app.services.comparison_engine import compare_medical_features
from app.services.feature_extractor import extract_numeric_features


def test_extracts_simple_report():
    features = extract_numeric_features(
        "Age: 45\nBMI: 27.4\nFasting Blood Sugar: 110\n"
        "Total Cholesterol: 210\nHemoglobin: 13.2\n"
        "Blood Pressure: 138/88\nHeart Rate: 76\nWeight: 82"
    )
    assert features == {
        "age": 45.0,
        "bmi": 27.4,
        "blood_sugar": 110.0,
        "cholesterol": 210.0,
        "hemoglobin": 13.2,
        "blood_pressure": 138.0,
        "heart_rate": 76.0,
        "weight": 82.0,
    }


def test_missing_values_are_none_not_guessed():
    features = extract_numeric_features("Hemoglobin: 12.1")
    assert features["hemoglobin"] == 12.1
    assert features["age"] is None
    assert features["cholesterol"] is None


# Known defects in the regex extractor (audit item C9). They are fixed by
# the Phase 2 structured-extraction pipeline; these tests document them.
@pytest.mark.xfail(strict=True, reason="C9: HDL is read as total cholesterol")
def test_hdl_is_not_total_cholesterol():
    features = extract_numeric_features(
        "HDL: 42 mg/dL, Total Cholesterol: 210"
    )
    assert features["cholesterol"] == 210.0


@pytest.mark.xfail(strict=True, reason="C9: ECG PR interval is read as pulse")
def test_pr_interval_is_not_heart_rate():
    features = extract_numeric_features("ECG: Rate 72 bpm. PR: 160 ms")
    assert features["heart_rate"] != 160.0


def test_comparison_directions():
    result = compare_medical_features(
        {"hemoglobin": 12.0, "weight": 80},
        {"hemoglobin": 13.0, "weight": 80, "bmi": 25},
    )
    changes = result["changes"]
    assert changes["hemoglobin"]["direction"] == "INCREASED"
    assert changes["weight"]["direction"] == "UNCHANGED"
    assert changes["bmi"]["direction"] == "NOT_COMPARABLE"


def test_comparison_without_history():
    result = compare_medical_features(None, {"hemoglobin": 13.0})
    assert result["comparison_available"] is False
