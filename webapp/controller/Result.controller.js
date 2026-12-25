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
        const iCircumference = 477.5;
        const iOffset = iCircumference * (1 - iClampedPercentage / 100);
        const sGradientStart = bPassed ? "#2dd4bf" : "#fb7185";
        const sGradientEnd = bPassed ? "#0d9488" : "#e11d48";
        const sStatusColor = bPassed ? "#0f766e" : "#be123c";

        return "<svg xmlns='http://www.w3.org/2000/svg' width='176' height='176' viewBox='0 0 176 176' role='img' aria-label='Score " +
            Math.round(iPercentage) + " percent'>" +
            "<defs><linearGradient id='resultScoreGradient' x1='0' y1='0' x2='1' y2='1'>" +
            "<stop offset='0%' stop-color='" + sGradientStart + "'/>" +
            "<stop offset='100%' stop-color='" + sGradientEnd + "'/>" +
            "</linearGradient></defs>" +
            "<circle cx='88' cy='88' r='76' fill='none' stroke='#e2e8f0' stroke-width='16'/>" +
            "<circle cx='88' cy='88' r='76' fill='none' stroke='url(#resultScoreGradient)' " +
            "stroke-width='16' stroke-linecap='round' stroke-dasharray='477.5' " +
            "stroke-dashoffset='" + iOffset + "' transform='rotate(-90 88 88)'/>" +
            "<text x='88' y='91' text-anchor='middle' fill='" + sStatusColor +
            "' font-family='Inter, system-ui, sans-serif' font-size='40' font-weight='700'>" +
            Math.round(iPercentage) + "%</text>" +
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
                percentage: 0,
                resultStatus: "",
                submittedAt: "",
                referenceId: "",
                scoreRingSvg: "",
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
                percentage: 0,
                resultStatus: "",
                submittedAt: "",
                referenceId: "",
                scoreRingSvg: "",
                resultMessage: "",
                canRetry: false,
                blocked: false
            });

            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sEvaluationId)) {
                oResult.setProperty("/error", "The evaluation ID is not valid.");
                oResult.setProperty("/loading", false);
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
                    $select: "EvalId,VendorId,PolicyId,AttemptNo,CorrectAnswers,TotalQuestions,ScorePct,ResultStatus,SubmittedAt"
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
                    { $select: "PolicyId,Title" }
                );
                const sVendorKey = escapeODataLiteral(oEvaluation.VendorId);
                const oVendorBinding = oModel.bindContext(
                    "/Vendors('" + sVendorKey + "')",
                    undefined,
                    { $select: "VendorId,VendorName,VendorType" }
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

                const sStatus = String(oEvaluation.ResultStatus || "").toUpperCase();
                if (sStatus !== "PASS" && sStatus !== "FAIL") {
                    throw new Error("The evaluation has an unrecognized result status.");
                }

                const iScore = Number(oEvaluation.CorrectAnswers);
                const iTotal = Number(oEvaluation.TotalQuestions);
                const iPercentage = Number(oEvaluation.ScorePct);
                const iAttempt = Number(oEvaluation.AttemptNo);
                const bPassed = sStatus === "PASS";
                const sEvalUuid = String(oEvaluation.EvalId || sEvaluationId);
                if (![iScore, iTotal, iPercentage, iAttempt].every(Number.isFinite) ||
                    iTotal <= 0 || !sEvalUuid) {
                    throw new Error("The evaluation record is missing required result values.");
                }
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
                    percentage: iPercentage,
                    resultStatus: sStatus,
                    submittedAt: formatDateTime(oEvaluation.SubmittedAt),
                    referenceId: "REF-" + String(sEvalUuid || "").slice(-8).toUpperCase(),
                    scoreRingSvg: createScoreRing(iPercentage, iScore, iTotal, bPassed),
                    resultMessage: bPassed
                        ? "Congratulations! You have met the 70% pass mark."
                        : iAttempt >= 3
                            ? "Blocked - Review required. Please contact the compliance team."
                            : "You scored below the 70% pass mark. You have " + iAttemptsLeft +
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
