from typing import Any


def build_patient_context(
    current_report: str,
    patient_description: str = "",
    previous_reports: list[dict[str, Any]] | None = None,
    previous_diagnoses: list[str] | None = None,
    previous_prescriptions: list[dict[str, Any]] | None = None,
    relevant_history: list[str] | None = None,
) -> dict[str, Any]:
    """
    Build a structured context from the patient's current
    report and relevant historical information.
    """

    return {
        "current_report": current_report.strip(),
        "patient_description": patient_description.strip(),
        "previous_reports": previous_reports or [],
        "previous_diagnoses": previous_diagnoses or [],
        "previous_prescriptions": previous_prescriptions or [],
        "relevant_history": relevant_history or [],
    }
