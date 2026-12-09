"""
Single adapter for calls to a hosted LLM (DECISIONS D5).

Everything that talks to the model goes through `get_llm()`, so the provider
can be swapped in one place. The API key is sent in a header, never in the
URL, so it can't leak into proxy or server logs.
"""

import json
import os
from typing import Any

import requests
from dotenv import load_dotenv

load_dotenv()


class LLMError(RuntimeError):
    """The model could not produce a usable answer."""


class GeminiClient:
    BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"

    def __init__(self, api_key: str, model: str, timeout: int = 60):
        self.api_key = api_key
        self.model = model
        self.timeout = timeout

    def generate(
        self,
        parts: list[dict[str, Any]],
        *,
        json_schema: dict[str, Any] | None = None,
        temperature: float = 0.1,
        max_output_tokens: int = 4096,
    ) -> str:
        """
        parts: [{"text": ...}] and/or
               [{"inline_data": {"mime_type": ..., "data": <base64>}}]
        Returns the model's text (JSON text when json_schema is given).
        """
        generation_config: dict[str, Any] = {
            "temperature": temperature,
            "maxOutputTokens": max_output_tokens,
        }

        if json_schema is not None:
            generation_config["responseMimeType"] = "application/json"
            generation_config["responseSchema"] = json_schema

        try:
            response = requests.post(
                f"{self.BASE_URL}/{self.model}:generateContent",
                headers={"x-goog-api-key": self.api_key},
                json={
                    "contents": [{"parts": parts}],
                    "generationConfig": generation_config,
                },
                timeout=self.timeout,
            )
        except requests.RequestException as exc:
            raise LLMError("The AI provider could not be reached.") from exc

        if not response.ok:
            raise LLMError(
                f"The AI provider returned HTTP {response.status_code}."
            )

        candidates = response.json().get("candidates", [])

        if not candidates:
            raise LLMError("The AI provider returned no answer.")

        text = "".join(
            part.get("text", "")
            for part in candidates[0].get("content", {}).get("parts", [])
            if isinstance(part, dict)
        ).strip()

        if not text:
            raise LLMError("The AI provider returned an empty answer.")

        return text

    def generate_json(self, parts, *, json_schema, **kwargs) -> Any:
        text = self.generate(parts, json_schema=json_schema, **kwargs)

        try:
            return json.loads(text)
        except json.JSONDecodeError as exc:
            raise LLMError("The AI provider returned malformed JSON.") from exc


def get_llm() -> GeminiClient:
    api_key = os.getenv("GEMINI_API_KEY")

    if not api_key:
        raise LLMError("GEMINI_API_KEY is not configured for the AI service.")

    return GeminiClient(
        api_key=api_key,
        model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash"),
    )
