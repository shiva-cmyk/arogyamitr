
import os
from typing import Any

import requests
from dotenv import load_dotenv


load_dotenv()


GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

GEMINI_URL = (
    f"https://generativelanguage.googleapis.com/v1beta/models/"
    f"{GEMINI_MODEL}:generateContent"
)


def generate_personalized_diet(
    current_report: str,
    model_prediction: dict[str, Any] | None = None,
    patient_details: dict[str, Any] | None = None,
    previous_reports: list[str] | None = None,
    previous_diagnoses: list[str] | None = None,
    previous_prescriptions: list[str] | None = None,
    food_preferences: list[str] | None = None,
    allergies: list[str] | None = None,
) -> dict[str, Any]:
    """
    Generate a personalized diet plan from current report text
    and optional patient history.

    This function does not diagnose disease or change medication.
    """

    if not current_report or not current_report.strip():
        raise ValueError("Current medical report text is required.")

    if not GEMINI_API_KEY:
        raise RuntimeError(
            "GEMINI_API_KEY is missing from the AI service .env file."
        )

    patient_context = {
        "patient_details": patient_details or {},
        "model_prediction": model_prediction,
        "previous_reports": previous_reports or [],
        "previous_diagnoses": previous_diagnoses or [],
        "previous_prescriptions": previous_prescriptions or [],
        "food_preferences": food_preferences or [],
        "allergies": allergies or [],
    }

    prompt = f"""
You are a cautious nutrition-support assistant for the Arogya Mitra
healthcare application.

CURRENT MEDICAL REPORT:
{current_report}

OPTIONAL PATIENT CONTEXT:
{patient_context}

TASK:
Create a practical, personalized diet plan based on the information
provided.

Requirements:
1. Prioritize the current report. Use previous reports only as context.
2. Clearly distinguish recorded medical diagnoses from ML predictions.
3. A model prediction of Normal or Abnormal is not a medical diagnosis.
4. Do not infer a specific disease from an Abnormal prediction alone.
5. Do not invent laboratory values, reference ranges, diagnoses, or
   medication instructions.
6. Respect known allergies and food preferences.
7. If important information is missing, state the limitation and keep
   advice general rather than guessing.
8. Provide practical meal suggestions, hydration guidance, and reasonable
   food substitutions.
9. Do not prescribe supplements, extreme diets, or medication changes.
10. If a result or medical history suggests a potentially serious concern,
    advise consultation with a qualified healthcare professional.
11. Explain that diet suggestions are informational and not a substitute
    for medical advice.
12. Do not claim that the ML model proves a health condition.

Return a clear response with these sections:
- Summary of the information considered
- Breakfast
- Mid-morning option
- Lunch
- Evening snack
- Dinner
- Foods to limit, if justified by the supplied information
- Personalization notes and uncertainties
- When to consult a healthcare professional

Do not fabricate certainty when the available information is insufficient.
"""

    response = requests.post(
        GEMINI_URL,
        params={"key": GEMINI_API_KEY},
        json={
            "contents": [
                {
                    "parts": [{"text": prompt}]
                }
            ],
            "generationConfig": {
                "temperature": 0.3,
                "maxOutputTokens": 1800,
            },
        },
        timeout=45,
    )

    if not response.ok:
        raise RuntimeError(
            f"Gemini request failed with HTTP {response.status_code}."
        )

    data = response.json()
    candidates = data.get("candidates", [])

    if not candidates:
        raise RuntimeError(
            "Gemini did not return a diet plan. Please try again."
        )

    parts = candidates[0].get("content", {}).get("parts", [])
    diet_plan = "\n".join(
        part["text"]
        for part in parts
        if isinstance(part, dict) and part.get("text")
    ).strip()

    if not diet_plan:
        raise RuntimeError("The generated diet plan was empty.")

    return {
        "status": "success",
        "diet_plan": diet_plan,
        "used_previous_information": bool(
            previous_reports
            or previous_diagnoses
            or previous_prescriptions
        ),
        "medical_notice": (
            "This diet plan is informational, not a diagnosis or "
            "a substitute for advice from a qualified healthcare professional."
        ),
    }