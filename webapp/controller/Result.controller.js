sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "com/va/zvaadmindash/service/vendorNotifications"
], (Controller, JSONModel, MessageBox, MessageToast, vendorNotifications) => {
    "use strict";

    function escapeODataLiteral(sValue) {
        return String(sValue || "").replace(/'/g, "''");
    }

    function toSentenceCase(sValue) {
        return String(sValue || "")
            .toLowerCase()
            .replace(/\bsap\b/gi, "SAP")
            .replace(/^(\s*.)/, (sFirstCharacter) => sFirstCharacter.toUpperCase());
    }

    function formatDateTime(sValue) {
        const oDate = new Date(sValue);
        if (Number.isNaN(oDate.getTime())) {
            return "Not available";
        }

        const sDay = String(oDate.getDate()).padStart(2, "0");
        const sMonth = new Intl.DateTimeFormat("en", { month: "short" }).format(oDate);
        const iHours = oDate.getHours();
        const sHour = String(iHours % 12 || 12).padStart(2, "0");
        const sMinute = String(oDate.getMinutes()).padStart(2, "0");
        const sMeridiem = iHours < 12 ? "AM" : "PM";
        return sDay + " " + sMonth + " " + oDate.getFullYear() + ", " +
            sHour + ":" + sMinute + " " + sMeridiem;
    }

    function createScoreRing(iPercentage, iScore, iTotal, bPassed) {
        const iClampedPercentage = Math.min(100, Math.max(0, iPercentage));
        const sPercentage = iPercentage.toFixed(1);
        const iCircumference = 477.5;
        const iOffset = iCircumference * (1 - iClampedPercentage / 100);
        const sGradientStart = bPassed ? "#2dd4bf" : "#fb7185";
        const sGradientEnd = bPassed ? "#0d9488" : "#e11d48";
        const sStatusColor = bPassed ? "#0f766e" : "#be123c";

        return "<svg xmlns='http://www.w3.org/2000/svg' width='176' height='176' viewBox='0 0 176 176' role='img' aria-label='Score " +
            sPercentage + " percent'>" +
            "<defs><linearGradient id='resultScoreGradient' x1='0' y1='0' x2='1' y2='1'>" +
            "<stop offset='0%' stop-color='" + sGradientStart + "'/>" +
            "<stop offset='100%' stop-color='" + sGradientEnd + "'/>" +
            "</linearGradient></defs>" +
            "<circle cx='88' cy='88' r='76' fill='none' stroke='#e2e8f0' stroke-width='16'/>" +
            "<circle cx='88' cy='88' r='76' fill='none' stroke='url(#resultScoreGradient)' " +
            "stroke-width='16' stroke-linecap='round' stroke-dasharray='477.5' " +
            "stroke-dashoffset='" + iOffset + "' transform='rotate(-90 88 88)'/>" +
            "<text x='88' y='91' text-anchor='middle' fill='" + sStatusColor +
            "' font-family='Inter, system-ui, sans-serif' font-size='34' font-weight='700'>" +
            sPercentage + "%</text>" +
            "<text x='88' y='116' text-anchor='middle' fill='#475569' " +
            "font-family='Inter, system-ui, sans-serif' font-size='14'>" +
            iScore + " / " + iTotal + " correct</text></svg>";
    }

    return Controller.extend("com.va.zvaadmindash.controller.Result", {
        onInit() {
            this.getView().setModel(new JSONModel({
                loading: false,
                error: "",
                resultLoaded: false,
                evalUuid: "",
                policyId: "",
                policyTitle: "",
                vendorId: "",
                vendorName: "",
                isAdmin: false,
                backActionText: "Back to Policies",
                attemptNo: 0,
                score: 0,
                totalQues: 0,
                attemptedCount: 0,
                incorrectCount: 0,
                unansweredCount: 0,
                percentage: 0,
                percentageDisplay: "0.0%",
                resultStatus: "",
                submittedAt: "",
                referenceId: "",
                scoreRingSvg: "",
                scoreSourceNote: "",
                resultMessage: "",
                canRetry: false,
                blocked: false
            }), "result");

            const oAppModel = this.getOwnerComponent().getModel("app");
            if (oAppModel) {
                this.getView().setModel(oAppModel, "app");
            }

            this._router = this.getOwnerComponent().getRouter();
            this._route = this._router.getRoute("RouteResult");
            this._route.attachPatternMatched(this._onRouteMatched, this);
        },

        onExit() {
            if (this._route) {
                this._route.detachPatternMatched(this._onRouteMatched, this);
            }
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
            const sScreen = oAppModel && oAppModel.getProperty("/screen");
            if (!oAppModel ||
                (sScreen !== "admin" && sScreen !== "vendor") ||
                (sScreen === "vendor" && !oAppModel.getProperty("/vendorId"))) {
                this._router.navTo("RouteLogin", {}, true);
                return;
            }
            this.getView().setModel(oAppModel, "app");
            this._loadResult(oEvent.getParameter("arguments").evalId, sScreen === "admin");
        },

        _destroyBindings() {
            (this._bindings || []).forEach((oBinding) => oBinding.destroy());
            this._bindings = [];
        },

        async _loadResult(sEvalId, bAdmin) {
            this._destroyBindings();
            const oResult = this.getView().getModel("result");
            const oApp = this.getOwnerComponent().getModel("app");
            const sVendorId = oApp.getProperty("/vendorId");
            const sEvaluationId = String(sEvalId || "");
            oResult.setData({
                loading: true,
                error: "",
                resultLoaded: false,
                evalUuid: sEvaluationId,
                policyId: "",
                policyTitle: "",
                vendorId: "",
                vendorName: "",
                isAdmin: Boolean(bAdmin),
                backActionText: bAdmin ? "Back to Dashboard" : "Back to Policies",
                attemptNo: 0,
                score: 0,
                totalQues: 0,
                attemptedCount: 0,
                incorrectCount: 0,
                unansweredCount: 0,
                percentage: 0,
                percentageDisplay: "0.0%",
                resultStatus: "",
                submittedAt: "",
                referenceId: "",
                scoreRingSvg: "",
                scoreSourceNote: "",
                resultMessage: "",
                canRetry: false,
                blocked: false
            });

            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sEvaluationId)) {
                oResult.setProperty("/error", "The evaluation ID is not valid.");
                oResult.setProperty("/loading", false);
                return;
            }

            const oSubmissionSummary = oApp.getProperty("/lastAssessmentSummary") || {};
            const bSubmissionSummaryMatches = !bAdmin &&
                String(oSubmissionSummary.evalId || "").toLowerCase() === sEvaluationId.toLowerCase() &&
                String(oSubmissionSummary.vendorId || "") === String(sVendorId || "") &&
                oSubmissionSummary.clientScored === true;
            if (bSubmissionSummaryMatches &&
                this._showSubmissionSummary(oSubmissionSummary, sEvaluationId)) {
                return;
            }

            const oModel = this.getView().getModel();
            if (!oModel) {
                oResult.setProperty("/error", "The SAP OData service is not available. Return to the portal and try again.");
                oResult.setProperty("/loading", false);
                return;
            }

            const oEvaluationBinding = oModel.bindContext(
                "/Evaluation(" + sEvaluationId + ")",
                undefined,
                {
                    $select: "EvalId,VendorId,PolicyId,AttemptNo,CorrectAnswers,TotalQuestions,ScorePct,ResultStatus,SubmittedAt",
                    $$groupId: "$direct"
                }
            );
            this._bindings = [oEvaluationBinding];

            try {
                const oEvaluation = await oEvaluationBinding.requestObject();
                if (!oEvaluation) {
                    throw new Error("The requested evaluation was not found.");
                }
                if (!bAdmin && oEvaluation.VendorId !== sVendorId) {
                    throw new Error("You are not authorized to view this evaluation.");
                }

                const sPolicyKey = escapeODataLiteral(oEvaluation.PolicyId);
                const oPolicyBinding = oModel.bindContext(
                    "/Policy('" + sPolicyKey + "')",
                    undefined,
                    {
                        $select: "PolicyId,Title,PassScore",
                        $$groupId: "$direct"
                    }
                );
                const sVendorKey = escapeODataLiteral(oEvaluation.VendorId);
                const oVendorBinding = oModel.bindContext(
                    "/Vendors('" + sVendorKey + "')",
                    undefined,
                    {
                        $select: "VendorId,VendorName,VendorType",
                        $$groupId: "$direct"
                    }
                );
                this._bindings.push(oPolicyBinding, oVendorBinding);
                const [oPolicy, oVendor] = await Promise.all([
                    oPolicyBinding.requestObject(),
                    oVendorBinding.requestObject()
                ]);
                if (!oPolicy) {
                    throw new Error("The policy associated with this result was not found.");
                }
                if (!oVendor) {
                    throw new Error("The vendor associated with this result was not found.");
                }

                const sEvalUuid = String(oEvaluation.EvalId || sEvaluationId);
                if (!sEvalUuid) {
                    throw new Error("The evaluation record is missing required result values.");
                }
                const bEvaluationSummaryMatches =
                    String(oSubmissionSummary.evalId || "").toLowerCase() === sEvalUuid.toLowerCase() &&
                    String(oSubmissionSummary.policyId || "") === String(oEvaluation.PolicyId || "") &&
                    String(oSubmissionSummary.vendorId || "") === String(oEvaluation.VendorId || "");
                const bHasClientScore = !bAdmin &&
                    bEvaluationSummaryMatches &&
                    oSubmissionSummary.clientScored === true;
                const iScore = bHasClientScore
                    ? Number(oSubmissionSummary.correctCount)
                    : Number(oEvaluation.CorrectAnswers);
                const iTotal = bHasClientScore
                    ? Number(oSubmissionSummary.totalQuestions)
                    : Number(oEvaluation.TotalQuestions);
                const iPercentage = bHasClientScore
                    ? Number(oSubmissionSummary.scorePercentage)
                    : Number(oEvaluation.ScorePct);
                const iAttempt = Number(oEvaluation.AttemptNo);
                const nPassScore = bHasClientScore
                    ? Number(oSubmissionSummary.passScore)
                    : Number(oPolicy.PassScore);
                const sStatus = bHasClientScore
                    ? iPercentage >= nPassScore ? "PASS" : "FAIL"
                    : String(oEvaluation.ResultStatus || "").trim().toUpperCase();
                if (sStatus !== "PASS" && sStatus !== "FAIL") {
                    throw new Error("The evaluation has an unrecognized result status.");
                }
                if (![iScore, iTotal, iPercentage, iAttempt, nPassScore].every(Number.isFinite) ||
                    iTotal <= 0 || iScore < 0 || iScore > iTotal ||
                    nPassScore < 0 || nPassScore > 100 || !sEvalUuid) {
                    throw new Error("The evaluation record is missing required result values.");
                }
                const bPassed = sStatus === "PASS";
                const nAttemptedCount = Number(oSubmissionSummary.attemptedCount);
                const iAttemptedCount = bHasClientScore && Number.isFinite(nAttemptedCount)
                    ? Math.max(0, Math.min(iTotal, nAttemptedCount))
                    : iTotal;
                const iIncorrectCount = Math.max(0, iAttemptedCount - iScore);
                const iUnansweredCount = Math.max(0, iTotal - iAttemptedCount);
                const iAttemptsLeft = Math.max(0, 3 - iAttempt);

                oResult.setData({
                    loading: false,
                    error: "",
                    resultLoaded: true,
                    evalUuid: sEvalUuid,
                    policyId: String(oEvaluation.PolicyId || ""),
                    policyTitle: toSentenceCase(oPolicy.Title || ""),
                    vendorId: String(oEvaluation.VendorId || ""),
                    vendorName: String(oVendor.VendorName || ""),
                    isAdmin: Boolean(bAdmin),
                    backActionText: bAdmin ? "Back to Dashboard" : "Back to Policies",
                    attemptNo: iAttempt,
                    score: iScore,
                    totalQues: iTotal,
                    attemptedCount: iAttemptedCount,
                    incorrectCount: iIncorrectCount,
                    unansweredCount: iUnansweredCount,
                    percentage: iPercentage,
                    resultStatus: sStatus,
                    percentageDisplay: iPercentage.toFixed(1) + "%",
                    scoreSourceNote: bHasClientScore
                        ? "This summary score was computed in the portal from your selected answers. No question-by-question details are shown."
                        : "This saved result uses the score returned by SAP.",
                    submittedAt: formatDateTime(oEvaluation.SubmittedAt),
                    referenceId: "REF-" + String(sEvalUuid || "").slice(-8).toUpperCase(),
                    scoreRingSvg: createScoreRing(iPercentage, iScore, iTotal, bPassed),
                    resultMessage: bPassed
                        ? "Congratulations! You have met the " + nPassScore + "% pass mark."
                        : iAttempt >= 3
                            ? "Blocked - Review required. Please contact the compliance team."
                            : "You scored below the " + nPassScore + "% pass mark. You have " + iAttemptsLeft +
                                " attempts left. Please read the policy again before retrying.",
                    canRetry: !bAdmin && !bPassed && iAttempt < 3,
                    blocked: !bPassed && iAttempt >= 3
                });
            } catch (oError) {
                const iStatus = oError && (oError.status ||
                    (oError.response && oError.response.statusCode));
                const sError = oError && oError.message ? oError.message : String(oError);
                oResult.setProperty(
                    "/error",
                    iStatus === 401 || iStatus === 403
                        ? "The SAP backend requires authentication to load this result."
                        : sError
                );
                oResult.setProperty("/loading", false);
            } finally {
                this._destroyBindings();
            }
        },

        _showSubmissionSummary(oSummary, sEvaluationId) {
            const oResult = this.getView().getModel("result");
            const iScore = Number(oSummary.correctCount);
            const iTotal = Number(oSummary.totalQuestions);
            const iAttempted = Number(oSummary.attemptedCount);
            const iAttempt = Number(oSummary.attemptNo);
            const nPassScore = Number(oSummary.passScore);
            const iPercentage = Number(oSummary.scorePercentage);
            const sPolicyId = String(oSummary.policyId || "");
            if (![iScore, iTotal, iAttempted, iAttempt, nPassScore, iPercentage]
                .every(Number.isFinite) ||
                !sPolicyId ||
                iTotal <= 0 ||
                iScore < 0 ||
                iScore > iTotal ||
                iAttempted < 0 ||
                iAttempted > iTotal ||
                iAttempt < 1 ||
                nPassScore < 0 ||
                nPassScore > 100 ||
                iPercentage < 0 ||
                iPercentage > 100) {
                return false;
            }

            const bPassed = iPercentage >= nPassScore;
            const sStatus = bPassed ? "PASS" : "FAIL";
            const iAttemptsLeft = Math.max(0, 3 - iAttempt);
            oResult.setData({
                loading: false,
                error: "",
                resultLoaded: true,
                evalUuid: sEvaluationId,
                policyId: sPolicyId,
                policyTitle: toSentenceCase(oSummary.policyTitle || ""),
                vendorId: String(oSummary.vendorId || ""),
                vendorName: "",
                isAdmin: false,
                backActionText: "Back to Policies",
                attemptNo: iAttempt,
                score: iScore,
                totalQues: iTotal,
                attemptedCount: iAttempted,
                incorrectCount: Math.max(0, iAttempted - iScore),
                unansweredCount: Math.max(0, iTotal - iAttempted),
                percentage: iPercentage,
                percentageDisplay: iPercentage.toFixed(1) + "%",
                resultStatus: sStatus,
                submittedAt: formatDateTime(oSummary.submittedAt),
                referenceId: "REF-" + String(sEvaluationId || "").slice(-8).toUpperCase(),
                scoreRingSvg: createScoreRing(iPercentage, iScore, iTotal, bPassed),
                scoreSourceNote: this.getOwnerComponent().getModel("app")
                    .getProperty("/assessmentPersistenceError") ||
                    "Score calculated in the portal and saved in this browser only. SAP does not persist this client-computed evaluation; backend Evaluation persistence is required to share it across users or devices.",
                resultMessage: bPassed
                    ? "Congratulations! You have met the " + nPassScore + "% pass mark."
                    : iAttempt >= 3
                        ? "Blocked - Review required. Please contact the compliance team."
                        : "You scored below the " + nPassScore + "% pass mark. You have " + iAttemptsLeft +
                            " attempts left. Please read the policy again before retrying.",
                canRetry: !bPassed && iAttempt < 3,
                blocked: !bPassed && iAttempt >= 3
            });
            return true;
        },

        onBackToPolicies() {
            const oApp = this.getOwnerComponent().getModel("app");
            this._router.navTo(
                oApp && oApp.getProperty("/screen") === "admin"
                    ? "RouteAdmin"
                    : "RouteView1",
                {},
                true
            );
        },

        onReadPolicyAgain() {
            const sPolicyId = this.getView().getModel("result").getProperty("/policyId");
            if (!sPolicyId || this.getView().getModel("result").getProperty("/isAdmin")) {
                return;
            }
            this._router.navTo("RoutePolicyReader", { policyId: sPolicyId }, true);
        },

        onLogout() {
            if (this._logoutDialogOpen) {
                return;
            }
            this._logoutDialogOpen = true;
            MessageBox.confirm("Log out of the Vendor Compliance Portal?", {
                title: "Confirm Logout",
                actions: ["Stay", "Log Out"],
                emphasizedAction: "Log Out",
                styleClass: "zvaConfirmModal",
                onClose: (sAction) => {
                    this._logoutDialogOpen = false;
                    if (sAction !== "Log Out") {
                        return;
                    }
                    this._destroyBindings();
                    const oApp = this.getOwnerComponent().getModel("app");
                    if (oApp) {
                        oApp.setProperty("/screen", "login");
                        oApp.setProperty("/vendorId", "");
                        oApp.setProperty("/vendorInitial", "");
                        oApp.setProperty("/userLabel", "");
                        oApp.setProperty("/headerSubtitle", "Vendor Governance Portal");
                    }
                    MessageToast.show("You have been logged out.");
                    this._router.navTo("RouteLogin", {}, true);
                }
            });
        }
    });
});
