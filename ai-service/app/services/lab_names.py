"""
Canonical codes for common lab tests, so the same test from different labs
("Hb", "Haemoglobin", "HGB") lines up in a patient's trends.

Matching is on the whole normalized name, never a substring: "HDL
Cholesterol" must not become "total_cholesterol" (audit item C9).
"""

import re

CANONICAL_TESTS: dict[str, dict] = {
    "hemoglobin": {"label": "Hemoglobin", "aliases": ["hemoglobin", "haemoglobin", "hb", "hgb"]},
    "hba1c": {"label": "HbA1c", "aliases": ["hba1c", "glycated hemoglobin", "glycated haemoglobin", "glycosylated hemoglobin", "a1c", "hemoglobin a1c"]},
    "fasting_glucose": {"label": "Fasting glucose", "aliases": ["fasting blood sugar", "fbs", "fasting glucose", "fasting plasma glucose", "fpg", "glucose fasting", "blood sugar fasting"]},
    "postprandial_glucose": {"label": "Post-meal glucose", "aliases": ["post prandial blood sugar", "ppbs", "postprandial glucose", "pp glucose", "glucose pp", "blood sugar pp", "post prandial glucose"]},
    "random_glucose": {"label": "Random glucose", "aliases": ["random blood sugar", "rbs", "random glucose", "glucose random"]},
    "total_cholesterol": {"label": "Total cholesterol", "aliases": ["total cholesterol", "cholesterol total", "serum cholesterol", "cholesterol"]},
    "ldl": {"label": "LDL cholesterol", "aliases": ["ldl", "ldl cholesterol", "ldl c", "low density lipoprotein", "cholesterol ldl"]},
    "hdl": {"label": "HDL cholesterol", "aliases": ["hdl", "hdl cholesterol", "hdl c", "high density lipoprotein", "cholesterol hdl"]},
    "triglycerides": {"label": "Triglycerides", "aliases": ["triglycerides", "triglyceride", "tg", "serum triglycerides"]},
    "vldl": {"label": "VLDL cholesterol", "aliases": ["vldl", "vldl cholesterol"]},
    "creatinine": {"label": "Creatinine", "aliases": ["creatinine", "serum creatinine", "s creatinine"]},
    "urea": {"label": "Urea", "aliases": ["urea", "blood urea", "serum urea"]},
    "bun": {"label": "Blood urea nitrogen", "aliases": ["bun", "blood urea nitrogen"]},
    "uric_acid": {"label": "Uric acid", "aliases": ["uric acid", "serum uric acid"]},
    "egfr": {"label": "eGFR", "aliases": ["egfr", "estimated gfr"]},
    "tsh": {"label": "TSH", "aliases": ["tsh", "thyroid stimulating hormone"]},
    "t3": {"label": "T3", "aliases": ["t3", "total t3", "triiodothyronine"]},
    "t4": {"label": "T4", "aliases": ["t4", "total t4", "thyroxine"]},
    "vitamin_d": {"label": "Vitamin D", "aliases": ["vitamin d", "25 oh vitamin d", "25 hydroxy vitamin d", "vitamin d 25 hydroxy", "vit d"]},
    "vitamin_b12": {"label": "Vitamin B12", "aliases": ["vitamin b12", "b12", "vit b12", "cyanocobalamin"]},
    "alt": {"label": "ALT (SGPT)", "aliases": ["alt", "sgpt", "alanine aminotransferase", "alt sgpt", "sgpt alt"]},
    "ast": {"label": "AST (SGOT)", "aliases": ["ast", "sgot", "aspartate aminotransferase", "ast sgot", "sgot ast"]},
    "alp": {"label": "Alkaline phosphatase", "aliases": ["alkaline phosphatase", "alp"]},
    "bilirubin_total": {"label": "Total bilirubin", "aliases": ["total bilirubin", "bilirubin total", "serum bilirubin total"]},
    "wbc": {"label": "WBC count", "aliases": ["wbc", "total wbc count", "total leucocyte count", "tlc", "white blood cells", "wbc count"]},
    "rbc": {"label": "RBC count", "aliases": ["rbc", "rbc count", "red blood cells", "total rbc count"]},
    "platelets": {"label": "Platelets", "aliases": ["platelets", "platelet count", "plt"]},
    "esr": {"label": "ESR", "aliases": ["esr", "erythrocyte sedimentation rate"]},
    "crp": {"label": "CRP", "aliases": ["crp", "c reactive protein"]},
    "sodium": {"label": "Sodium", "aliases": ["sodium", "na", "serum sodium"]},
    "potassium": {"label": "Potassium", "aliases": ["potassium", "k", "serum potassium"]},
    "calcium": {"label": "Calcium", "aliases": ["calcium", "serum calcium", "ca"]},
    "ferritin": {"label": "Ferritin", "aliases": ["ferritin", "serum ferritin"]},
    "iron": {"label": "Iron", "aliases": ["iron", "serum iron"]},
}


def normalize_name(name: str) -> str:
    text = name.lower().replace("&", " and ")
    text = re.sub(r"\([^)]*\)", " ", text)  # drop "(serum)" style qualifiers
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


_ALIAS_TO_CODE = {
    normalize_name(alias): code
    for code, spec in CANONICAL_TESTS.items()
    for alias in spec["aliases"]
}


def canonical_code(name: str | None) -> str | None:
    if not name:
        return None

    return _ALIAS_TO_CODE.get(normalize_name(name))


def label_for(code: str | None) -> str | None:
    return CANONICAL_TESTS.get(code, {}).get("label") if code else None
