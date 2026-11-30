from pathlib import Path
from typing import Any

import joblib
import numpy as np


MODEL_PATH = (
    Path(__file__).resolve().parent / "RandomForest_model.pkl"
)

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


class RandomForestMedicalModel:
    """
    Wrapper around the trained Random Forest medical model.

    Model labels:
        0 -> Normal
        1 -> Abnormal
    """

    def __init__(self):
        if not MODEL_PATH.exists():
            raise FileNotFoundError(
                f"Random Forest model not found: {MODEL_PATH}"
            )

        self.model = joblib.load(MODEL_PATH)

        expected_features = getattr(
            self.model,
            "n_features_in_",
            None,
        )

        if expected_features != len(FEATURE_COLUMNS):
            raise ValueError(
                f"Model expects {expected_features} features, "
                f"but the application provides "
                f"{len(FEATURE_COLUMNS)} features."
            )

    def predict(
        self,
        features: dict[str, Any],
    ) -> dict[str, Any]:
        """
        Run prediction using the extracted medical features.
        """

        missing_features = [
            feature
            for feature in FEATURE_COLUMNS
            if features.get(feature) is None
        ]

        if missing_features:
            raise ValueError(
                "Missing required medical features: "
                + ", ".join(missing_features)
            )

        feature_values = [
            float(features[feature])
            for feature in FEATURE_COLUMNS
        ]

        input_data = np.array(
            [feature_values],
            dtype=float,
        )

        prediction = self.model.predict(input_data)[0]

        prediction = int(prediction)

        if prediction == 1:
            status = "Abnormal"
        else:
            status = "Normal"

        confidence = None

        if hasattr(self.model, "predict_proba"):
            probabilities = self.model.predict_proba(
                input_data
            )[0]

            class_probabilities = {
                int(class_label): float(probability)
                for class_label, probability
                in zip(
                    self.model.classes_,
                    probabilities,
                )
            }

            confidence = class_probabilities.get(
                prediction
            )

        return {
            "prediction": prediction,
            "status": status,
            "confidence": confidence,
            "features": {
                feature: float(features[feature])
                for feature in FEATURE_COLUMNS
            },
        }


_model: RandomForestMedicalModel | None = None


def get_random_forest_model() -> RandomForestMedicalModel:
    """
    Loads the model on first use. The .pkl isn't in git, and the model is
    internal-only (DECISIONS D2), so a missing file must not stop the
    service from starting; callers turn the error into HTTP 503.
    """
    global _model

    if _model is None:
        _model = RandomForestMedicalModel()

    return _model
