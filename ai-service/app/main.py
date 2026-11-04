
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field

from app.services.report_analyzer import build_patient_context
from app.services.feature_extractor import extract_numeric_features
from app.services.comparison_engine import compare_medical_features
from app.services.reference_range_validator import validate_test_results
from app.models.random_forest_model import random_forest_model
from app.services.feature_extractor import extract_numeric_features
from app.models.random_forest_model import random_forest_model
from fastapi import HTTPException
from app.services.diet_service import generate_personalized_diet

app = FastAPI(
    title="Arogya Mitra AI Service",
    description="AI service for medical report analysis and personalized healthcare assistance",
    version="1.0.0",
)


class LabTestResult(BaseModel):
    name: str = Field(..., min_length=1)
    value: float | None = None
    unit: str | None = None

    # Reference limits copied from a verified lab report.
    reference_min: float | None = None
    reference_max: float | None = None

    # Set False when the lab specifies an exclusive boundary.
    lower_inclusive: bool = True
    upper_inclusive: bool = True

    # Optional unit expected by the source reference interval.
    expected_unit: str | None = None


class AnalyzeReportRequest(BaseModel):
    # Current report is required.
    current_report: str = Field(..., min_length=1)

    patient_description: str = ""

    previous_reports: list[dict[str, Any]] = Field(
        default_factory=list
    )
    previous_diagnoses: list[str] = Field(
        default_factory=list
    )
    previous_prescriptions: list[dict[str, Any]] = Field(
        default_factory=list
    )
    relevant_history: list[str] = Field(
        default_factory=list
    )

    # Optional confirmed previous ML features.
    previous_features: dict[str, Any] | None = None

    # Optional verified lab results from the current report.
    # Supports tests beyond the eight ML features.
    lab_results: list[LabTestResult] = Field(
        default_factory=list
    )


class GenerateDietRequest(BaseModel):
    current_report: str = Field(..., min_length=1)
    model_prediction: dict[str, Any] | None = None
    patient_details: dict[str, Any] = Field(default_factory=dict)
    previous_reports: list[str] = Field(default_factory=list)
    previous_diagnoses: list[str] = Field(default_factory=list)
    previous_prescriptions: list[str] = Field(default_factory=list)
    food_preferences: list[str] = Field(default_factory=list)
    allergies: list[str] = Field(default_factory=list)

@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "Arogya Mitra AI Service",
    }


@app.post("/analyze-report")
def analyze_report(request: AnalyzeReportRequest):

    # 1. Build patient context.
    context = build_patient_context(
        current_report=request.current_report,
        patient_description=request.patient_description,
        previous_reports=request.previous_reports,
        previous_diagnoses=request.previous_diagnoses,
        previous_prescriptions=request.previous_prescriptions,
        relevant_history=request.relevant_history,
    )

    # 2. Extract the eight features used by the existing model.
    current_features = extract_numeric_features(
        request.current_report
    )

    # 3. Compare previous features if supplied.
    comparison = compare_medical_features(
        previous_features=request.previous_features,
        current_features=current_features,
    )

    # 4. Validate verified laboratory results independently.
    lab_validation = validate_test_results(
        [
            test.model_dump()
            for test in request.lab_results
        ]
    )

    # 5. Run Random Forest only when all eight required
    # features are present. Never fill missing values with guesses.
    missing_features = [
        name
        for name, value in current_features.items()
        if value is None
    ]

    prediction = None

    if not missing_features:
        prediction_result = random_forest_model.predict(
            current_features
        )

        prediction = {
            "class": prediction_result["prediction"],
            "status": prediction_result["status"],
            "confidence": prediction_result["confidence"],
        }

    # 6. Return model results and lab validation separately.
    return {
        "status": "success",
        "message": "Report processing completed",

        "context": context,

        "current_features": current_features,

        "missing_model_features": missing_features,

        "previous_features": request.previous_features,

        "comparison": comparison,

        "prediction": prediction,

        "lab_validation": lab_validation,

        "medical_notice": (
            "Reference-range flags and ML predictions are "
            "supporting information, not a medical diagnosis."
        ),
    }



@app.post("/generate-diet")
def generate_diet(request: GenerateDietRequest):
    try:
        return generate_personalized_diet(
            current_report=request.current_report,
            model_prediction=request.model_prediction,
            patient_details=request.patient_details,
            previous_reports=request.previous_reports,
            previous_diagnoses=request.previous_diagnoses,
            previous_prescriptions=request.previous_prescriptions,
            food_preferences=request.food_preferences,
            allergies=request.allergies,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=502,
            detail=str(exc),
        ) from exc


class AnalyzeAndGenerateDietRequest(BaseModel):
    current_report: str = Field(..., min_length=1)
    patient_description: str = ""
    patient_details: dict[str, Any] = Field(default_factory=dict)

    previous_reports: list[str] = Field(default_factory=list)
    previous_diagnoses: list[str] = Field(default_factory=list)
    previous_prescriptions: list[str] = Field(default_factory=list)

    food_preferences: list[str] = Field(default_factory=list)
    allergies: list[str] = Field(default_factory=list)


@app.post("/analyze-and-generate-diet")
def analyze_and_generate_diet(
    request: AnalyzeAndGenerateDietRequest,
):
    # Extract the eight features required by the Random Forest.
    current_features = extract_numeric_features(
        request.current_report
    )

    missing_features = [
        name
        for name, value in current_features.items()
        if value is None
    ]

    # Never invent values to complete the model input.
    prediction = None

    if not missing_features:
        try:
            prediction_result = random_forest_model.predict(
                current_features
            )

            prediction = {
                "class": prediction_result["prediction"],
                "status": prediction_result["status"],
                "confidence": prediction_result["confidence"],
            }
        except (ValueError, TypeError) as exc:
            raise HTTPException(
                status_code=422,
                detail="The extracted model features are invalid.",
            ) from exc

    # Generate the diet using the current report and, when available,
    # the actual Random Forest prediction.
    try:
        diet_result = generate_personalized_diet(
            current_report=request.current_report,
            model_prediction=prediction,
            patient_details={
                **request.patient_details,
                "description": request.patient_description,
            },
            previous_reports=request.previous_reports,
            previous_diagnoses=request.previous_diagnoses,
            previous_prescriptions=request.previous_prescriptions,
            food_preferences=request.food_preferences,
            allergies=request.allergies,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=502,
            detail=str(exc),
        ) from exc

    return {
        "status": "success",
        "prediction": prediction,
        "missing_model_features": missing_features,
        "diet": diet_result,
        "medical_notice": (
            "The model prediction is not a medical diagnosis. "
            "Diet suggestions are informational and should be "
            "reviewed by a qualified healthcare professional "
            "when medical conditions or abnormal results are involved."
        ),
    }