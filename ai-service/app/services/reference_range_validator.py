
from typing import Any


def validate_reference_range(
    value: float | int | None,
    reference_min: float | int | None = None,
    reference_max: float | int | None = None,
    *,
    lower_inclusive: bool = True,
    upper_inclusive: bool = True,
    unit: str | None = None,
    expected_unit: str | None = None,
) -> dict[str, Any]:
    """
    Compare a verified laboratory result against its supplied
    reference interval.

    This function flags a result; it does not diagnose disease.

    If the value, interval, or units are unsuitable for comparison,
    the result is NOT_EVALUATED.
    """

    def result(
        flag: str,
        message: str,
        **extra: Any,
    ) -> dict[str, Any]:
        return {
            "flag": flag,
            "message": message,
            "value": value,
            "reference_min": reference_min,
            "reference_max": reference_max,
            "unit": unit,
            **extra,
        }

    if value is None:
        return result("NOT_EVALUATED", "No test value was provided.")

    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return result("NOT_EVALUATED", "Test value must be numeric.")

    if reference_min is None and reference_max is None:
        return result(
            "NOT_EVALUATED",
            "No numeric reference interval was provided.",
        )

    if (
        isinstance(reference_min, bool)
        or isinstance(reference_max, bool)
        or (
            reference_min is not None
            and not isinstance(reference_min, (int, float))
        )
        or (
            reference_max is not None
            and not isinstance(reference_max, (int, float))
        )
    ):
        return result(
            "NOT_EVALUATED",
            "Reference limits must be numeric.",
        )

    if expected_unit and unit:
        if unit.strip().casefold() != expected_unit.strip().casefold():
            return result(
                "NOT_EVALUATED",
                "Result unit does not match the expected unit.",
                expected_unit=expected_unit,
            )

    elif expected_unit or unit:
        return result(
            "NOT_EVALUATED",
            "The result unit could not be verified.",
            expected_unit=expected_unit,
        )

    if (
        reference_min is not None
        and reference_max is not None
        and reference_min > reference_max
    ):
        return result(
            "NOT_EVALUATED",
            "The supplied reference interval is invalid.",
        )

    if reference_min is not None:
        below = (
            value < reference_min
            if lower_inclusive
            else value <= reference_min
        )
        if below:
            return result("LOW", "Below the supplied reference interval.")

    if reference_max is not None:
        above = (
            value > reference_max
            if upper_inclusive
            else value >= reference_max
        )
        if above:
            return result("HIGH", "Above the supplied reference interval.")

    return result(
        "WITHIN_RANGE",
        "Within the supplied reference interval.",
    )


def validate_test_results(
    tests: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """
    Validate multiple verified test results.

    Each test may contain:
      name, value, unit, reference_min, reference_max,
      lower_inclusive, upper_inclusive, expected_unit.

    Reference limits must come from a verified source,
    such as the laboratory report.
    """

    results = []

    for test in tests:
        if not isinstance(test, dict):
            results.append({
                "name": None,
                "flag": "NOT_EVALUATED",
                "message": "Test entry must be an object.",
            })
            continue

        name = test.get("name", "Unknown test")

        try:
            validation = validate_reference_range(
                value=test.get("value"),
                reference_min=test.get("reference_min"),
                reference_max=test.get("reference_max"),
                lower_inclusive=test.get("lower_inclusive", True),
                upper_inclusive=test.get("upper_inclusive", True),
                unit=test.get("unit"),
                expected_unit=test.get("expected_unit"),
            )
        except (TypeError, ValueError, OverflowError):
            validation = {
                "flag": "NOT_EVALUATED",
                "message": "Invalid test data.",
            }

        results.append({
            "name": name,
            **validation,
        })

    return results