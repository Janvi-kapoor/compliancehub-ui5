sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "com/va/zvaadmindash/service/vendorNotifications",
    "com/va/zvaadmindash/service/assessmentStore"
], (Controller, JSONModel, MessageBox, MessageToast, vendorNotifications, assessmentStore) => {
    "use strict";

    const ASSESSMENT_DURATION_SECONDS = 10 * 60;
    const QUESTION_COUNT = 10;
    const SUBMISSION_TIMEOUT_MS = 30000;

    function waitForSubmissionOperation(promise, sOperation, iTimeoutMs) {
        const iTimeout = iTimeoutMs || SUBMISSION_TIMEOUT_MS;
        let iTimeoutId;
        const oTimeout = new Promise((resolve, reject) => {
            iTimeoutId = window.setTimeout(
                () => reject(new Error(
                    sOperation + " timed out after " + Math.ceil(iTimeout / 1000) + " seconds."
                )),
                iTimeout
            );
        });
        return Promise.race([promise, oTimeout]).finally(() => {
            window.clearTimeout(iTimeoutId);
        });
    }

    function createClientEvaluationId() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") {
            return window.crypto.randomUUID();
        }
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (sCharacter) => {
            const iRandom = Math.floor(Math.random() * 16);
            return (sCharacter === "x" ? iRandom : (iRandom & 0x3) | 0x8).toString(16);
        });
    }

    function escapeODataLiteral(sValue) {
        return String(sValue || "").replace(/'/g, "''");
    }

    function toSentenceCase(sValue) {
        return String(sValue || "")
            .toLowerCase()
            .replace(/\bsap\b/gi, "SAP")
            .replace(/^(\s*.)/, (sFirstCharacter) => sFirstCharacter.toUpperCase());
    }

    function shuffle(aItems) {
        const aShuffled = Array.isArray(aItems) ? aItems.slice() : [];
        for (let iIndex = aShuffled.length - 1; iIndex > 0; iIndex -= 1) {
            const iRandomIndex = Math.floor(Math.random() * (iIndex + 1));
            [aShuffled[iIndex], aShuffled[iRandomIndex]] =
                [aShuffled[iRandomIndex], aShuffled[iIndex]];
        }
        return aShuffled;
    }

    function formatTime(iSeconds) {
        const iMinutes = Math.floor(iSeconds / 60);
        const iRemainingSeconds = iSeconds % 60;
        return String(iMinutes).padStart(2, "0") + ":" +
            String(iRemainingSeconds).padStart(2, "0");
    }

    return Controller.extend("com.va.zvaadmindash.controller.Assessment", {
        onInit() {
            this.getView().setModel(new JSONModel({
                loading: false,
                error: "",
                questionsLoaded: false,
                policyId: "",
                passScore: null,
                attemptNo: 1,
                policyTitle: "",
                policyCategory: "",
                policyPillText: "",
                questionCount: 0,
                questions: [],
                currentQuestion: null,
                currentQuestionAnswered: false,
                currentQuestionIndex: 0,
                questionNumber: 1,
                steps: [],
                answers: {},
                answeredCount: 0,
                progressPercent: 0,
                isLastQuestion: false,
                canGoPrevious: false,
                timeRemaining: "10:00",
                secondsRemaining: ASSESSMENT_DURATION_SECONDS,
                isTimeLow: false,
                expired: false,
                submitting: false,
                blocked: false,
                blockedMessage: ""
            }), "quiz");

            const oAppModel = this.getOwnerComponent().getModel("app");
            if (oAppModel) {
                this.getView().setModel(oAppModel, "app");
            }

            this._router = this.getOwnerComponent().getRouter();
            this._route = this._router.getRoute("RouteAssessment");
            this._route.attachPatternMatched(this._onRouteMatched, this);
        },

        onExit() {
            if (this._route) {
                this._route.detachPatternMatched(this._onRouteMatched, this);
            }
            this._clearTimer();
            this._removeNavigationGuards();
            this._destroyBindings();
            vendorNotifications.destroy(this);
        },

        onToggleNotifications(oEvent) {
            vendorNotifications.toggle(this, oEvent);
        },

        onMarkNotificationRead(oEvent) {
            vendorNotifications.markAsRead(this, oEvent);
        },

        onAfterRendering() {
            if (!this._initialScrollDone) {
                this._scrollToTop();
                this._initialScrollDone = true;
            }
        },

        _scrollToTop() {
            const oPage = this.byId("page");
            if (oPage) {
                oPage.scrollTo(0, 0);
            }
            window.scrollTo(0, 0);
        },

        _onRouteMatched(oEvent) {
            this._scrollToTop();
            const oAppModel = this.getOwnerComponent().getModel("app");
            const sVendorId = oAppModel && oAppModel.getProperty("/vendorId");
            const sPolicyId = oEvent.getParameter("arguments").policyId;

            if (!sVendorId || oAppModel.getProperty("/screen") !== "vendor") {
                this._router.navTo("RouteLogin", {}, true);
                return;
            }

            this.getView().setModel(oAppModel, "app");
            this._loadAssessment(sPolicyId);
        },

        _destroyBindings() {
            (this._bindings || []).forEach((oBinding) => oBinding.destroy());
            this._bindings = [];
        },

        async _loadAssessment(sPolicyId) {
            this._clearTimer();
            this._removeNavigationGuards();
            this._destroyBindings();
            const oQuiz = this.getView().getModel("quiz");
            const oModel = this.getView().getModel();
            const iRequestId = (this._requestId || 0) + 1;
            this._requestId = iRequestId;

            oQuiz.setData({
                loading: true,
                error: "",
                questionsLoaded: false,
                policyId: sPolicyId,
                passScore: null,
                attemptNo: 1,
                policyTitle: "",
                policyCategory: "",
                policyPillText: "Policy ID: " + sPolicyId,
                questionCount: 0,
                questions: [],
                currentQuestion: null,
                currentQuestionAnswered: false,
                currentQuestionIndex: 0,
                questionNumber: 1,
                steps: [],
                answers: {},
                answeredCount: 0,
                progressPercent: 0,
                isLastQuestion: false,
                canGoPrevious: false,
                timeRemaining: formatTime(ASSESSMENT_DURATION_SECONDS),
                secondsRemaining: ASSESSMENT_DURATION_SECONDS,
                isTimeLow: false,
                expired: false,
                submitting: false,
                blocked: false,
                blockedMessage: ""
            });

            if (!oModel) {
                oQuiz.setProperty("/error", "The SAP OData service is not available. Return to the portal and try again.");
                oQuiz.setProperty("/loading", false);
                return;
            }

            const sPolicyKey = escapeODataLiteral(sPolicyId);
            const sVendorKey = escapeODataLiteral(
                this.getOwnerComponent().getModel("app").getProperty("/vendorId")
            );
            const oEvaluationsBinding = oModel.bindList(
                "/Evaluation",
                undefined,
                undefined,
                undefined,
                {
                    $select: "VendorId,PolicyId,AttemptNo,ResultStatus",
                    $filter: "VendorId eq '" + sVendorKey +
                        "' and PolicyId eq '" + sPolicyKey + "'",
                    $$groupId: "$direct"
                }
            );
            this._bindings = [oEvaluationsBinding];

            try {
                const aEvaluationContexts = await oEvaluationsBinding.requestContexts(0, 1000);
                if (iRequestId !== this._requestId) {
                    return;
                }
                const aEvaluations = aEvaluationContexts.map((oContext) => oContext.getObject());
                let aLocalEvaluations = [];
                try {
                    aLocalEvaluations = assessmentStore.readAll().filter((oEvaluation) =>
                        oEvaluation.vendorId === sVendorKey.replace(/''/g, "'") &&
                        oEvaluation.policyId === sPolicyKey.replace(/''/g, "'")
                    );
                } catch (oStorageError) {
                    // eslint-disable-next-line no-console
                    console.error("Could not read local assessment attempts:", oStorageError);
                    this.getOwnerComponent().getModel("app").setProperty(
                        "/assessmentPersistenceError",
                        oStorageError.message
                    );
                }
                const bAlreadyPassed = aEvaluations.some((oEvaluation) =>
                    String(oEvaluation.ResultStatus || "").toUpperCase() === "PASS"
                ) || aLocalEvaluations.some((oEvaluation) => oEvaluation.resultStatus === "PASS");
                const iAttemptsUsed = Math.max(
                    0,
                    ...aEvaluations.map((oEvaluation) => Number(oEvaluation.AttemptNo) || 0),
                    ...aLocalEvaluations.map((oEvaluation) => oEvaluation.attemptNo)
                );
                if (bAlreadyPassed || iAttemptsUsed >= 3) {
                    oQuiz.setProperty(
                        "/blockedMessage",
                        bAlreadyPassed
                            ? "You have already passed this policy."
                            : "Blocked - Review required. Please contact the compliance team."
                    );
                    oQuiz.setProperty("/blocked", true);
                    return;
                }
                oQuiz.setProperty("/attemptNo", iAttemptsUsed + 1);

                const oPolicyBinding = oModel.bindContext(
                    "/Policy('" + sPolicyKey + "')",
                    undefined,
                    {
                        $select: "PolicyId,Title,PassScore,Category",
                        $$groupId: "$direct"
                    }
                );
                // VendorQuestion is the backend's approved-only, vendor-safe projection.
                const oQuestionBinding = oModel.bindList(
                    "/VendorQuestion",
                    undefined,
                    undefined,
                    undefined,
                    {
                        $select: "PolicyId,QuestionId,QuestionText,OptionA,OptionB,OptionC,OptionD,Difficulty",
                        $filter: "PolicyId eq '" + sPolicyKey + "'",
                        $$groupId: "$direct"
                    }
                );
                this._bindings.push(oPolicyBinding, oQuestionBinding);
                const [oPolicy, aQuestionContexts] = await Promise.all([
                    oPolicyBinding.requestObject(),
                    oQuestionBinding.requestContexts(0, 1000)
                ]);
                if (iRequestId !== this._requestId) {
                    return;
                }
                if (!oPolicy) {
                    throw new Error("The requested policy was not found.");
                }

                const aAvailableQuestions = shuffle(aQuestionContexts.map((oContext) => {
                    const oQuestion = oContext.getObject();
                    const aOptionKeys = ["A", "B", "C", "D"];
                    const aOptionValues = [
                        oQuestion.OptionA,
                        oQuestion.OptionB,
                        oQuestion.OptionC,
                        oQuestion.OptionD
                    ];
                    return {
                        id: String(oQuestion.QuestionId),
                        text: oQuestion.QuestionText || "",
                        options: aOptionKeys.map((sKey, iIndex) => {
                            const sText = aOptionValues[iIndex] || "";
                            return {
                                key: sKey,
                                label: sKey + ")",
                                text: sText,
                                accessibleText: sKey + ") " + sText,
                                selected: false
                            };
                        })
                    };
                }));
                if (!aAvailableQuestions.length) {
                    throw new Error("No approved questions are available for this policy.");
                }
                const aRandomized = aAvailableQuestions.slice(0, QUESTION_COUNT);

                oQuiz.setProperty("/policyTitle", oPolicy.Title || "");
                oQuiz.setProperty("/policyCategory", oPolicy.Category || "");
                oQuiz.setProperty("/passScore", Number(oPolicy.PassScore));
                oQuiz.setProperty("/questionCount", aRandomized.length);
                oQuiz.setProperty(
                    "/policyPillText",
                    "Policy ID: " + sPolicyId + " · " + toSentenceCase(oPolicy.Title || "")
                );
                oQuiz.setProperty("/questions", aRandomized);
                oQuiz.setProperty("/steps", aRandomized.map((oQuestion, iIndex) => ({
                    number: iIndex + 1,
                    index: iIndex,
                    questionId: oQuestion.id,
                    current: false,
                    answered: false
                })));
                oQuiz.setProperty("/questionsLoaded", true);
                this._showQuestion(0);
                this._startTimer();
                this._installNavigationGuards();
            } catch (oError) {
                if (iRequestId !== this._requestId) {
                    return;
                }
                const iStatus = oError && (oError.status ||
                    (oError.response && oError.response.statusCode));
                const sError = oError && oError.message ? oError.message : String(oError);
                const bAuthenticationRequired = iStatus === 401 || iStatus === 403 ||
                    /unauthorized|forbidden|authentication|\b401\b|\b403\b/i.test(sError);
                const bAvailabilityError =
                    /not found|approved questions|available questions|cannot be started/i.test(sError);
                oQuiz.setProperty(
                    "/error",
                    bAuthenticationRequired
                        ? "The SAP backend requires authentication to load this assessment."
                        : bAvailabilityError
                            ? sError
                            : "Questions could not be loaded from SAP. Check your connection and try again."
                );
            } finally {
                if (iRequestId === this._requestId) {
                    oQuiz.setProperty("/loading", false);
                    this._destroyBindings();
                }
            }
        },

        _showQuestion(iQuestionIndex) {
            const oQuiz = this.getView().getModel("quiz");
            const aQuestions = oQuiz.getProperty("/questions") || [];
            const iQuestionCount = aQuestions.length;
            if (iQuestionIndex < 0 || iQuestionIndex >= iQuestionCount) {
                return;
            }

            const aAnswers = oQuiz.getProperty("/answers") || {};
            const oCurrentQuestion = aQuestions[iQuestionIndex];
            const aUpdatedQuestions = aQuestions.map((oQuestion) => {
                const sSelectedOption = aAnswers[oQuestion.id];
                return {
                    ...oQuestion,
                    options: oQuestion.options.map((oOption) => ({
                        ...oOption,
                        selected: oOption.key === sSelectedOption
                    }))
                };
            });
            const aSteps = aUpdatedQuestions.map((oQuestion, iIndex) => ({
                number: iIndex + 1,
                index: iIndex,
                questionId: oQuestion.id,
                current: iIndex === iQuestionIndex,
                answered: Boolean(aAnswers[oQuestion.id])
            }));

            oQuiz.setProperty("/questions", aUpdatedQuestions);
            oQuiz.setProperty("/steps", aSteps);
            oQuiz.setProperty("/currentQuestion", aUpdatedQuestions[iQuestionIndex]);
            oQuiz.setProperty(
                "/currentQuestionAnswered",
                Boolean(aAnswers[oCurrentQuestion.id])
            );
            oQuiz.setProperty("/currentQuestionIndex", iQuestionIndex);
            oQuiz.setProperty("/questionNumber", iQuestionIndex + 1);
            oQuiz.setProperty("/questionCount", iQuestionCount);
            oQuiz.setProperty("/answeredCount", aQuestions.filter((oQuestion) =>
                Boolean(aAnswers[oQuestion.id])
            ).length);
            oQuiz.setProperty("/progressPercent", Math.round((iQuestionIndex + 1) * 100 / iQuestionCount));
            oQuiz.setProperty("/isLastQuestion", iQuestionIndex === iQuestionCount - 1);
            oQuiz.setProperty("/canGoPrevious", iQuestionIndex > 0);
        },

        _saveAnswer(sQuestionId, sOptionKey) {
            const oQuiz = this.getView().getModel("quiz");
            const sNormalizedOptionKey = String(sOptionKey || "").trim().toUpperCase();
            if (oQuiz.getProperty("/expired") || oQuiz.getProperty("/submitting") ||
                !sQuestionId || !/^[A-D]$/.test(sNormalizedOptionKey)) {
                return;
            }
            const aAnswers = { ...(oQuiz.getProperty("/answers") || {}) };
            aAnswers[sQuestionId] = sNormalizedOptionKey;
            oQuiz.setProperty("/answers", aAnswers);
            const aQuestions = oQuiz.getProperty("/questions") || [];
            oQuiz.setProperty("/answeredCount", aQuestions.filter((oQuestion) =>
                Boolean(aAnswers[oQuestion.id])
            ).length);
            this._showQuestion(oQuiz.getProperty("/currentQuestionIndex"));
        },

        onSelectOption(oEvent) {
            const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
            const oContext = oItem.getBindingContext("quiz");
            const oOption = oContext && oContext.getObject();
            const oQuestion = this.getView().getModel("quiz").getProperty("/currentQuestion");
            if (oOption && oQuestion) {
                this._saveAnswer(oQuestion.id, oOption.key);
            }
        },

        onPreviousQuestion() {
            const oQuiz = this.getView().getModel("quiz");
            if (oQuiz.getProperty("/expired") || oQuiz.getProperty("/submitting")) {
                return;
            }
            this._showQuestion(oQuiz.getProperty("/currentQuestionIndex") - 1);
        },

        onNextQuestion() {
            const oQuiz = this.getView().getModel("quiz");
            if (oQuiz.getProperty("/expired") || oQuiz.getProperty("/submitting")) {
                return;
            }
            if (oQuiz.getProperty("/isLastQuestion")) {
                this._confirmSubmit();
                return;
            }
            this._showQuestion(oQuiz.getProperty("/currentQuestionIndex") + 1);
        },

        onStepDotPress(oEvent) {
            const oContext = oEvent.getSource().getBindingContext("quiz");
            const oQuiz = this.getView().getModel("quiz");
            if (!oContext || oQuiz.getProperty("/expired") || oQuiz.getProperty("/submitting")) {
                return;
            }
            this._showQuestion(oContext.getProperty("index"));
        },

        _confirmSubmit() {
            const oQuiz = this.getView().getModel("quiz");
            if (oQuiz.getProperty("/submitting") || oQuiz.getProperty("/blocked")) {
                return;
            }
            const iQuestionCount = (oQuiz.getProperty("/questions") || []).length;
            const iUnanswered = Math.max(0, iQuestionCount - oQuiz.getProperty("/answeredCount"));
            MessageBox.confirm(
                "You have " + iUnanswered + " unanswered question" +
                    (iUnanswered === 1 ? "" : "s") + ". Submit this assessment?",
                {
                    title: "Confirm submission",
                    actions: ["Review Answers", "Submit Assessment"],
                    emphasizedAction: "Submit Assessment",
                    styleClass: "zvaConfirmModal",
                    onClose: (sAction) => {
                        if (sAction === "Submit Assessment") {
                            return this._submitEvaluation(false);
                        }
                        return undefined;
                    }
                }
            );
        },

        onSubmitAssessment() {
            if (this.getView().getModel("quiz").getProperty("/expired")) {
                this._submitEvaluation(true);
                return;
            }
            this._confirmSubmit();
        },

        async _submitEvaluation(bTimedOut) {
            const oQuiz = this.getView().getModel("quiz");
            if (oQuiz.getProperty("/submitting") || oQuiz.getProperty("/blocked")) {
                return;
            }
            oQuiz.setProperty("/submitting", true);
            if (bTimedOut) {
                oQuiz.setProperty("/expired", true);
                this._clearTimer();
            }

            try {
                const oAppModel = this.getOwnerComponent().getModel("app");
                if (!oAppModel) {
                    throw new Error("The assessment session is no longer available.");
                }
                const sVendorId = String(oAppModel.getProperty("/vendorId") || "");
                const sPolicyId = String(oQuiz.getProperty("/policyId") || "");
                const aQuestions = oQuiz.getProperty("/questions") || [];
                const iTotalQuestions = aQuestions.length;
                const mAnswers = oQuiz.getProperty("/answers") || {};
                const iAttemptedCount = aQuestions.filter((oQuestion) =>
                    Boolean(mAnswers[oQuestion.id])
                ).length;
                const iAttemptNo = Number(oQuiz.getProperty("/attemptNo"));
                if (!sVendorId || !sPolicyId || !iTotalQuestions ||
                    !Number.isInteger(iAttemptNo) || iAttemptNo < 1) {
                    throw new Error("Assessment details are incomplete. Reload the assessment and try again.");
                }
                const oModel = this.getView().getModel();
                if (!oModel) {
                    throw new Error("The SAP OData service is not available.");
                }

                const iCorrectCount = await this._countCorrectAnswers(
                    oModel,
                    sPolicyId,
                    aQuestions,
                    mAnswers
                );
                const nPassScore = Number(oQuiz.getProperty("/passScore"));
                if (!Number.isFinite(nPassScore) || nPassScore < 0 || nPassScore > 100) {
                    throw new Error("The policy has no valid pass-score threshold.");
                }
                const nScorePercentage = iTotalQuestions
                    ? Math.round(iCorrectCount * 10000 / iTotalQuestions) / 100
                    : 0;
                const sClientEvaluationId = createClientEvaluationId();
                const oSummary = {
                    evalId: sClientEvaluationId,
                    clientEvalId: sClientEvaluationId,
                    vendorId: sVendorId,
                    policyId: sPolicyId,
                    policyTitle: oQuiz.getProperty("/policyTitle") || "",
                    category: oQuiz.getProperty("/policyCategory") || "",
                    attemptNo: iAttemptNo,
                    attemptedCount: iAttemptedCount,
                    totalQuestions: iTotalQuestions,
                    correctCount: iCorrectCount,
                    scorePercentage: nScorePercentage,
                    passScore: nPassScore,
                    resultStatus: nScorePercentage >= nPassScore ? "PASS" : "FAIL",
                    submissionStatus: "Submitted",
                    submittedAt: new Date().toISOString(),
                    clientScored: true
                };
                oAppModel.setProperty("/lastAssessmentSummary", oSummary);
                oAppModel.setProperty("/assessmentPersistenceError", "");
                try {
                    oAppModel.setProperty(
                        "/assessmentRecords",
                        assessmentStore.save(oSummary)
                    );
                } catch (oStorageError) {
                    // eslint-disable-next-line no-console
                    console.error("Could not save assessment locally:", oStorageError);
                    oAppModel.setProperty(
                        "/assessmentPersistenceError",
                        "This result could not be saved in this browser. Keep this page open to view it."
                    );
                    MessageToast.show("Result calculated, but local assessment storage is unavailable.");
                }
                this._clearTimer();
                this._allowExit = true;
                this._removeNavigationGuards();
                this._router.navTo(
                    "RouteResult",
                    { evalId: sClientEvaluationId },
                    true
                );
            } catch (oError) {
                const sMessage = oError && oError.message ? oError.message : String(oError);
                // Submission failures must include the original backend error for diagnosis.
                // eslint-disable-next-line no-console
                console.error("Assessment submission failed:", oError);
                MessageBox.error("Could not submit the assessment: " + sMessage, {
                    styleClass: "zvaExitConfirm"
                });
            } finally {
                oQuiz.setProperty("/submitting", false);
            }
        },

        async _countCorrectAnswers(oModel, sPolicyId, aQuestions, mAnswers) {
            const aQuestionIds = aQuestions.map((oQuestion) =>
                String(oQuestion.id || "")
            ).filter(Boolean);
            if (!aQuestionIds.length) {
                return 0;
            }
            const sQuestionFilter = aQuestionIds.map((sQuestionId) =>
                "QuestionId eq '" + escapeODataLiteral(sQuestionId) + "'"
            ).join(" or ");
            const oAnswerBinding = oModel.bindList(
                "/AdminQuestion",
                undefined,
                undefined,
                undefined,
                {
                    $select: "PolicyId,QuestionId,Status,CorrectOption",
                    $filter: "PolicyId eq '" + escapeODataLiteral(sPolicyId) +
                        "' and (" + sQuestionFilter + ")",
                    $$groupId: "$direct"
                }
            );
            let iCorrectCount = 0;
            try {
                const aAnswerContexts = await waitForSubmissionOperation(
                    oAnswerBinding.requestContexts(0, aQuestionIds.length),
                    "Loading the approved answer keys"
                );
                const mAnswerKeys = new Map(aAnswerContexts.map((oContext) => {
                    const oQuestion = oContext.getObject() || {};
                    return [
                        String(oQuestion.QuestionId || ""),
                        {
                            status: String(oQuestion.Status || "").trim().toUpperCase(),
                            correctOption: String(oQuestion.CorrectOption || "")
                                .trim()
                                .toUpperCase()
                        }
                    ];
                }));
                for (const sQuestionId of aQuestionIds) {
                    const oAnswerKey = mAnswerKeys.get(sQuestionId);
                    if (!oAnswerKey || oAnswerKey.status !== "A") {
                        throw new Error(
                            "The answer key for question " + sQuestionId +
                            " is unavailable. No evaluation was submitted."
                        );
                    }

                    const sSelectedKey = String(mAnswers[sQuestionId] || "")
                        .trim()
                        .toUpperCase();
                    if (!/^[A-D]$/.test(oAnswerKey.correctOption) ||
                        (sSelectedKey && !/^[A-D]$/.test(sSelectedKey))) {
                        throw new Error(
                            "Question " + sQuestionId +
                            " has an invalid answer key or selected option."
                        );
                    }

                    if (sSelectedKey && sSelectedKey === oAnswerKey.correctOption) {
                        iCorrectCount += 1;
                    }
                }
                return iCorrectCount;
            } finally {
                oAnswerBinding.destroy();
            }
        },

        _startTimer() {
            this._clearTimer();
            this._expiresAt = Date.now() + ASSESSMENT_DURATION_SECONDS * 1000;
            this._updateTimer();
            this._timerId = window.setInterval(() => this._updateTimer(), 1000);
        },

        _updateTimer() {
            const iSecondsRemaining = Math.max(0, Math.ceil((this._expiresAt - Date.now()) / 1000));
            const oQuiz = this.getView().getModel("quiz");
            oQuiz.setProperty("/secondsRemaining", iSecondsRemaining);
            oQuiz.setProperty("/timeRemaining", formatTime(iSecondsRemaining));
            oQuiz.setProperty("/isTimeLow", iSecondsRemaining < 60);
            if (iSecondsRemaining === 0) {
                oQuiz.setProperty("/expired", true);
                this._clearTimer();
                if (!oQuiz.getProperty("/submitting")) {
                    this._submitEvaluation(true);
                }
            }
        },

        _clearTimer() {
            if (this._timerId) {
                window.clearInterval(this._timerId);
                this._timerId = null;
            }
        },

        _installNavigationGuards() {
            this._removeNavigationGuards();
            this._guardedUrl = window.location.pathname + window.location.search + window.location.hash;
            this._allowExit = false;
            this._guardDialogOpen = false;

            this._onPopState = () => {
                if (this._allowExit || this._guardDialogOpen) {
                    return;
                }
                window.history.pushState({ assessmentGuard: true }, "", this._guardedUrl);
                if (this.getView().getModel("quiz").getProperty("/submitting")) {
                    return;
                }
                this._confirmLeaveAssessment();
            };
            this._onBeforeUnload = (oEvent) => {
                oEvent.preventDefault();
                oEvent.returnValue = "";
                return "";
            };

            window.history.pushState({ assessmentGuard: true }, "", this._guardedUrl);
            window.addEventListener("popstate", this._onPopState);
            window.addEventListener("beforeunload", this._onBeforeUnload);
        },

        _removeNavigationGuards() {
            if (this._onPopState) {
                window.removeEventListener("popstate", this._onPopState);
                this._onPopState = null;
            }
            if (this._onBeforeUnload) {
                window.removeEventListener("beforeunload", this._onBeforeUnload);
                this._onBeforeUnload = null;
            }
        },

        _leaveForPolicyReader() {
            const oQuiz = this.getView().getModel("quiz");
            if (oQuiz.getProperty("/submitting")) {
                return;
            }
            this._allowExit = true;
            this._clearTimer();
            this._removeNavigationGuards();
            this._router.navTo("RoutePolicyReader", {
                policyId: oQuiz.getProperty("/policyId")
            }, true);
        },

        _confirmLeaveAssessment() {
            const oQuiz = this.getView().getModel("quiz");
            if (oQuiz.getProperty("/submitting") || this._guardDialogOpen) {
                return;
            }
            this._guardDialogOpen = true;
            MessageBox.confirm(
                "Leave the assessment? Your current answers will not be submitted.",
                {
                    title: "Exit Assessment",
                    actions: ["Stay", "Leave Assessment"],
                    emphasizedAction: "Leave Assessment",
                    styleClass: "zvaExitConfirm",
                    onClose: (sAction) => {
                        this._guardDialogOpen = false;
                        if (sAction === "Leave Assessment") {
                            this._leaveForPolicyReader();
                        }
                    }
                }
            );
        },

        onExitAssessment() {
            this._confirmLeaveAssessment();
        },

        onBackToPolicies() {
            this._clearTimer();
            this._removeNavigationGuards();
            this._router.navTo("RouteView1", {}, true);
        },

        onLogout() {
            if (this.getView().getModel("quiz").getProperty("/submitting")) {
                MessageToast.show("Please wait for the assessment submission to finish.");
                return;
            }
            MessageBox.confirm("Log out and leave this assessment?", {
                title: "Confirm Logout",
                actions: ["Stay", "Log Out"],
                emphasizedAction: "Log Out",
                styleClass: "zvaConfirmModal",
                onClose: (sAction) => {
                    if (sAction !== "Log Out") {
                        return;
                    }
                    const oAppModel = this.getOwnerComponent().getModel("app");
                    if (oAppModel) {
                        oAppModel.setProperty("/screen", "login");
                        oAppModel.setProperty("/vendorId", "");
                        oAppModel.setProperty("/vendorInitial", "");
                        oAppModel.setProperty("/userLabel", "");
                        oAppModel.setProperty("/headerSubtitle", "Vendor Governance Portal");
                        oAppModel.setProperty("/policies", []);
                        oAppModel.setProperty("/policyCount", 0);
                        oAppModel.setProperty("/hasPolicies", false);
                    }
                    this._allowExit = true;
                    this._clearTimer();
                    this._removeNavigationGuards();
                    MessageToast.show("You have been logged out.");
                    this._router.navTo("RouteLogin", {}, true);
                }
            });
        }
    });
});
