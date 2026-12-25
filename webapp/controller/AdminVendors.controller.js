sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "com/va/zvaadmindash/util/AdminCategory"
], (Controller, JSONModel, MessageToast, AdminCategory) => {
    "use strict";

    const PAGE_SIZE = 250;
    const VENDOR_SELECT = "VendorId,VendorName,VendorType,Email,Phone,IsActive";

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

    return Controller.extend("com.va.zvaadmindash.controller.AdminVendors", {
        onInit() {
            this.getView().setModel(new JSONModel({
                rows: [],
                visibleRows: [],
                search: "",
                statusFilter: "ALL",
                resultCountText: "0 vendors",
                emptyText: "No vendors registered yet.",
                loading: false,
                error: ""
            }), "vendors");
            this._loaded = false;
            this._loading = false;
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            this._scopeKey = AdminCategory.getSessionKey(oSession);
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
                const oVendors = this.getView().getModel("vendors");
                oVendors.setProperty("/rows", []);
                oVendors.setProperty("/visibleRows", []);
                this._applyFilters();
            }
            if (!this._loaded && !this._loading) {
                this._loadVendors();
            }
        },

        onRefresh() {
            this._loadVendors();
        },

        onFilterChange() {
            this._applyFilters();
        },

        async _loadVendors() {
            if (this._loading) {
                return;
            }
            const oVendors = this.getView().getModel("vendors");
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sAdminCategory = AdminCategory.get(oSession);
            const bIsSuperAdmin = AdminCategory.isSuperAdmin(oSession);
            if (isLocalAdminPreview(oSession)) {
                this._loaded = true;
                oVendors.setProperty("/rows", []);
                oVendors.setProperty("/error", "");
                oVendors.setProperty("/loading", false);
                this._applyFilters();
                return;
            }
            if (!bIsSuperAdmin && !sAdminCategory) {
                this._loaded = false;
                oVendors.setProperty("/rows", []);
                oVendors.setProperty("/visibleRows", []);
                oVendors.setProperty("/error", "The logged-in Admin has no assigned Category.");
                oVendors.setProperty("/loading", false);
                return;
            }

            const oModel = this.getOwnerComponent().getModel();
            if (!oModel) {
                oVendors.setProperty("/error", "The SAP OData service is unavailable.");
                return;
            }

            const iRequestId = ++this._requestId;
            this._loading = true;
            oVendors.setProperty("/loading", true);
            oVendors.setProperty("/error", "");
            const oBinding = oModel.bindList(
                "/Vendors",
                undefined,
                undefined,
                undefined,
                { $select: VENDOR_SELECT }
            );
            try {
                const aContexts = await requestAllContexts(oBinding);
                if (iRequestId !== this._requestId) {
                    return;
                }
                const aRows = aContexts.map((oContext) => {
                    const oVendor = oContext.getObject();
                    return Object.assign({}, oVendor, {
                        statusText: oVendor.IsActive === "X" ? "Active" : "Inactive"
                    });
                });
                oVendors.setProperty("/rows", aRows.filter((oVendor) =>
                    AdminCategory.matches(oVendor.VendorType, bIsSuperAdmin ? "ALL" : sAdminCategory)
                ));
                this._loaded = true;
                this._applyFilters();
            } catch (oError) {
                if (iRequestId !== this._requestId) {
                    return;
                }
                this._loaded = false;
                oVendors.setProperty("/error", "Could not load vendors: " + errorMessage(oError));
            } finally {
                if (iRequestId === this._requestId) {
                    this._loading = false;
                    oVendors.setProperty("/loading", false);
                }
                oBinding.destroy();
            }
        },

        _applyFilters() {
            const oVendors = this.getView().getModel("vendors");
            const sQuery = String(oVendors.getProperty("/search") || "").trim().toLowerCase();
            const sStatus = oVendors.getProperty("/statusFilter") || "ALL";
            const aRows = oVendors.getProperty("/rows") || [];
            const aVisibleRows = aRows.filter((oVendor) => {
                const bMatchesSearch = !sQuery ||
                    String(oVendor.VendorId || "").toLowerCase().includes(sQuery) ||
                    String(oVendor.VendorName || "").toLowerCase().includes(sQuery) ||
                    String(oVendor.Email || "").toLowerCase().includes(sQuery);
                const bMatchesStatus = sStatus === "ALL" ||
                    (sStatus === "ACTIVE" && oVendor.IsActive === "X") ||
                    (sStatus === "INACTIVE" && oVendor.IsActive !== "X");
                return bMatchesSearch && bMatchesStatus;
            });
            oVendors.setProperty("/visibleRows", aVisibleRows);
            oVendors.setProperty("/resultCountText", aVisibleRows.length + (
                aVisibleRows.length === 1 ? " vendor" : " vendors"
            ));
            oVendors.setProperty("/emptyText", aRows.length
                ? "No vendors match your current filters."
                : "No vendors registered yet.");
        },

        onExportCsv() {
            const aRows = this.getView().getModel("vendors").getProperty("/visibleRows") || [];
            if (!aRows.length) {
                MessageToast.show("No vendors are available for this filter.");
                return;
            }
            const aColumns = [
                ["Vendor ID", "VendorId"],
                ["Vendor Name", "VendorName"],
                ["Vendor Type", "VendorType"],
                ["Email", "Email"],
                ["Phone", "Phone"],
                ["Status", "statusText"]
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
            oLink.download = "vendors-" + new Date().toISOString().slice(0, 10) + ".csv";
            document.body.appendChild(oLink);
            oLink.click();
            oLink.remove();
            window.setTimeout(() => URL.revokeObjectURL(sUrl), 0);
        }
    });
});
