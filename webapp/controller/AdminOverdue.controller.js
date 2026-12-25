sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "com/va/zvaadmindash/util/AdminCategory"
], (Controller, JSONModel, MessageToast, AdminCategory) => {
    "use strict";

    const PAGE_SIZE = 250;
    const OVERDUE_SELECT = "PolicyId,PolicyTitle,Category,OverdueCount";

    function isLocalAdminPreview(oSession) {
        const sHostname = window.location.hostname;
        const bLocalHost = sHostname === "localhost" ||
            sHostname === "127.0.0.1" ||
            sHostname === "[::1]";
        return bLocalHost && oSession && oSession.getProperty("/adminId") === "PREVIEW";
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

    function errorMessage(oError) {
        return oError && oError.message
            ? oError.message
            : "The request could not be completed. Check your connection and try again.";
    }

    function csvCell(vValue) {
        const sValue = vValue === null || vValue === undefined ? "" : String(vValue);
        return '"' + sValue.replace(/"/g, '""') + '"';
    }

    function downloadCsv(sFileName, aRows) {
        const sCsv = aRows.map((aRow) => aRow.map(csvCell).join(",")).join("\r\n");
        const oBlob = new Blob(["\uFEFF", sCsv], { type: "text/csv;charset=utf-8" });
        const sUrl = URL.createObjectURL(oBlob);
        const oLink = document.createElement("a");
        oLink.href = sUrl;
        oLink.download = sFileName;
        document.body.appendChild(oLink);
        oLink.click();
        oLink.remove();
        window.setTimeout(() => URL.revokeObjectURL(sUrl), 0);
    }

    return Controller.extend("com.va.zvaadmindash.controller.AdminOverdue", {
        onInit() {
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sCategory = AdminCategory.get(oSession);
            const bIsSuperAdmin = AdminCategory.isSuperAdmin(oSession);
            const sAdminCategory = bIsSuperAdmin ? "" : sCategory;
            this.getView().setModel(new JSONModel({
                adminCategoryLabel: sAdminCategory || "ALL",
                rows: [],
                visibleRows: [],
                hasRows: false,
                hasVisibleRows: false,
                policiesWithOverdue: 0,
                totalOverdueCount: 0,
                resultCountText: "0 policies",
                search: "",
                loading: false,
                error: ""
            }), "overdue");
            this._adminCategory = sAdminCategory;
            this._isSuperAdmin = bIsSuperAdmin;
            this._scopeKey = AdminCategory.getSessionKey(oSession);
            this._loaded = false;
            this._loading = false;
            this._requestId = 0;
        },

        onEnter() {
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sScopeKey = AdminCategory.getSessionKey(oSession);
            if (this._scopeKey !== sScopeKey) {
                this._scopeKey = sScopeKey;
                this._requestId += 1;
                this._loaded = false;
                this._loading = false;
                const oOverdue = this.getView().getModel("overdue");
                oOverdue.setProperty("/rows", []);
                oOverdue.setProperty("/visibleRows", []);
                this._applyFilters();
            }
            this._adminCategory = AdminCategory.isSuperAdmin(oSession) ? "" : AdminCategory.get(oSession);
            this._isSuperAdmin = AdminCategory.isSuperAdmin(oSession);
            this.getView().getModel("overdue").setProperty(
                "/adminCategoryLabel",
                this._isSuperAdmin ? "ALL" : this._adminCategory
            );
            if (!this._loaded && !this._loading) {
                this._loadOverdue();
            }
        },

        onRefresh() {
            this._loadOverdue();
        },

        onFilterChange() {
            this._applyFilters();
        },

        onResetSearch() {
            this.getView().getModel("overdue").setProperty("/search", "");
            this._applyFilters();
        },

        async _loadOverdue() {
            if (this._loading) {
                return;
            }
            const oOverdue = this.getView().getModel("overdue");
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sCategory = AdminCategory.get(oSession);
            const bIsSuperAdmin = AdminCategory.isSuperAdmin(oSession);
            if (isLocalAdminPreview(oSession)) {
                this._loaded = true;
                oOverdue.setProperty("/rows", []);
                oOverdue.setProperty("/error", "");
                oOverdue.setProperty("/loading", false);
                this._applyFilters();
                return;
            }
            if (!bIsSuperAdmin && !sCategory) {
                this._loaded = false;
                oOverdue.setProperty("/rows", []);
                oOverdue.setProperty("/visibleRows", []);
                oOverdue.setProperty("/error", "The logged-in Admin has no assigned Category.");
                oOverdue.setProperty("/loading", false);
                this._applyFilters();
                return;
            }
            const oModel = this.getOwnerComponent().getModel();
            if (!oModel) {
                oOverdue.setProperty("/error", "The SAP OData service is unavailable.");
                return;
            }

            const iRequestId = ++this._requestId;
            this._loading = true;
            oOverdue.setProperty("/loading", true);
            oOverdue.setProperty("/error", "");
            const oBinding = oModel.bindList(
                "/OverdueDashboard",
                undefined,
                undefined,
                undefined,
                {
                    $select: OVERDUE_SELECT,
                    $$groupId: "$direct"
                }
            );
            try {
                const aContexts = await requestAllContexts(oBinding);
                if (iRequestId !== this._requestId) {
                    return;
                }
                const aRows = aContexts.map((oContext) => {
                    const oRow = oContext.getObject();
                    return Object.assign({}, oRow, {
                        OverdueCount: Number(oRow.OverdueCount) || 0
                    });
                }).filter((oRow) =>
                    oRow.OverdueCount > 0 &&
                    AdminCategory.matches(oRow.Category, bIsSuperAdmin ? "ALL" : sCategory)
                );
                oOverdue.setProperty("/rows", aRows);
                this._loaded = true;
                this._applyFilters();
            } catch (oError) {
                if (iRequestId !== this._requestId) {
                    return;
                }
                this._loaded = false;
                oOverdue.setProperty("/error", "Could not load overdue items: " + errorMessage(oError));
            } finally {
                if (iRequestId === this._requestId) {
                    this._loading = false;
                    oOverdue.setProperty("/loading", false);
                }
                oBinding.destroy();
            }
        },

        _applyFilters() {
            const oOverdue = this.getView().getModel("overdue");
            const sSearch = String(oOverdue.getProperty("/search") || "").trim().toLowerCase();
            const aRows = oOverdue.getProperty("/rows") || [];
            const aVisibleRows = aRows.filter((oRow) =>
                !sSearch ||
                String(oRow.PolicyId || "").toLowerCase().includes(sSearch) ||
                String(oRow.PolicyTitle || "").toLowerCase().includes(sSearch)
            );
            oOverdue.setProperty("/visibleRows", aVisibleRows);
            oOverdue.setProperty("/hasRows", aRows.length > 0);
            oOverdue.setProperty("/hasVisibleRows", aVisibleRows.length > 0);
            oOverdue.setProperty("/policiesWithOverdue",
                aVisibleRows.filter((oRow) => oRow.OverdueCount > 0).length
            );
            oOverdue.setProperty("/totalOverdueCount",
                aVisibleRows.reduce((iTotal, oRow) => iTotal + oRow.OverdueCount, 0)
            );
            oOverdue.setProperty("/resultCountText", aVisibleRows.length + (
                aVisibleRows.length === 1 ? " policy" : " policies"
            ));
        },

        onViewPolicy() {
            this.getOwnerComponent().getRouter().navTo("adminPolicies");
        },

        onExportCsv() {
            const aRows = this.getView().getModel("overdue").getProperty("/visibleRows") || [];
            if (!aRows.length) {
                MessageToast.show("No overdue rows are available for this filter.");
                return;
            }
            const aCsvRows = [
                ["Policy ID", "Policy Title", "Category", "Overdue Count"],
                ...aRows.map((oRow) => [
                    oRow.PolicyId,
                    oRow.PolicyTitle,
                    oRow.Category,
                    oRow.OverdueCount
                ])
            ];
            downloadCsv(
                "overdue-items-" + new Date().toISOString().slice(0, 10) + ".csv",
                aCsvRows
            );
        }
    });
});
