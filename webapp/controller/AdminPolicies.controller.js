sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/core/Fragment",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], (Controller, JSONModel, Filter, FilterOperator, Fragment, MessageBox, MessageToast) => {
    "use strict";

    const PAGE_SIZE = 250;
    const POLICY_NAMESPACE = "com.sap.gateway.srvd.zui_va_compliance.v0001";
    const POLICY_SELECT = [
        "PolicyId",
        "Title",
        "Description",
        "Category",
        "RiskLevel",
        "TargetType",
        "PassScore",
        "VersionNo",
        "IsActive",
        "IsDeleted"
    ].join(",");
    const CATEGORY_VALUES = ["IT", "HR", "FIN", "SAFETY", "LOGISTICS"];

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

    async function extractPdfText(oFile) {
        const oPdfJs = window.pdfjsLib;
        if (!oPdfJs || typeof oPdfJs.getDocument !== "function") {
            throw new Error("PDF.js could not be loaded. Check the connection and try again.");
        }

        const aBuffer = await new Promise((resolve, reject) => {
            const oReader = new FileReader();
            oReader.onload = () => resolve(oReader.result);
            oReader.onerror = () => reject(new Error("The selected PDF could not be read."));
            oReader.readAsArrayBuffer(oFile);
        });
        const oDocument = await oPdfJs.getDocument({
            data: new Uint8Array(aBuffer)
        }).promise;
        const aPages = [];
        for (let iPage = 1; iPage <= oDocument.numPages; iPage += 1) {
            const oPage = await oDocument.getPage(iPage);
            const oContent = await oPage.getTextContent();
            let sPageText = "";
            oContent.items.forEach((oItem) => {
                if (typeof oItem.str !== "string") {
                    return;
                }
                sPageText += oItem.str + (oItem.hasEOL ? "\n" : " ");
            });
            aPages.push(sPageText
                .replace(/[ \t]+/g, " ")
                .replace(/ *\n */g, "\n")
                .replace(/\n{3,}/g, "\n\n")
                .trim());
        }
        return {
            text: aPages.filter(Boolean).join("\n\n"),
            pageCount: oDocument.numPages
        };
    }

    function errorMessage(oError) {
        return oError && oError.message
            ? oError.message
            : "The request could not be completed. Check your connection and try again.";
    }

    return Controller.extend("com.va.zvaadmindash.controller.AdminPolicies", {
        onInit() {
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sSessionCategory = String(oSession && oSession.getProperty("/category") || "").trim();
            const bIsSuperAdmin = sSessionCategory.toUpperCase() === "ALL";
            const sAdminCategory = bIsSuperAdmin ? "" : sSessionCategory.toUpperCase();
            const aCategoryKeys = Array.from(new Set(CATEGORY_VALUES.concat(sAdminCategory ? [sAdminCategory] : [])));
            const aCategories = [{ key: "ALL", text: "All categories" }].concat(
                aCategoryKeys.map((sCategory) => ({ key: sCategory, text: sCategory }))
            );
            const aFormCategories = aCategoryKeys.map((sCategory) => ({
                key: sCategory,
                text: sCategory
            }));

            this.getView().setModel(new JSONModel({
                rows: [],
                visibleRows: [],
                categories: aCategories,
                adminCategory: sAdminCategory,
                isSuperAdmin: bIsSuperAdmin,
                categoryLocked: Boolean(sAdminCategory),
                resultCountText: "0 policies",
                emptyText: "No policies created yet. Click '+ New Policy' to add one.",
                search: "",
                categoryFilter: sAdminCategory || "ALL",
                riskFilter: "ALL",
                statusFilter: "ALL",
                loading: false,
                error: ""
            }), "policies");
            this.getView().setModel(new JSONModel({
                isEdit: false,
                dialogTitle: "Create Policy",
                PolicyId: "",
                Title: "",
                Description: "",
                Category: sAdminCategory,
                RiskLevel: "HIGH",
                TargetType: "ALL",
                PassScore: 70,
                VersionNo: "v1.0",
                categoryEditable: bIsSuperAdmin,
                categories: aFormCategories
            }), "policyForm");
            this._contexts = new Map();
            this._loaded = false;
            this._loading = false;
        },

        onExit() {
            if (this._dialog) {
                this._dialog.destroy();
                this._dialog = null;
            }
            if (this._listBinding) {
                this._listBinding.destroy();
                this._listBinding = null;
            }
        },

        onEnter() {
            if (!this._loaded && !this._loading) {
                this._loadPolicies();
            }
        },

        onRefresh() {
            this._loadPolicies();
        },

        onFilterChange() {
            this._applyFilters();
        },

        async _loadPolicies() {
            if (this._loading) {
                return;
            }
            const oModel = this.getOwnerComponent().getModel();
            const oPolicies = this.getView().getModel("policies");
            const oSession = this.getOwnerComponent().getModel("sessionModel");

            if (isLocalAdminPreview(oSession)) {
                this._loaded = true;
                oPolicies.setProperty("/rows", []);
                oPolicies.setProperty("/error", "");
                oPolicies.setProperty("/loading", false);
                this._applyFilters();
                return;
            }

            this._loading = true;
            oPolicies.setProperty("/loading", true);
            oPolicies.setProperty("/error", "");
            oPolicies.setProperty("/emptyText", "No policies created yet. Click '+ New Policy' to add one.");
            this._contexts.clear();
            if (this._listBinding) {
                this._listBinding.destroy();
                this._listBinding = null;
            }
            const aFilters = [new Filter("IsDeleted", FilterOperator.NE, "X")];
            const sAdminCategory = oPolicies.getProperty("/adminCategory");
            if (sAdminCategory) {
                aFilters.push(new Filter("Category", FilterOperator.EQ, sAdminCategory));
            }
            const oBinding = oModel.bindList(
                "/Policy",
                null,
                null,
                aFilters.length === 1
                    ? aFilters
                    : [new Filter({ filters: aFilters, and: true })],
                { $select: POLICY_SELECT }
            );
            this._listBinding = oBinding;
            let bLoadSucceeded = false;

            try {
                const aContexts = await requestAllContexts(oBinding);
                const aRows = aContexts.map((oContext) => {
                    const oPolicy = oContext.getObject();
                    this._contexts.set(oPolicy.PolicyId, oContext);
                    return Object.assign({}, oPolicy, {
                        passScoreLabel: oPolicy.RiskLevel === "LOW"
                            ? "Ack Only"
                            : String(oPolicy.PassScore) + "%",
                        statusText: oPolicy.IsActive === "X" ? "Active" : "Inactive"
                    });
                });
                oPolicies.setProperty("/rows", aRows);
                this._loaded = true;
                bLoadSucceeded = true;
                this._applyFilters();
            } catch (oError) {
                this._loaded = false;
                oPolicies.setProperty("/error", "Could not load policies: " + errorMessage(oError));
            } finally {
                this._loading = false;
                oPolicies.setProperty("/loading", false);
                if (!bLoadSucceeded && this._listBinding === oBinding) {
                    oBinding.destroy();
                    this._listBinding = null;
                }
            }
        },

        _applyFilters() {
            const oPolicies = this.getView().getModel("policies");
            const sQuery = String(oPolicies.getProperty("/search") || "").trim().toLowerCase();
            const sAdminCategory = oPolicies.getProperty("/adminCategory");
            const sCategory = oPolicies.getProperty("/categoryFilter") || "ALL";
            const sRisk = oPolicies.getProperty("/riskFilter") || "ALL";
            const sStatus = oPolicies.getProperty("/statusFilter") || "ALL";
            const aRows = oPolicies.getProperty("/rows") || [];
            const aVisibleRows = aRows.filter((oRow) => {
                const bMatchesSearch = !sQuery ||
                    String(oRow.Title || "").toLowerCase().includes(sQuery) ||
                    String(oRow.PolicyId || "").toLowerCase().includes(sQuery);
                const bMatchesCategory = sAdminCategory
                    ? oRow.Category === sAdminCategory
                    : sCategory === "ALL" || oRow.Category === sCategory;
                const bMatchesRisk = sRisk === "ALL" || oRow.RiskLevel === sRisk;
                const bMatchesStatus = sStatus === "ALL" ||
                    (sStatus === "ACTIVE" && oRow.IsActive === "X") ||
                    (sStatus === "INACTIVE" && oRow.IsActive !== "X");
                return bMatchesSearch && bMatchesCategory && bMatchesRisk && bMatchesStatus;
            });
            oPolicies.setProperty("/visibleRows", aVisibleRows);
            oPolicies.setProperty("/resultCountText", aVisibleRows.length + (
                aVisibleRows.length === 1 ? " policy" : " policies"
            ));
            oPolicies.setProperty("/emptyText", aRows.length
                ? "No policies match your current filters."
                : "No policies created yet. Click '+ New Policy' to add one.");
        },

        async onNewPolicy() {
            const oPolicies = this.getView().getModel("policies");
            const sCategory = oPolicies.getProperty("/adminCategory");
            const bIsSuperAdmin = oPolicies.getProperty("/isSuperAdmin");
            if (!bIsSuperAdmin && !sCategory) {
                MessageBox.error("Your Admin account has no assigned category. Contact an administrator before creating policies.");
                return;
            }
            this.getView().getModel("policyForm").setData({
                isEdit: false,
                dialogTitle: "Create Policy",
                PolicyId: "",
                Title: "",
                Description: "",
                Category: sCategory,
                RiskLevel: "HIGH",
                TargetType: "ALL",
                PassScore: 70,
                VersionNo: "v1.0",
                categoryEditable: bIsSuperAdmin,
                categories: this.getView().getModel("policyForm").getProperty("/categories")
            });
            await this._openDialog();
        },

        async onEditPolicy(oEvent) {
            const oRow = oEvent.getSource().getBindingContext("policies").getObject();
            const oPolicies = this.getView().getModel("policies");
            const bIsSuperAdmin = oPolicies.getProperty("/isSuperAdmin");
            const sAdminCategory = oPolicies.getProperty("/adminCategory");
            if (!bIsSuperAdmin && !sAdminCategory) {
                MessageBox.error("Your Admin account has no assigned category. Contact an administrator before editing policies.");
                return;
            }
            this.getView().getModel("policyForm").setData({
                isEdit: true,
                dialogTitle: "Edit Policy",
                PolicyId: oRow.PolicyId,
                Title: oRow.Title,
                Description: oRow.Description,
                Category: bIsSuperAdmin ? oRow.Category : sAdminCategory,
                RiskLevel: oRow.RiskLevel,
                TargetType: oRow.TargetType,
                PassScore: oRow.PassScore,
                VersionNo: oRow.VersionNo,
                categoryEditable: bIsSuperAdmin,
                categories: this.getView().getModel("policyForm").getProperty("/categories")
            });
            await this._openDialog();
        },

        async _openDialog() {
            if (!this._dialog) {
                this._dialog = await Fragment.load({
                    id: this.getView().getId(),
                    name: "com.va.zvaadmindash.view.fragments.PolicyEditDialog",
                    controller: this
                });
                this.getView().addDependent(this._dialog);
            }
            const oFileUploader = this.byId("policyFileUploader");
            if (oFileUploader) {
                oFileUploader.clear();
            }
            this._dialog.open();
        },

        onRiskLevelChange(oEvent) {
            const sRiskLevel = oEvent.getSource().getSelectedKey();
            const oForm = this.getView().getModel("policyForm");
            oForm.setProperty("/RiskLevel", sRiskLevel);
            if (sRiskLevel === "HIGH" && !Number(oForm.getProperty("/PassScore"))) {
                oForm.setProperty("/PassScore", 70);
            }
        },

        onCancelPolicy() {
            if (this._dialog) {
                this._dialog.close();
            }
        },

        async onSavePolicy() {
            const oFormModel = this.getView().getModel("policyForm");
            const oForm = oFormModel.getData();
            const oPoliciesModel = this.getView().getModel("policies");
            const bIsSuperAdmin = oPoliciesModel.getProperty("/isSuperAdmin");
            const sPolicyId = String(oForm.PolicyId || "").trim();
            const sTitle = String(oForm.Title || "").trim();
            const sDescription = String(oForm.Description || "").trim();
            const sAdminCategory = String(oPoliciesModel.getProperty("/adminCategory") || "").trim();
            const sCategory = bIsSuperAdmin
                ? String(oForm.Category || "").trim().toUpperCase()
                : sAdminCategory;
            const sRiskLevel = String(oForm.RiskLevel || "").trim();
            const sTargetType = String(oForm.TargetType || "").trim();
            const sVersionNo = String(oForm.VersionNo || "").trim();
            const nPassScore = sRiskLevel === "LOW" ? 0 : Number(oForm.PassScore);

            if ((!oForm.isEdit && !sPolicyId) || sPolicyId.length > 10) {
                MessageBox.error("Enter a Policy ID with a maximum of 10 characters.");
                return;
            }
            if (!bIsSuperAdmin && !sAdminCategory) {
                MessageBox.error("Your Admin account has no assigned category. Contact an administrator before saving policies.");
                return;
            }
            if (!sTitle || !sCategory || !sTargetType || !sVersionNo || !sDescription) {
                MessageBox.error("Complete the required policy fields, including the description.");
                return;
            }
            if (bIsSuperAdmin) {
                const aAllowedCategories = (oFormModel.getProperty("/categories") || [])
                    .map((oCategory) => oCategory.key);
                if (aAllowedCategories.indexOf(sCategory) < 0) {
                    MessageBox.error("Select a valid policy category.");
                    return;
                }
            }
            if (sAdminCategory && sCategory !== sAdminCategory) {
                MessageBox.error("You can only manage policies in your assigned category.");
                return;
            }
            if (sRiskLevel !== "LOW" && sRiskLevel !== "HIGH") {
                MessageBox.error("Select a valid risk level: LOW or HIGH.");
                return;
            }
            if (sRiskLevel === "HIGH" &&
                (!Number.isInteger(nPassScore) || nPassScore < 0 || nPassScore > 100)) {
                MessageBox.error("Pass Score must be a whole number between 0 and 100.");
                return;
            }
            if (isLocalAdminPreview(this.getOwnerComponent().getModel("sessionModel"))) {
                MessageBox.information("Preview mode is read-only. Sign in to SAP to save policy changes.");
                return;
            }

            const oModel = this.getOwnerComponent().getModel();
            const mPolicy = {
                Title: sTitle,
                Description: sDescription,
                Category: sCategory,
                RiskLevel: sRiskLevel,
                TargetType: sTargetType,
                PassScore: nPassScore,
                VersionNo: sVersionNo
            };
            const bIsEdit = Boolean(oForm.isEdit);
            try {
                if (bIsEdit) {
                    const oContext = this._contexts.get(sPolicyId);
                    if (!oContext) {
                        throw new Error("The selected policy is no longer available. Refresh and try again.");
                    }
                    await Promise.all(Object.keys(mPolicy).map((sProperty) =>
                        oContext.setProperty(sProperty, mPolicy[sProperty])
                    ));
                    MessageToast.show("Policy updated.");
                } else {
                    const oBinding = oModel.bindList("/Policy");
                    try {
                        const oCreatedContext = oBinding.create(Object.assign({
                            PolicyId: sPolicyId,
                            IsActive: "",
                            IsDeleted: ""
                        }, mPolicy));
                        await oCreatedContext.created();
                    } finally {
                        oBinding.destroy();
                    }
                    MessageToast.show("Policy created.");
                }
                this._dialog.close();
                this._loaded = false;
                await this._loadPolicies();
            } catch (oError) {
                MessageBox.error("Could not save the policy: " + errorMessage(oError));
            }
        },

        onPolicyFileChange(oEvent) {
            const aFiles = oEvent.getParameter("files");
            const oFile = aFiles && aFiles[0];
            if (!oFile) {
                return;
            }
            const sFileName = String(oFile.name || "").toLowerCase();
            if (sFileName.endsWith(".txt")) {
                const oReader = new FileReader();
                oReader.onload = () => {
                    this.getView().getModel("policyForm").setProperty(
                        "/Description",
                        String(oReader.result || "")
                    );
                    MessageToast.show("Text file loaded into Description.");
                };
                oReader.onerror = () => {
                    MessageBox.error("Could not read the selected text file.");
                };
                oReader.readAsText(oFile);
                return;
            }
            if (!sFileName.endsWith(".pdf")) {
                MessageBox.error("Choose a .pdf or .txt file.");
                return;
            }
            extractPdfText(oFile).then((oResult) => {
                if (!oResult.text) {
                    MessageBox.information("No text was found in the PDF. Paste or edit the policy text in Description.");
                    return;
                }
                this.getView().getModel("policyForm").setProperty("/Description", oResult.text);
                MessageToast.show(
                    "Extracted " + oResult.pageCount + " pages from " + oFile.name
                );
            }).catch((oError) => {
                MessageBox.information(
                    "Could not extract PDF text: " + errorMessage(oError) +
                    " You can still paste or edit the policy text in Description; no PDF binary is stored."
                );
            });
        },

        onActivatePolicy(oEvent) {
            this._executePolicyAction(oEvent, "activatePolicy");
        },

        onDeactivatePolicy(oEvent) {
            this._executePolicyAction(oEvent, "deactivatePolicy");
        },

        onAutoAssignPolicy(oEvent) {
            this._confirmPolicyAction(oEvent, "autoAssignVendors", "Assign", (sTitle) =>
                "Auto-assign vendors to '" + sTitle + "'?"
            );
        },

        onDeletePolicy(oEvent) {
            this._confirmPolicyAction(oEvent, "softDelete", "Delete", (sTitle) =>
                "Soft-delete '" + sTitle + "'? It will be removed from this list."
            );
        },

        _confirmPolicyAction(oEvent, sAction, sConfirmLabel, fnMessage) {
            const oRow = oEvent.getSource().getBindingContext("policies").getObject();
            MessageBox.confirm(fnMessage(oRow.Title), {
                actions: ["Cancel", sConfirmLabel],
                emphasizedAction: sConfirmLabel,
                onClose: (sSelectedAction) => {
                    if (sSelectedAction === sConfirmLabel) {
                        this._executePolicyAction(oEvent, sAction);
                    }
                }
            });
        },

        async _executePolicyAction(oEvent, sAction) {
            const oRow = oEvent.getSource().getBindingContext("policies").getObject();
            if (isLocalAdminPreview(this.getOwnerComponent().getModel("sessionModel"))) {
                MessageToast.show("Preview mode is read-only.");
                return;
            }
            const oContext = this._contexts.get(oRow.PolicyId);
            if (!oContext) {
                MessageBox.error("The selected policy context is unavailable. Refresh and try again.");
                return;
            }
            let sAssignmentCategory = "";
            if (sAction === "autoAssignVendors") {
                const oSession = this.getOwnerComponent().getModel("sessionModel");
                const sSessionCategory = String(oSession && oSession.getProperty("/category") || "")
                    .trim()
                    .toUpperCase();
                const bIsSuperAdmin = sSessionCategory === "ALL";
                const sAdminCategory = bIsSuperAdmin ? "" : sSessionCategory;
                const sPolicyCategory = String(oRow.Category || "").trim().toUpperCase();
                if (!bIsSuperAdmin && !sAdminCategory) {
                    MessageBox.error("Your Admin account has no assigned category. Auto-assignment is unavailable.");
                    return;
                }
                if (sAdminCategory && sPolicyCategory !== sAdminCategory) {
                    MessageBox.error("You can only auto-assign policies in your assigned category.");
                    return;
                }
                if (!sPolicyCategory) {
                    MessageBox.error("The policy has no category. Assign a category before auto-assignment.");
                    return;
                }
                sAssignmentCategory = sPolicyCategory;
            }
            const oAction = this.getOwnerComponent().getModel().bindContext(
                POLICY_NAMESPACE + "." + sAction + "(...)",
                oContext
            );
            try {
                if (sAction === "autoAssignVendors" &&
                    String(oRow.TargetType || "").trim().toUpperCase() !== sAssignmentCategory) {
                    await oContext.setProperty("TargetType", sAssignmentCategory);
                }
                await oAction.execute();
                if (sAction === "autoAssignVendors") {
                    MessageToast.show("Policy assigned to " + sAssignmentCategory + " vendors successfully.");
                } else {
                    const sSuccess = {
                        activatePolicy: "Policy activated.",
                        deactivatePolicy: "Policy deactivated.",
                        softDelete: "Policy deleted."
                    }[sAction];
                    MessageToast.show(sSuccess);
                }
                this._loaded = false;
                await this._loadPolicies();
            } catch (oError) {
                MessageBox.error("Could not complete " + sAction + ": " + errorMessage(oError));
            } finally {
                oAction.destroy();
            }
        }
    });
});
