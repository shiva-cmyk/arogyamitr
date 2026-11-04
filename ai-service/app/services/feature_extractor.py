import re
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


FEATURE_ALIASES = {
    "age": [
        "age",
        "years",
        "yrs",
        "patient age",
    ],
    "bmi": [
        "bmi",
        "body mass index",
        "b.m.i",
        "body index",
    ],
    "blood_sugar": [
        "blood sugar",
        "fbs",
        "glucose",
        "sugar",
        "random blood sugar",
        "rbs",
        "fasting blood sugar",
        "fasting glucose",
        "fbg",
        "bs",
        "blood glucose",
    ],
    "cholesterol": [
        "cholesterol",
        "total cholesterol",
        "tc",
        "serum cholesterol",
        "hdl",
        "ldl",
        "vldl",
        "chol",
    ],
    "hemoglobin": [
        "hemoglobin",
        "hb",
        "hgb",
        "hb level",
        "hemoglobin concentration",
        "hb conc",
    ],
    "blood_pressure": [
        "blood pressure",
        "bp",
        "systolic",
        "systolic bp",
        "b.p.",
        "arterial pressure",
        "bp systolic",
    ],
    "heart_rate": [
        "heart rate",
        "pulse",
        "pr",
        "pulse rate",
        "heart beat",
        "beats per minute",
        "bpm",
    ],
    "weight": [
        "weight",
        "wt",
        "body weight",
        "patient weight",
        "mass",
        "body mass",
        "wgt",
    ],
}


def _build_alias_pattern(aliases: list[str]) -> str:
    """
    Build a regex pattern for feature aliases.

    Longer aliases are checked first so that, for example,
    'blood pressure' is matched before 'bp'.
    """
    sorted_aliases = sorted(aliases, key=len, reverse=True)

    escaped_aliases = [
        re.escape(alias)
        for alias in sorted_aliases
    ]

    return "|".join(escaped_aliases)


def _extract_value(
    text: str,
    aliases: list[str],
) -> float | None:
    """
    Extract a numeric value appearing after one of the aliases.
    """

    alias_pattern = _build_alias_pattern(aliases)

    pattern = rf"""
        (?<!\w)
        (?:{alias_pattern})
        \s*
        (?:[:=])?
        \s*
        (-?\d+(?:\.\d+)?)
    """

    match = re.search(
        pattern,
        text,
        re.IGNORECASE | re.VERBOSE,
    )

    if match:
        return float(match.group(1))

    return None


def _extract_blood_pressure(
    text: str,
) -> float | None:
    """
    Extract systolic blood pressure.

    Examples:
        Blood Pressure: 148/96
        BP: 120/80
        Systolic BP: 135/85

    Only the systolic value is returned because the trained
    Random Forest expects one blood_pressure feature.
    """

    patterns = [
        r"\bblood\s+pressure\b\s*(?:[:=])?\s*(\d{2,3})\s*/\s*\d{2,3}",
        r"\bbp\b\s*(?:[:=])?\s*(\d{2,3})\s*/\s*\d{2,3}",
        r"\bsystolic\s+(?:bp|blood\s+pressure)?\b\s*(?:[:=])?\s*(\d{2,3})",
    ]

    for pattern in patterns:
        match = re.search(
            pattern,
            text,
            re.IGNORECASE,
        )

        if match:
            return float(match.group(1))

    return None


def extract_numeric_features(
    report_text: str,
) -> dict[str, Any]:
    """
    Extract the 8 numeric features required by the
    trained Random Forest model.

    Feature order:
        age
        bmi
        blood_sugar
        cholesterol
        hemoglobin
        blood_pressure
        heart_rate
        weight

    Missing values are returned as None.

    This function only extracts values. It does not
    diagnose the patient or determine NORMAL/ABNORMAL.
    """

    if not isinstance(report_text, str):
        raise TypeError("report_text must be a string")

    text = report_text.strip()

    features: dict[str, Any] = {}

    # Blood pressure requires special handling because
    # reports commonly contain values such as 120/80.
    features["blood_pressure"] = _extract_blood_pressure(text)

    # Extract all remaining features.
    for feature_name, aliases in FEATURE_ALIASES.items():

        if feature_name == "blood_pressure":
            continue

        features[feature_name] = _extract_value(
            text,
            aliases,
        )

    # IMPORTANT:
    # Return the features in exactly the same order
    # used when the Random Forest was trained.
    return {
        feature: features.get(feature)
        for feature in FEATURE_COLUMNS
    }