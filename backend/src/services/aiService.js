const axios = require("axios");

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";

const checkAIServiceHealth = async () => {
  try {
    const response = await axios.get(`${AI_SERVICE_URL}/health`, {
      timeout: 5000,
    });

    return response.data;
  } catch (error) {
    const serviceError = new Error("AI service is currently unavailable");

    serviceError.statusCode = 503;
    serviceError.details = error.message;

    throw serviceError;
  }
};

module.exports = {
  checkAIServiceHealth,
};
