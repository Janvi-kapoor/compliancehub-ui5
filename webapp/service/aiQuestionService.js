sap.ui.define([], () => {
    "use strict";

    const GEMINI_API_KEY = ""; // Paste your Gemini API key here later
    const API_KEY_MESSAGE = "Gemini API key is not configured yet. Add your key in webapp/service/aiQuestionService.js to generate live AI questions.";
    const QUESTION_FIELDS = [
        "QuestionId",
        "QuestionText",
        "OptionA",
        "OptionB",
        "OptionC",
        "OptionD",
        "CorrectOption",
        "Difficulty"
    ];

    function buildPrompt(oRequest) {
        const oInput = oRequest || {};
        const oOutputShape = {};
        QUESTION_FIELDS.forEach((sField) => {
            oOutputShape[sField] = "";
        });
        return [
            "Generate exactly " + oInput.totalQuestions + " compliance assessment questions.",
            "Policy title: " + String(oInput.policyTitle || ""),
            "Policy description: " + String(oInput.policyDescription || ""),
            "Difficulty preset: " + String(oInput.difficulty || "MIXED"),
            "Admin instructions: " + String(oInput.customPrompt || "Use the policy content and write clear, unambiguous questions."),
            "Return strict JSON only, in this shape: {\"questions\": [" +
                JSON.stringify(oOutputShape) + "]}.",
            "Each question must include exactly these fields: " + QUESTION_FIELDS.join(", ") + ".",
            "CorrectOption must be A, B, C, or D. Difficulty must be EASY, MEDIUM, or HARD.",
            "Do not include markdown fences or explanatory text."
        ].join("\n");
    }

    function parseResponse(sResponse, iExpectedCount) {
        const oResponse = JSON.parse(sResponse);
        const aQuestions = Array.isArray(oResponse) ? oResponse : oResponse.questions;
        if (!Array.isArray(aQuestions) || aQuestions.length !== iExpectedCount) {
            throw new Error("The AI response must contain exactly " + iExpectedCount + " questions.");
        }
        return aQuestions.map((oQuestion, iIndex) => {
            const oNormalized = {};
            QUESTION_FIELDS.forEach((sField) => {
                oNormalized[sField] = String(oQuestion[sField] || "").trim();
            });
            if (oNormalized.CorrectOption) {
                oNormalized.CorrectOption = oNormalized.CorrectOption.toUpperCase();
            }
            if (oNormalized.Difficulty) {
                oNormalized.Difficulty = oNormalized.Difficulty.toUpperCase();
            }
            if (!oNormalized.QuestionId) {
                oNormalized.QuestionId = "AI" + String(iIndex + 1).padStart(8, "0");
            }
            return oNormalized;
        });
    }

    async function generateQuestions(oRequest) {
        const sPrompt = buildPrompt(oRequest);
        if (!GEMINI_API_KEY) {
            return {
                configured: false,
                prompt: sPrompt,
                questions: [],
                message: API_KEY_MESSAGE
            };
        }
        return {
            configured: false,
            prompt: sPrompt,
            questions: [],
            message: "The Gemini request adapter is not configured yet."
        };
    }

    return {
        buildPrompt,
        parseResponse,
        generateQuestions
    };
});
