from app.services.reference_range_validator import (
    validate_reference_range,
    validate_test_results,
)


def test_within_range():
    result = validate_reference_range(
        13.5, 12, 16, unit="g/dL", expected_unit="g/dL"
    )
    assert result["flag"] == "WITHIN_RANGE"


def test_low_and_high():
    assert validate_reference_range(10, 12, 16)["flag"] == "LOW"
    assert validate_reference_range(17, 12, 16)["flag"] == "HIGH"


def test_exclusive_boundaries():
    assert (
        validate_reference_range(16, 12, 16, upper_inclusive=False)["flag"]
        == "HIGH"
    )
    assert validate_reference_range(16, 12, 16)["flag"] == "WITHIN_RANGE"


def test_unit_mismatch_is_not_evaluated():
    result = validate_reference_range(
        5.5, 4, 6, unit="mmol/L", expected_unit="mg/dL"
    )
    assert result["flag"] == "NOT_EVALUATED"


def test_missing_interval_is_not_evaluated():
    assert validate_reference_range(5)["flag"] == "NOT_EVALUATED"


def test_invalid_interval_is_not_evaluated():
    assert validate_reference_range(5, 10, 1)["flag"] == "NOT_EVALUATED"


def test_batch_handles_bad_entries():
    results = validate_test_results(
        [
            {"name": "Hb", "value": 11, "reference_min": 12,
             "reference_max": 16},
            "not-a-dict",
        ]
    )
    assert results[0]["flag"] == "LOW"
    assert results[1]["flag"] == "NOT_EVALUATED"
