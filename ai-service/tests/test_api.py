from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_analyze_report_skips_model_when_features_missing():
    response = client.post(
        "/analyze-report",
        json={
            "current_report": "Hemoglobin: 11",
            "lab_results": [
                {"name": "Hemoglobin", "value": 11, "unit": "g/dL",
                 "expected_unit": "g/dL", "reference_min": 12,
                 "reference_max": 16},
            ],
        },
    )
    body = response.json()

    assert response.status_code == 200
    assert body["prediction"] is None
    assert "age" in body["missing_model_features"]
    assert body["lab_validation"][0]["flag"] == "LOW"
    assert "not a medical diagnosis" in body["medical_notice"]


def test_analyze_report_rejects_empty_report():
    response = client.post("/analyze-report", json={"current_report": ""})
    assert response.status_code == 422
