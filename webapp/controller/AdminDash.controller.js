sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], (Controller, JSONModel, MessageBox, MessageToast) => {
    "use strict";

    const PASS_STATUSES = new Set(["PASS", "PASSED"]);
    const FAIL_STATUSES = new Set(["FAIL", "FAILED"]);
    const PAGE_SIZE = 250;

    function normalizeStatus(sStatus) {
        return String(sStatus || "").trim().toUpperCase();
    }

    function isPassed(sStatus) {
        return PASS_STATUSES.has(normalizeStatus(sStatus));
    }

    function isFailed(sStatus) {
        return FAIL_STATUSES.has(normalizeStatus(sStatus));
    }

    function asNumber(vValue) {
        const nValue = Number(vValue);
        return Number.isFinite(nValue) ? nValue : 0;
    }

    function formatPercent(nValue) {
        return (Number(nValue) || 0).toFixed(1);
    }

    function formatChartPercent(nValue) {
        const nPercent = Number(nValue) || 0;
        return Number.isInteger(nPercent) ? String(nPercent) : nPercent.toFixed(1);
    }

    function formatAverage(nValue) {
        const nAverage = Number(nValue) || 0;
        return Number.isInteger(nAverage) ? String(nAverage) : nAverage.toFixed(1);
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

    function formatSubmittedAt(vValue) {
        if (!vValue) {
            return "";
        }
        const oDate = new Date(vValue);
        if (Number.isNaN(oDate.getTime())) {
            return "";
        }
        const sDate = new Intl.DateTimeFormat("en", {
            day: "2-digit",
            month: "short"
        }).format(oDate);
        const sTime = new Intl.DateTimeFormat("en", {
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23"
        }).format(oDate);
        return sDate + ", " + sTime;
    }

    function startOfDay(oDate) {
        const oStart = new Date(oDate.getTime());
        oStart.setHours(0, 0, 0, 0);
        return oStart;
    }

    function endOfDay(oDate) {
        const oEnd = new Date(oDate.getTime());
        oEnd.setHours(23, 59, 59, 999);
        return oEnd;
    }

    function formatDateForFilename(oDate) {
        return [
            oDate.getFullYear(),
            String(oDate.getMonth() + 1).padStart(2, "0"),
            String(oDate.getDate()).padStart(2, "0")
        ].join("-");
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

    function escapeCsv(vValue) {
        const sValue = vValue === null || vValue === undefined ? "" : String(vValue);
        return '"' + sValue.replace(/"/g, '""') + '"';
    }

    function createReferenceId(sEvalUuid) {
        const sUuid = String(sEvalUuid || "");
        return sUuid ? "REF-" + sUuid.slice(-8).toUpperCase() : "";
    }

    return Controller.extend("com.va.zvaadmindash.controller.AdminDash", {
        onInit() {
            this.getView().setModel(new JSONModel({
                loading: false,
                error: "",
                updatedAt: "",
                isNarrow: window.innerWidth <= 900,
                search: "",
                statusFilter: "ALL",
                rows: [],
                visibleRows: [],
                policyBars: [],
                totalAttempts: 0,
                passed: 0,
                failed: 0,
                passPct: "0.0",
                failPct: "0.0"
            }), "admin");

            this._router = this.getOwnerComponent().getRouter();
            this._route = this._router.getRoute("RouteAdmin");
            this._route.attachPatternMatched(this._onRouteMatched, this);
            this._onViewportResize = () => {
                const bIsNarrow = window.innerWidth <= 900;
                const oAdmin = this.getView().getModel("admin");
                if (oAdmin.getProperty("/isNarrow") !== bIsNarrow) {
                    oAdmin.setProperty("/isNarrow", bIsNarrow);
                }
            };
            window.addEventListener("resize", this._onViewportResize);
        },

        onExit() {
            if (this._route) {
                this._route.detachPatternMatched(this._onRouteMatched, this);
            }
            if (this._onViewportResize) {
                window.removeEventListener("resize", this._onViewportResize);
            }
            this._requestId = (this._requestId || 0) + 1;
            this._destroyBindings();
        },

        onAfterRendering() {
            if (!this._initialScrollDone) {
                window.scrollTo(0, 0);
                this._initialScrollDone = true;
            }
        },

        _onRouteMatched() {
            window.scrollTo(0, 0);
            const oApp = this.getOwnerComponent().getModel("app");
            const sScreen = oApp && oApp.getProperty("/screen");
            if (sScreen !== "admin") {
                this._router.navTo(sScreen === "vendor" ? "RouteView1" : "RouteLogin", {}, true);
                return;
            }

            oApp.setProperty("/vendorInitial", "A");
            oApp.setProperty("/userLabel", "Admin");
            oApp.setProperty("/headerSubtitle", "Admin Compliance Hub");
            this.getView().setModel(oApp, "app");
            this._loadData();
        },

        _destroyBindings() {
            (this._bindings || []).forEach((oBinding) => oBinding.destroy());
            this._bindings = [];
        },

        async _loadData() {
            this._destroyBindings();
            const oAdmin = this.getView().getModel("admin");
            const oModel = this.getOwnerComponent().getModel();
            const iRequestId = (this._requestId || 0) + 1;
            this._requestId = iRequestId;
            oAdmin.setProperty("/loading", true);
            oAdmin.setProperty("/error", "");

            if (!oModel) {
                oAdmin.setProperty("/error", "The SAP OData service is not available.");
                oAdmin.setProperty("/loading", false);
                return;
            }

            const oEvaluationsBinding = oModel.bindList(
                "/Evaluations",
                undefined,
                undefined,
                undefined,
                {
                    $select: "VendorId,PolicyId,AttemptNo,Score,TotalQues,Percentage,ResultStatus,SubmittedAt,EvalUuid",
                    $orderby: "SubmittedAt desc"
                }
            );
            const oPoliciesBinding = oModel.bindList(
                "/Policies",
                undefined,
                undefined,
                undefined,
                { $select: "PolicyId,PolicyTitle" }
            );
            const oVendorsBinding = oModel.bindList(
                "/Vendors",
                undefined,
                undefined,
                undefined,
                { $select: "VendorId" }
            );
            this._bindings = [oEvaluationsBinding, oPoliciesBinding, oVendorsBinding];

            try {
                const [aEvaluationContexts, aPolicyContexts, aVendorContexts] = await Promise.all([
                    requestAllContexts(oEvaluationsBinding),
                    requestAllContexts(oPoliciesBinding),
                    requestAllContexts(oVendorsBinding)
                ]);
                if (iRequestId !== this._requestId) {
                    return;
                }

                const aEvaluations = aEvaluationContexts.map((oContext) => oContext.getObject());
                const aPolicies = aPolicyContexts.map((oContext) => oContext.getObject());
                const aVendors = aVendorContexts.map((oContext) => oContext.getObject());
                const mVendorIds = new Set(aVendors
                    .map((oVendor) => String(oVendor.VendorId || "").trim().toUpperCase())
                    .filter(Boolean));
                const mPolicyTitles = new Map(aPolicies.map((oPolicy) => [
                    String(oPolicy.PolicyId),
                    String(oPolicy.PolicyTitle || "")
                ]));
                const aRows = aEvaluations
                    .filter((oEvaluation) => mVendorIds.has(
                        String(oEvaluation.VendorId || "").trim().toUpperCase()
                    ))
                    .map((oEvaluation) => {
                        const sStatus = normalizeStatus(oEvaluation.ResultStatus);
                        return {
                            EvalUuid: String(oEvaluation.EvalUuid || ""),
                            vendorId: String(oEvaluation.VendorId || "").trim(),
                            policyId: String(oEvaluation.PolicyId || ""),
                            policyTitle: mPolicyTitles.get(String(oEvaluation.PolicyId)) || "",
                            attemptNo: oEvaluation.AttemptNo,
                            score: oEvaluation.Score,
                            totalQues: oEvaluation.TotalQues,
                            scoreText: String(oEvaluation.Score) + "/" + String(oEvaluation.TotalQues),
                            percentage: oEvaluation.Percentage,
                            percentageText: formatChartPercent(oEvaluation.Percentage) + "%",
                            resultStatus: isPassed(sStatus) ? "PASS" : (isFailed(sStatus) ? "FAIL" : sStatus),
                            isPassed: isPassed(sStatus),
                            isFailed: isFailed(sStatus),
                            submittedAt: formatSubmittedAt(oEvaluation.SubmittedAt),
                            submittedAtRaw: oEvaluation.SubmittedAt,
                            referenceId: createReferenceId(oEvaluation.EvalUuid)
                        };
                    });

                this._allRows = aRows;
                this._allPolicies = aPolicies;
                this._applyFilters();
            } catch (oError) {
                if (iRequestId !== this._requestId) {
                    return;
                }
                const iStatus = oError && (oError.status ||
                    (oError.response && oError.response.statusCode));
                const sError = oError && oError.message ? oError.message : String(oError);
                const bAuthenticationRequired = iStatus === 401 || iStatus === 403 ||
                    /\b401\b|\b403\b/.test(sError);
                oAdmin.setProperty(
                    "/error",
                    bAuthenticationRequired
                        ? "The SAP backend requires authentication to load the admin dashboard."
                        : sError
                );
            } finally {
                if (iRequestId === this._requestId) {
                    oAdmin.setProperty("/loading", false);
                    this._destroyBindings();
                }
            }
        },

        _updateDashboard(aRows, aPolicies, bUpdateTimestamp) {
            const oAdmin = this.getView().getModel("admin");
            const iTotal = aRows.length;
            const iPassed = aRows.filter((oRow) => oRow.isPassed).length;
            const iFailed = aRows.filter((oRow) => oRow.isFailed).length;
            const nPassPct = iTotal ? iPassed * 100 / iTotal : 0;
            const nFailPct = iTotal ? iFailed * 100 / iTotal : 0;
            const mRowsByPolicy = new Map();
            aRows.forEach((oRow) => {
                const aPolicyRows = mRowsByPolicy.get(oRow.policyId) || [];
                aPolicyRows.push(oRow);
                mRowsByPolicy.set(oRow.policyId, aPolicyRows);
            });

            const mPolicyTitles = new Map(aPolicies.map((oPolicy) => [
                String(oPolicy.PolicyId),
                String(oPolicy.PolicyTitle || "")
            ]));
            const aPolicyIds = new Set([
                ...aPolicies.map((oPolicy) => String(oPolicy.PolicyId)),
                ...mRowsByPolicy.keys()
            ]);
            const aPolicyBars = Array.from(aPolicyIds).map((sPolicyId) => {
                const aPolicyRows = mRowsByPolicy.get(sPolicyId) || [];
                const iAttempts = aPolicyRows.length;
                const iPolicyPassed = aPolicyRows.filter((oRow) => oRow.isPassed).length;
                const iPolicyFailed = aPolicyRows.filter((oRow) => oRow.isFailed).length;
                const nPassedPct = iAttempts ? iPolicyPassed * 100 / iAttempts : 0;
                const nFailedPct = iAttempts ? iPolicyFailed * 100 / iAttempts : 0;
                const nAverageScore = iAttempts
                    ? aPolicyRows.reduce((nSum, oRow) => nSum + asNumber(oRow.score), 0) / iAttempts
                    : 0;
                const nAverageTotal = iAttempts
                    ? aPolicyRows.reduce((nSum, oRow) => nSum + asNumber(oRow.totalQues), 0) / iAttempts
                    : 0;

                return {
                    policyId: sPolicyId,
                    title: mPolicyTitles.get(sPolicyId) || "",
                    attempts: iAttempts,
                    passedWidth: nPassedPct ? nPassedPct.toFixed(1) + "%" : "0%",
                    failedWidth: nFailedPct ? nFailedPct.toFixed(1) + "%" : "0%",
                    showPassedSegment: nPassedPct > 0,
                    showFailedSegment: nFailedPct > 0,
                    showPassedLabel: nPassedPct >= 22,
                    showFailedLabel: nFailedPct >= 22,
                    passedLabel: iPolicyPassed + " Passed (" + formatChartPercent(nPassedPct) + "%)",
                    failedLabel: iPolicyFailed + " Failed (" + formatChartPercent(nFailedPct) + "%)",
                    noAttempts: iAttempts === 0,
                    isCompliant: nPassedPct >= 70,
                    complianceText: formatChartPercent(nPassedPct) + "% Compliance Rate",
                    averageScoreText: iAttempts
                        ? "Average Score: " + formatAverage(nAverageScore) + " / " + formatAverage(nAverageTotal)
                        : "Average Score: — / —"
                };
            }).sort((oFirst, oSecond) => oFirst.policyId.localeCompare(oSecond.policyId));

            oAdmin.setProperty("/rows", aRows);
            oAdmin.setProperty("/policyBars", aPolicyBars);
            oAdmin.setProperty("/totalAttempts", iTotal);
            oAdmin.setProperty("/passed", iPassed);
            oAdmin.setProperty("/failed", iFailed);
            oAdmin.setProperty("/passPct", formatPercent(nPassPct));
            oAdmin.setProperty("/failPct", formatPercent(nFailPct));
            if (bUpdateTimestamp !== false) {
                oAdmin.setProperty("/updatedAt", formatUpdatedAt(new Date()));
            }
        },

        _applyFilters() {
            const oAdmin = this.getView().getModel("admin");
            const sSearch = String(oAdmin.getProperty("/search") || "").trim().toLowerCase();
            const sStatus = oAdmin.getProperty("/statusFilter") || "ALL";
            const oStartDate = this._dateFilterStart;
            const oEndDate = this._dateFilterEnd;
            const aRows = this._allRows || [];
            const aVisibleRows = aRows.filter((oRow) => {
                const bStatusMatches = sStatus === "ALL" ||
                    (sStatus === "PASS" && oRow.isPassed) ||
                    (sStatus === "FAIL" && oRow.isFailed);
                const sSearchable = [oRow.vendorId, oRow.policyId, oRow.referenceId]
                    .join(" ")
                    .toLowerCase();
                const oSubmittedAt = oRow.submittedAtRaw ? new Date(oRow.submittedAtRaw) : null;
                const bDateMatches = !oStartDate || !oEndDate ||
                    (oSubmittedAt && !Number.isNaN(oSubmittedAt.getTime()) &&
                        oSubmittedAt >= oStartDate && oSubmittedAt <= oEndDate);
                return bStatusMatches &&
                    bDateMatches &&
                    (!sSearch || sSearchable.includes(sSearch));
            });
            this._aFilteredEvaluations = aVisibleRows;
            oAdmin.setProperty("/visibleRows", aVisibleRows);
            this._updateDashboard(aVisibleRows, this._allPolicies || [], false);
        },

        onSearchChange(oEvent) {
            const sSearch = oEvent.getParameter("newValue") || oEvent.getParameter("query") || "";
            this.getView().getModel("admin").setProperty("/search", sSearch);
            this._applyFilters();
        },

        onStatusFilter(oEvent) {
            const oItem = oEvent.getParameter("item");
            const sStatus = oItem ? oItem.getKey() : oEvent.getSource().getSelectedKey();
            this.getView().getModel("admin").setProperty("/statusFilter", sStatus || "ALL");
            this._applyFilters();
        },

        onDateFilterChange(oEvent) {
            if (oEvent.getParameter("valid") === false) {
                return;
            }

            const oDateRange = oEvent.getSource();
            const oStartDate = oDateRange.getDateValue();
            const oSelectedEndDate = oDateRange.getSecondDateValue();
            if (!oStartDate) {
                this._dateFilterStart = null;
                this._dateFilterEnd = null;
            } else {
                const oEndDate = oSelectedEndDate || oStartDate;
                this._dateFilterStart = startOfDay(oStartDate);
                this._dateFilterEnd = endOfDay(oEndDate);
            }
            this._applyFilters();
        },

        onClearDateFilter() {
            this._dateFilterStart = null;
            this._dateFilterEnd = null;
            const oDateRange = this.byId("evaluationDateRange");
            if (oDateRange) {
                oDateRange.setDateValue(null);
                oDateRange.setSecondDateValue(null);
            }
            this._applyFilters();
        },

        onRefresh() {
            this._loadData();
        },

        onOpenResult(oEvent) {
            const oContext = oEvent.getSource().getBindingContext("admin");
            const sEvalUuid = oContext && oContext.getProperty("EvalUuid");
            if (!sEvalUuid) {
                MessageToast.show("The saved assessment result could not be opened.");
                return;
            }
            this._router.navTo("RouteResult", { evalId: sEvalUuid });
        },

        onExportReport() {
            const aRows = this._aFilteredEvaluations || [];
            if (aRows.length === 0) {
                MessageToast.show("There are no assessment records to export.");
                return;
            }

            const aCsvRows = [
                ["Vendor ID", "Policy ID", "Attempt", "Score", "Total Questions", "Percentage", "Status", "Submitted", "Reference ID"],
                ...aRows.map((oRow) => [
                    oRow.vendorId,
                    oRow.policyId,
                    oRow.attemptNo,
                    oRow.score,
                    oRow.totalQues,
                    oRow.percentage,
                    oRow.resultStatus,
                    oRow.submittedAtRaw,
                    oRow.referenceId
                ])
            ];
            const sCsv = "\uFEFF" + aCsvRows.map((aRow) => aRow.map(escapeCsv).join(",")).join("\r\n");
            const oUrl = URL.createObjectURL(new Blob([sCsv], { type: "text/csv;charset=utf-8" }));
            const oLink = document.createElement("a");
            oLink.href = oUrl;
            const sDateRange = this._dateFilterStart && this._dateFilterEnd
                ? "_" + formatDateForFilename(this._dateFilterStart) +
                    "_to_" + formatDateForFilename(this._dateFilterEnd)
                : "";
            oLink.download = "Compliance_Report" + sDateRange + ".csv";
            document.body.appendChild(oLink);
            oLink.click();
            oLink.remove();
            URL.revokeObjectURL(oUrl);
        },

        onLogout() {
            if (this._logoutDialogOpen) {
                return;
            }
            this._logoutDialogOpen = true;
            MessageBox.confirm("Log out of the Compliance Dashboard?", {
                title: "Confirm Logout",
                actions: ["Stay", "Log Out"],
                emphasizedAction: "Log Out",
                styleClass: "zvaConfirmModal",
                onClose: (sAction) => {
                    this._logoutDialogOpen = false;
                    if (sAction !== "Log Out") {
                        return;
                    }
                    this._requestId = (this._requestId || 0) + 1;
                    this._destroyBindings();
                    const oApp = this.getOwnerComponent().getModel("app");
                    if (oApp) {
                        oApp.setProperty("/screen", "login");
                        oApp.setProperty("/vendorId", "");
                        oApp.setProperty("/vendorInitial", "");
                        oApp.setProperty("/adminPin", "");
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
