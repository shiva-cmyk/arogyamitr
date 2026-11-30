from typing import Any


FEATURE_COLUMNS = [
    "age",
    "bmi",
    "blood_sugar",
    "cholesterol",
    "hemoglobin",
    "blood_pressure",
    "heart_rate",
    "weight",
]


def _compare_value(
    previous_value: Any,
    current_value: Any,
) -> dict[str, Any]:
    """
    Compare one previous value with the current value.

    This function only calculates the numerical change.
    It does not make a medical diagnosis.
    """

    if previous_value is None or current_value is None:
        return {
            "previous": previous_value,
            "current": current_value,
            "change": None,
            "direction": "NOT_COMPARABLE",
        }

    previous = float(previous_value)
    current = float(current_value)

    change = current - previous

    if change > 0:
        direction = "INCREASED"
    elif change < 0:
        direction = "DECREASED"
    else:
        direction = "UNCHANGED"

    return {
        "previous": previous,
        "current": current,
        "change": change,
        "direction": direction,
    }


def compare_medical_features(
    previous_features: dict[str, Any] | None,
    current_features: dict[str, Any],
) -> dict[str, Any]:
    """
    Compare confirmed previous medical values with
    confirmed current medical values.

    Previous information is optional.

    If previous data is not available, comparison is skipped.
    """

    if not previous_features:
        return {
            "comparison_available": False,
            "message": "No previous medical information was provided.",
            "changes": {},
        }

    changes: dict[str, Any] = {}

    for feature in FEATURE_COLUMNS:
        previous_value = previous_features.get(feature)
        current_value = current_features.get(feature)

        # Only include a feature when current data exists.
        if current_value is not None:
            changes[feature] = _compare_value(
                previous_value,
                current_value,
            )

    return {
        "comparison_available": bool(changes),
        "message": (
            "Previous and current medical values were compared."
            if changes
            else "No comparable medical values were available."
        ),
        "changes": changes,
    }