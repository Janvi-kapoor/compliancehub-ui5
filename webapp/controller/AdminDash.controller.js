sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "com/va/zvaadmindash/util/AdminCategory",
    "com/va/zvaadmindash/service/assessmentStore"
], (Controller, JSONModel, MessageBox, MessageToast, AdminCategory, assessmentStore) => {
    "use strict";

    const PAGE_SIZE = 250;
    const ROUTES = {
        dashboard: "RouteAdmin",
        policies: "adminPolicies",
        questions: "adminQuestions",
        overdue: "adminOverdue",
        vendors: "adminVendors"
    };

    function asNumber(vValue) {
        const nValue = Number(vValue);
        return Number.isFinite(nValue) ? nValue : 0;
    }

    function formatPercent(nValue) {
        return (Number(nValue) || 0).toFixed(1);
    }

    function formatSubmittedAt(vValue) {
        if (!vValue) {
            return "";
        }
        const oDate = new Date(vValue);
        if (Number.isNaN(oDate.getTime())) {
            return "";
        }
        const sDate = new Intl.DateTimeFormat("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        }).format(oDate);
        const sTime = new Intl.DateTimeFormat("en", {
            hour: "numeric",
            minute: "2-digit",
            hourCycle: "h12"
        }).format(oDate);
        return sDate + ", " + sTime;
    }

    function formatUpdatedAt(oDate) {
        const sDate = new Intl.DateTimeFormat("en", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        }).format(oDate);
        const sTime = new Intl.DateTimeFormat("en", {
            hour: "numeric",
            minute: "2-digit",
            hourCycle: "h12"
        }).format(oDate);
        return sDate + ", " + sTime;
    }

    async function requestAllContexts(oBinding) {
        const aContexts = [];
        let iStart = 0;
        while (true) {
            const aPage = await oBinding.requestContexts(iStart, PAGE_SIZE);
            aContexts.push(...aPage);
            if (aPage.length < PAGE_SIZE) {
                return aContexts;
            }
            iStart += aPage.length;
        }
    }

    function createReferenceId(sEvalId) {
        return sEvalId ? "REF-" + String(sEvalId).slice(-8).toUpperCase() : "";
    }

    function toStoredDashboardRow(oSummary) {
        return {
            EvalId: oSummary.evalId,
            vendorId: oSummary.vendorId,
            policyId: oSummary.policyId,
            policyTitle: oSummary.policyTitle || oSummary.policyId,
            attemptNo: oSummary.attemptNo,
            scoreText: oSummary.correctCount + "/" + oSummary.totalQuestions,
            percentText: Number(oSummary.scorePercentage).toFixed(1) + "%",
            resultStatus: oSummary.resultStatus,
            isPassed: oSummary.resultStatus === "PASS",
            isFailed: oSummary.resultStatus === "FAIL",
            submittedAt: formatSubmittedAt(oSummary.submittedAt),
            submittedAtDate: new Date(oSummary.submittedAt),
            referenceId: createReferenceId(oSummary.evalId),
            submissionStatus: oSummary.submissionStatus,
            category: oSummary.category || ""
        };
    }

    function localDashboardData(aRecords, sCategory) {
        const aRelevantRecords = aRecords.filter((oRecord) =>
            AdminCategory.matches(oRecord.category, sCategory)
        );
        const mPolicies = new Map();
        aRelevantRecords.forEach((oRecord) => {
            mPolicies.set(oRecord.policyId, {
                PolicyId: oRecord.policyId,
                Title: oRecord.policyTitle || oRecord.policyId,
                Category: oRecord.category
            });
        });
        return {
            rows: aRelevantRecords.map(toStoredDashboardRow),
            policies: Array.from(mPolicies.values())
        };
    }

    function isLocalAdminPreview(oSession) {
        const sHostname = window.location.hostname;
        const bLocalHost = sHostname === "localhost" ||
            sHostname === "127.0.0.1" ||
            sHostname === "[::1]";
        return bLocalHost && oSession.getProperty("/adminId") === "PREVIEW";
    }

    return Controller.extend("com.va.zvaadmindash.controller.AdminDash", {
        onInit() {
            const oOwner = this.getOwnerComponent();
            this.getView().setModel(oOwner.getModel("sessionModel"), "sessionModel");
            this.getView().setModel(new JSONModel({
                activeSection: "dashboard",
                activeSectionTitle: "Compliance Dashboard",
                activeSectionDescription: "Live compliance insights and vendor assessment activity.",
                dashboardSubtitle: "",
                isDemo: false,
                subtitle: "",
                adminInitial: "A",
                sideExpanded: window.innerWidth > 768,
                loading: false,
                error: "",
                updatedAt: "",
                totalAttempts: 0,
                passed: 0,
                failed: 0,
                passPct: "0.0",
                failPct: "0.0",
                rows: [],
                policyBars: [],
                noPolicies: false
            }), "admin");

            this._router = oOwner.getRouter();
            this._routeBindings = Object.keys(ROUTES).map((sSection) => {
                const oRoute = this._router.getRoute(ROUTES[sSection]);
                const fnHandler = () => this._onAdminRouteMatched(sSection);
                oRoute.attachPatternMatched(fnHandler, this);
                return { route: oRoute, handler: fnHandler };
            });
            const sInitialHash = window.location.hash.replace(/^#\/?/, "").split("?")[0];
            const mInitialSections = {
                admin: "dashboard",
                "admin/policies": "policies",
                "admin/questions": "questions",
                "admin/overdue": "overdue",
                "admin/vendors": "vendors"
            };
            if (mInitialSections[sInitialHash]) {
                this._onAdminRouteMatched(mInitialSections[sInitialHash]);
            }
            this._onViewportResize = () => {
                const bIsNarrow = window.innerWidth <= 768;
                const oAdmin = this.getView().getModel("admin");
                if (!bIsNarrow && !oAdmin.getProperty("/sideExpanded")) {
                    oAdmin.setProperty("/sideExpanded", true);
                } else if (bIsNarrow && oAdmin.getProperty("/sideExpanded")) {
                    oAdmin.setProperty("/sideExpanded", false);
                }
            };
            window.addEventListener("resize", this._onViewportResize);
        },

        onExit() {
            (this._routeBindings || []).forEach(({ route, handler }) =>
                route.detachPatternMatched(handler, this));
            if (this._onViewportResize) {
                window.removeEventListener("resize", this._onViewportResize);
            }
            this._requestId = (this._requestId || 0) + 1;
            this._destroyBindings();
        },

        onAfterRendering() {
            const sSection = this.getView().getModel("admin").getProperty("/activeSection");
            if (sSection === "policies") {
                this._ensurePoliciesViewLoaded();
            } else if (sSection === "vendors") {
                this._ensureVendorsViewLoaded();
            } else if (sSection === "questions") {
                this._ensureQuestionsViewLoaded();
            } else if (sSection === "overdue") {
                this._ensureOverdueViewLoaded();
            }
        },

        _getPoliciesController() {
            const oPoliciesView = this.byId("adminPoliciesContent");
            return oPoliciesView && oPoliciesView.getController();
        },

        _ensurePoliciesViewLoaded() {
            const oPoliciesController = this._getPoliciesController();
            if (oPoliciesController && typeof oPoliciesController.onEnter === "function") {
                oPoliciesController.onEnter();
            }
        },

        onPolicyRefresh() {
            const oPoliciesController = this._getPoliciesController();
            if (oPoliciesController) {
                oPoliciesController.onRefresh();
            }
        },

        onNewPolicy() {
            const oPoliciesController = this._getPoliciesController();
            if (oPoliciesController) {
                oPoliciesController.onNewPolicy();
            }
        },

        _getVendorsController() {
            const oVendorsView = this.byId("adminVendorsContent");
            return oVendorsView && oVendorsView.getController();
        },

        _ensureVendorsViewLoaded() {
            const oVendorsController = this._getVendorsController();
            if (oVendorsController && typeof oVendorsController.onEnter === "function") {
                oVendorsController.onEnter();
            }
        },

        onVendorRefresh() {
            const oVendorsController = this._getVendorsController();
            if (oVendorsController) {
                oVendorsController.onRefresh();
            }
        },

        onVendorExport() {
            const oVendorsController = this._getVendorsController();
            if (oVendorsController) {
                oVendorsController.onExportCsv();
            }
        },

        _getQuestionsController() {
            const oQuestionsView = this.byId("adminQuestionsContent");
            return oQuestionsView && oQuestionsView.getController();
        },

        _ensureQuestionsViewLoaded() {
            const oQuestionsController = this._getQuestionsController();
            if (oQuestionsController && typeof oQuestionsController.onEnter === "function") {
                oQuestionsController.onEnter();
            }
        },

        onQuestionRefresh() {
            const oQuestionsController = this._getQuestionsController();
            if (oQuestionsController) {
                oQuestionsController.onRefresh();
            }
        },

        _getOverdueController() {
            const oOverdueView = this.byId("adminOverdueContent");
            return oOverdueView && oOverdueView.getController();
        },

        _ensureOverdueViewLoaded() {
            const oOverdueController = this._getOverdueController();
            if (oOverdueController && typeof oOverdueController.onEnter === "function") {
                oOverdueController.onEnter();
            }
        },

        onOverdueRefresh() {
            const oOverdueController = this._getOverdueController();
            if (oOverdueController) {
                oOverdueController.onRefresh();
            }
        },

        onOverdueExport() {
            const oOverdueController = this._getOverdueController();
            if (oOverdueController) {
                oOverdueController.onExportCsv();
            }
        },

        _onAdminRouteMatched(sSection) {
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            if (!oSession || oSession.getProperty("/role") !== "ADMIN") {
                this._router.navTo("RouteLogin", {}, true);
                return;
            }
            const sScopeKey = AdminCategory.getSessionKey(oSession);
            const bScopeChanged = this._sessionScope !== sScopeKey;
            if (bScopeChanged) {
                this._sessionScope = sScopeKey;
                this._allEvaluationRows = [];
                this._dashboardPolicies = [];
                this._dateRange = null;
                this._applyEvaluationDateFilter();
                const oDateRange = this.byId("evaluationDateRange");
                if (oDateRange) {
                    oDateRange.setDateValue(null);
                    oDateRange.setSecondDateValue(null);
                }
            }
            if (this._currentSection === sSection && !bScopeChanged) {
                return;
            }
            this._currentSection = sSection;

            const oAdmin = this.getView().getModel("admin");
            const bIsDemo = isLocalAdminPreview(oSession);
            const sCategory = AdminCategory.get(oSession);
            const mSections = {
                dashboard: {
                    title: "Compliance Dashboard",
                    description: "Live compliance insights and vendor assessment activity."
                },
                policies: {
                    title: "Policy Management",
                    description: "Create, configure, and publish compliance policies for your category."
                },
                overdue: {
                    title: "Overdue Items",
                    description: "Track policies with pending overdue vendor acknowledgements or assessments."
                },
                vendors: {
                    title: "Vendors",
                    description: "Registered vendor accounts."
                },
                questions: {
                    title: "Question Bank",
                    description: "Manage manual, Excel/CSV bulk-uploaded, and AI-generated draft questions."
                }
            };
            const oSection = mSections[sSection] || mSections.dashboard;
            oAdmin.setProperty("/activeSection", sSection);
            oAdmin.setProperty("/activeSectionTitle", oSection.title);
            oAdmin.setProperty("/activeSectionDescription", oSection.description);
            oAdmin.setProperty("/isDemo", bIsDemo);
            oAdmin.setProperty("/dashboardSubtitle", bIsDemo
                ? "Local demo preview · no backend data loaded"
                : "Live results from vendor assessments");
            oAdmin.setProperty("/subtitle", sCategory
                ? "Admin Compliance Hub · " + sCategory
                : "Admin Compliance Hub");
            const sName = String(oSession.getProperty("/name") || "Admin");
            oAdmin.setProperty("/adminInitial", sName.charAt(0).toUpperCase() || "A");
            if (sSection === "dashboard") {
                this._loadData(sCategory);
            } else if (sSection === "policies") {
                this._ensurePoliciesViewLoaded();
            } else if (sSection === "vendors") {
                this._ensureVendorsViewLoaded();
            } else if (sSection === "questions") {
                this._ensureQuestionsViewLoaded();
            } else if (sSection === "overdue") {
                this._ensureOverdueViewLoaded();
            }
        },

        _destroyBindings() {
            (this._bindings || []).forEach((oBinding) => oBinding.destroy());
            this._bindings = [];
        },

        async _loadData(sCategory) {
            this._destroyBindings();
            const oAdmin = this.getView().getModel("admin");
            const oModel = this.getOwnerComponent().getModel();
            const iRequestId = (this._requestId || 0) + 1;
            this._requestId = iRequestId;
            oAdmin.setProperty("/loading", true);
            oAdmin.setProperty("/error", "");

            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sCategoryKey = AdminCategory.normalize(sCategory);
            const bIsSuperAdmin = sCategoryKey === "ALL";
            let aLocalRecords = [];
            let sLocalStoreError = "";
            try {
                aLocalRecords = assessmentStore.readAll();
            } catch (oError) {
                sLocalStoreError = oError.message;
                // eslint-disable-next-line no-console
                console.error("Could not load locally saved assessments:", oError);
            }
            if (oSession && isLocalAdminPreview(oSession)) {
                const oLocalData = localDashboardData(
                    aLocalRecords,
                    bIsSuperAdmin ? "ALL" : sCategoryKey
                );
                this._allEvaluationRows = oLocalData.rows;
                this._dashboardPolicies = oLocalData.policies;
                this._applyEvaluationDateFilter();
                oAdmin.setProperty("/updatedAt", formatUpdatedAt(new Date()));
                oAdmin.setProperty("/dashboardSubtitle", "Browser-saved assessment history · local preview");
                oAdmin.setProperty("/error", sLocalStoreError);
                oAdmin.setProperty("/loading", false);
                return;
            }

            if (!oModel) {
                const oLocalData = localDashboardData(
                    aLocalRecords,
                    bIsSuperAdmin ? "ALL" : sCategoryKey
                );
                this._allEvaluationRows = oLocalData.rows;
                this._dashboardPolicies = oLocalData.policies;
                this._applyEvaluationDateFilter();
                oAdmin.setProperty("/error", "The SAP OData service is unavailable." +
                    (aLocalRecords.length ? " Showing assessments saved in this browser." : ""));
                oAdmin.setProperty("/loading", false);
                return;
            }
            if (!bIsSuperAdmin && !sCategoryKey) {
                this._allEvaluationRows = [];
                this._dashboardPolicies = [];
                this._applyEvaluationDateFilter();
                oAdmin.setProperty("/error", "The logged-in Admin has no assigned Category.");
                oAdmin.setProperty("/loading", false);
                return;
            }

            const oEvaluationBinding = oModel.bindList(
                "/Evaluation",
                undefined,
                undefined,
                undefined,
                {
                    $select: "EvalId,VendorId,PolicyId,AttemptNo,TotalQuestions,CorrectAnswers,ScorePct,ResultStatus,SubmittedAt",
                    $orderby: "SubmittedAt desc"
                }
            );
            const oPolicyBinding = oModel.bindList(
                "/Policy",
                undefined,
                undefined,
                undefined,
                { $select: "PolicyId,Title,Category" }
            );
            this._bindings = [oEvaluationBinding, oPolicyBinding];

            try {
                const [aEvaluationContexts, aPolicyContexts] = await Promise.all([
                    requestAllContexts(oEvaluationBinding),
                    requestAllContexts(oPolicyBinding)
                ]);
                if (iRequestId !== this._requestId) {
                    return;
                }

                const aPolicies = aPolicyContexts
                    .map((oContext) => oContext.getObject())
                    .filter((oPolicy) => AdminCategory.matches(
                        oPolicy.Category,
                        bIsSuperAdmin ? "ALL" : sCategoryKey
                    ));
                const mPolicies = new Map(aPolicies.map((oPolicy) => [
                    String(oPolicy.PolicyId),
                    oPolicy
                ]));
                const oLocalData = localDashboardData(
                    aLocalRecords,
                    bIsSuperAdmin ? "ALL" : sCategoryKey
                );
                oLocalData.policies.forEach((oPolicy) => {
                    if (!mPolicies.has(String(oPolicy.PolicyId))) {
                        mPolicies.set(String(oPolicy.PolicyId), oPolicy);
                    }
                });
                const aEvaluations = aEvaluationContexts
                    .map((oContext) => oContext.getObject())
                    .filter((oEvaluation) => bIsSuperAdmin ||
                        mPolicies.has(String(oEvaluation.PolicyId)));
                const aBackendRows = aEvaluations.map((oEvaluation) => {
                    const sEvalId = String(oEvaluation.EvalId || "");
                    const sPolicyId = String(oEvaluation.PolicyId || "");
                    const oPolicy = mPolicies.get(sPolicyId);
                    const sStatus = String(oEvaluation.ResultStatus || "").trim().toUpperCase();
                    const iCorrect = asNumber(oEvaluation.CorrectAnswers);
                    const iTotal = asNumber(oEvaluation.TotalQuestions);
                    const oSubmittedAtDate = oEvaluation.SubmittedAt
                        ? new Date(oEvaluation.SubmittedAt)
                        : null;
                    return {
                        EvalId: sEvalId,
                        vendorId: String(oEvaluation.VendorId || ""),
                        policyId: sPolicyId,
                        policyTitle: String(oPolicy && oPolicy.Title || sPolicyId),
                        attemptNo: asNumber(oEvaluation.AttemptNo),
                        scoreText: iCorrect + "/" + iTotal,
                        percentText: asNumber(oEvaluation.ScorePct).toFixed(1) + "%",
                        resultStatus: sStatus,
                        isPassed: sStatus === "PASS",
                        isFailed: sStatus === "FAIL",
                        submittedAt: formatSubmittedAt(oEvaluation.SubmittedAt),
                        submittedAtDate: oSubmittedAtDate && !Number.isNaN(oSubmittedAtDate.getTime())
                            ? oSubmittedAtDate
                            : null,
                        referenceId: createReferenceId(sEvalId)
                    };
                });
                const mRows = new Map(oLocalData.rows.map((oRow) => [oRow.EvalId, oRow]));
                aBackendRows.forEach((oRow) => mRows.set(oRow.EvalId, oRow));
                const aRows = Array.from(mRows.values());

                if (bIsSuperAdmin) {
                    aRows.forEach((oRow) => {
                        if (!mPolicies.has(oRow.policyId)) {
                            mPolicies.set(oRow.policyId, {
                                PolicyId: oRow.policyId,
                                Title: oRow.policyId,
                                Category: ""
                            });
                        }
                    });
                }
                this._allEvaluationRows = aRows;
                this._dashboardPolicies = Array.from(mPolicies.values());
                this._applyEvaluationDateFilter();
                const sUpdatedAt = formatUpdatedAt(new Date());
                oAdmin.setProperty("/updatedAt", sUpdatedAt);
                oAdmin.setProperty("/dashboardSubtitle",
                    sLocalStoreError
                        ? "Live SAP results · local assessment history unavailable"
                        : "Live SAP results and browser-saved vendor assessments");
                if (sLocalStoreError) {
                    oAdmin.setProperty("/error",
                        "Local assessment history is unavailable: " + sLocalStoreError);
                }
            } catch (oError) {
                if (iRequestId !== this._requestId) {
                    return;
                }
                const iStatus = oError && (oError.status ||
                    (oError.response && oError.response.statusCode));
                const oLocalData = localDashboardData(
                    aLocalRecords,
                    bIsSuperAdmin ? "ALL" : sCategoryKey
                );
                this._allEvaluationRows = oLocalData.rows;
                this._dashboardPolicies = oLocalData.policies;
                this._applyEvaluationDateFilter();
                oAdmin.setProperty("/error",
                    iStatus === 401 || iStatus === 403
                        ? "The SAP backend requires authentication to load the admin dashboard."
                        : "Dashboard data could not be loaded from SAP. Check the connection and try again." +
                            (oLocalData.rows.length
                                ? " Showing assessments saved in this browser."
                                : ""));
            } finally {
                if (iRequestId === this._requestId) {
                    oAdmin.setProperty("/loading", false);
                    this._destroyBindings();
                }
            }
        },

        onEvaluationDateRangeChange(oEvent) {
            if (oEvent.getParameter("valid") === false) {
                return;
            }
            const oDateRange = this.byId("evaluationDateRange");
            const oSelectedStart = oDateRange.getDateValue();
            const oSelectedEnd = oDateRange.getSecondDateValue();
            if (!oSelectedStart && !oSelectedEnd) {
                this._dateRange = null;
            } else {
                const oStartDate = oSelectedStart || oSelectedEnd;
                const oEndDate = oSelectedEnd || oSelectedStart;
                this._dateRange = {
                    start: new Date(
                        oStartDate.getFullYear(),
                        oStartDate.getMonth(),
                        oStartDate.getDate(),
                        0,
                        0,
                        0,
                        0
                    ),
                    end: new Date(
                        oEndDate.getFullYear(),
                        oEndDate.getMonth(),
                        oEndDate.getDate(),
                        23,
                        59,
                        59,
                        999
                    )
                };
            }
            this._applyEvaluationDateFilter();
        },

        onResetEvaluationDateFilter() {
            const oDateRange = this.byId("evaluationDateRange");
            oDateRange.setDateValue(null);
            oDateRange.setSecondDateValue(null);
            this._dateRange = null;
            this._applyEvaluationDateFilter();
        },

        _applyEvaluationDateFilter() {
            const oAdmin = this.getView().getModel("admin");
            const aAllRows = this._allEvaluationRows || [];
            const aRows = aAllRows.filter((oRow) => {
                if (!this._dateRange || !oRow.submittedAtDate) {
                    return !this._dateRange;
                }
                return oRow.submittedAtDate >= this._dateRange.start &&
                    oRow.submittedAtDate <= this._dateRange.end;
            });
            const mRowsByPolicy = new Map();
            aRows.forEach((oRow) => {
                const aPolicyRows = mRowsByPolicy.get(oRow.policyId) || [];
                aPolicyRows.push(oRow);
                mRowsByPolicy.set(oRow.policyId, aPolicyRows);
            });
            const aPolicyBars = (this._dashboardPolicies || [])
                .map((oPolicy) => {
                    const sPolicyId = String(oPolicy.PolicyId);
                    const aPolicyRows = mRowsByPolicy.get(sPolicyId) || [];
                    const iAttempts = aPolicyRows.length;
                    const iPassed = aPolicyRows.filter((oRow) => oRow.isPassed).length;
                    const iFailed = aPolicyRows.filter((oRow) => oRow.isFailed).length;
                    const nPassedPct = iAttempts ? iPassed * 100 / iAttempts : 0;
                    const nFailedPct = iAttempts ? iFailed * 100 / iAttempts : 0;
                    return {
                        policyId: sPolicyId,
                        title: String(oPolicy.Title || sPolicyId),
                        attempts: iAttempts,
                        attemptsLabel: "(" + iAttempts + " attempts)",
                        passed: iPassed,
                        failed: iFailed,
                        passedWidth: nPassedPct + "%",
                        failedWidth: nFailedPct + "%",
                        showPassedSegment: nPassedPct > 0,
                        showFailedSegment: nFailedPct > 0,
                        showPassedLabel: nPassedPct >= 12,
                        showFailedLabel: nFailedPct >= 12,
                        passedLabel: iPassed + " passed",
                        failedLabel: iFailed + " failed"
                    };
                })
                .sort((oFirst, oSecond) => oFirst.title.localeCompare(oSecond.title));
            const iTotalAttempts = aRows.length;
            const iPassed = aRows.filter((oRow) => oRow.isPassed).length;
            const iFailed = aRows.filter((oRow) => oRow.isFailed).length;
            oAdmin.setProperty("/rows", aRows);
            oAdmin.setProperty("/policyBars", aPolicyBars);
            oAdmin.setProperty("/noPolicies", aPolicyBars.length === 0);
            oAdmin.setProperty("/totalAttempts", iTotalAttempts);
            oAdmin.setProperty("/passed", iPassed);
            oAdmin.setProperty("/failed", iFailed);
            oAdmin.setProperty("/passPct", formatPercent(
                iTotalAttempts ? iPassed * 100 / iTotalAttempts : 0
            ));
            oAdmin.setProperty("/failPct", formatPercent(
                iTotalAttempts ? iFailed * 100 / iTotalAttempts : 0
            ));
        },

        onExportEvaluations() {
            const aRows = this.getView().getModel("admin").getProperty("/rows") || [];
            if (!aRows.length) {
                MessageToast.show("No assessment rows are available for this filter.");
                return;
            }
            const aColumns = [
                ["Vendor ID", "vendorId"],
                ["Policy", "policyTitle"],
                ["Attempt", "attemptNo"],
                ["Score", "scoreText"],
                ["Percent", "percentText"],
                ["Status", "resultStatus"],
                ["Submitted", "submittedAt"],
                ["Reference", "referenceId"]
            ];
            const csvCell = (vValue) => {
                const sValue = vValue === null || vValue === undefined ? "" : String(vValue);
                return '"' + sValue.replace(/"/g, '""') + '"';
            };
            const sCsv = [
                aColumns.map(([sHeading]) => csvCell(sHeading)).join(","),
                ...aRows.map((oRow) => aColumns
                    .map(([, sProperty]) => csvCell(oRow[sProperty]))
                    .join(","))
            ].join("\r\n");
            const oBlob = new Blob(["\uFEFF", sCsv], { type: "text/csv;charset=utf-8" });
            const sUrl = URL.createObjectURL(oBlob);
            const oLink = document.createElement("a");
            oLink.href = sUrl;
            oLink.download = "compliance-attempts-" + new Date().toISOString().slice(0, 10) + ".csv";
            document.body.appendChild(oLink);
            oLink.click();
            oLink.remove();
            window.setTimeout(() => URL.revokeObjectURL(sUrl), 0);
        },

        onRefresh() {
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            this._loadData(AdminCategory.get(oSession));
        },

        onAdminNavSelect(oEvent) {
            const oItem = oEvent.getParameter("item");
            const sSection = oItem && oItem.getKey();
            if (ROUTES[sSection]) {
                this._router.navTo(ROUTES[sSection]);
            }
        },

        onToggleSideNavigation() {
            const oAdmin = this.getView().getModel("admin");
            oAdmin.setProperty("/sideExpanded", !oAdmin.getProperty("/sideExpanded"));
        },

        onLogout() {
            MessageBox.confirm("Log out of the Compliance Dashboard?", {
                title: "Confirm Logout",
                actions: ["Stay", "Log Out"],
                emphasizedAction: "Log Out",
                styleClass: "zvaConfirmModal",
                onClose: (sAction) => {
                    if (sAction !== "Log Out") {
                        return;
                    }
                    this._requestId = (this._requestId || 0) + 1;
                    this._destroyBindings();
                    this.getOwnerComponent().getModel("sessionModel").setData({ role: "" });
                    const oApp = this.getOwnerComponent().getModel("app");
                    if (oApp) {
                        oApp.setProperty("/screen", "login");
                        oApp.setProperty("/vendorId", "");
                        oApp.setProperty("/vendorName", "");
                        oApp.setProperty("/vendorInitial", "");
                        oApp.setProperty("/userLabel", "");
                        oApp.setProperty("/headerSubtitle", "Vendor Governance Portal");
                        oApp.setProperty("/adminIdentifier", "");
                        oApp.setProperty("/loginError", "");
                    }
                    MessageToast.show("You have been logged out.");
                    this._router.navTo("RouteLogin", {}, true);
                }
            });
        }
    });
});
