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

    function parsePolicySections(sPolicyText, sPolicyTitle) {
        const aLines = (sPolicyText || "").split(/\r?\n/);
        const aSections = [];
        let oCurrentSection = null;
        let aIntroduction = [];

        aLines.slice(1).forEach((sLine) => {
            const sTrimmed = sLine.trim();
            if (!sTrimmed) {
                if (oCurrentSection && oCurrentSection.clauses.length) {
                    oCurrentSection.clauses[oCurrentSection.clauses.length - 1].text += "\n";
                } else if (!oCurrentSection) {
                    aIntroduction.push("");
                }
                return;
            }

            const oSectionMatch = sTrimmed.match(/^\s*(\d+)\.\s+([A-Z].*)$/);
            if (oSectionMatch) {
                oCurrentSection = {
                    number: oSectionMatch[1],
                    title: oSectionMatch[2].trim(),
                    clauses: []
                };
                aSections.push(oCurrentSection);
                return;
            }

            const oClauseMatch = sTrimmed.match(/^\s*(\d+\.\d+)\s+(.*)$/);
            if (oClauseMatch && oCurrentSection) {
                oCurrentSection.clauses.push({
                    number: oClauseMatch[1],
                    text: oClauseMatch[2].trim()
                });
                return;
            }

            if (!oCurrentSection) {
                aIntroduction.push(sLine);
            } else if (oCurrentSection.clauses.length) {
                const oLastClause = oCurrentSection.clauses[oCurrentSection.clauses.length - 1];
                oLastClause.text += (oLastClause.text ? "\n" : "") + sTrimmed;
            } else {
                oCurrentSection.clauses.push({
                    number: "",
                    text: sTrimmed
                });
            }
        });

        if (aIntroduction.some((sLine) => sLine.trim())) {
            aSections.unshift({
                number: "",
                title: "Overview",
                isOverview: true,
                clauses: [{
                    number: "",
                    text: aIntroduction.join("\n").trim()
                }]
            });
        }

        if (!aSections.length && (sPolicyText || "").trim()) {
            aSections.push({
                number: "",
                title: sPolicyTitle || "Policy overview",
                isOverview: true,
                clauses: [{
                    number: "",
                    text: sPolicyText.trim()
                }]
            });
        }

        return aSections.map((oSection, iIndex) => ({
            ...oSection,
            displayTitle: toSentenceCase(oSection.title),
            isOverview: Boolean(oSection.isOverview),
            index: iIndex,
            active: false,
            read: false
        }));
    }

    return Controller.extend("com.va.zvaadmindash.controller.PolicyReader", {
        onInit() {
            this.getView().setModel(new JSONModel({
                loading: false,
                error: "",
                policyLoaded: false,
                policyId: "",
                policyTitle: "",
                policyTitleDisplay: "",
                sections: [],
                selectedSection: null,
                sectionIndex: 0,
                sectionNumber: 0,
                sectionCount: 0,
                readCount: 0,
                readPercent: 0,
                isLastSection: false,
                canGoPrevious: false,
                canGoNext: false,
                acknowledged: false,
                attemptNumber: 1,
                alreadyPassed: false,
                attemptsBlocked: false,
                canStartAssessment: false
            }), "reader");

            const oAppModel = this.getOwnerComponent().getModel("app");
            if (oAppModel) {
                this.getView().setModel(oAppModel, "app");
            }

            this._router = this.getOwnerComponent().getRouter();
            this._route = this._router.getRoute("RoutePolicyReader");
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
            const sVendorId = oAppModel && oAppModel.getProperty("/vendorId");
            const sPolicyId = oEvent.getParameter("arguments").policyId;

            if (!sVendorId || oAppModel.getProperty("/screen") !== "vendor") {
                this._router.navTo("RouteLogin", {}, true);
                return;
            }

            this.getView().setModel(oAppModel, "app");
            this._loadPolicy(sPolicyId, sVendorId);
        },

        _destroyBindings() {
            (this._bindings || []).forEach((oBinding) => oBinding.destroy());
            this._bindings = [];
        },

        _loadPolicy(sPolicyId, sVendorId) {
            const oReader = this.getView().getModel("reader");
            const oModel = this.getView().getModel();
            const iRequestId = (this._requestId || 0) + 1;
            this._requestId = iRequestId;
            this._destroyBindings();

            oReader.setData({
                loading: true,
                error: "",
                policyLoaded: false,
                policyId: sPolicyId,
                policyTitle: "",
                policyTitleDisplay: "",
                sections: [],
                selectedSection: null,
                sectionIndex: 0,
                sectionNumber: 0,
                sectionCount: 0,
                readCount: 0,
                readPercent: 0,
                isLastSection: false,
                canGoPrevious: false,
                canGoNext: false,
                acknowledged: false,
                attemptNumber: 1,
                alreadyPassed: false,
                attemptsBlocked: false,
                canStartAssessment: false
            });

            if (!oModel) {
                oReader.setProperty("/loading", false);
                oReader.setProperty("/error", "The SAP OData service is not available. Return to the portal and try again.");
                return;
            }

            const sPolicyKey = escapeODataLiteral(sPolicyId);
            const sVendorKey = escapeODataLiteral(sVendorId);
            const oPolicyBinding = oModel.bindContext(
                "/Policy('" + sPolicyKey + "')",
                undefined,
                { $select: "PolicyId,Title,Description,IsActive" }
            );
            const oEvaluationsBinding = oModel.bindList(
                "/Evaluation",
                undefined,
                undefined,
                undefined,
                {
                    $select: "ResultStatus",
                    $filter: "VendorId eq '" + sVendorKey + "' and PolicyId eq '" + sPolicyKey + "'"
                }
            );
            this._bindings = [oPolicyBinding, oEvaluationsBinding];

            Promise.all([
                oPolicyBinding.requestObject(),
                oEvaluationsBinding.requestContexts(0, 1000)
            ]).then(([oPolicy, aEvaluationContexts]) => {
                if (iRequestId !== this._requestId) {
                    return;
                }
                if (!oPolicy || oPolicy.IsActive !== "X") {
                    throw new Error("This policy is not available or is no longer active.");
                }

                const aSections = parsePolicySections(oPolicy.Description, oPolicy.Title);
                if (!aSections.length) {
                    throw new Error("The policy has no readable sections.");
                }

                const aEvaluations = aEvaluationContexts.map((oContext) => oContext.getObject());
                const bAlreadyPassed = aEvaluations.some((oEvaluation) =>
                    String(oEvaluation.ResultStatus || "").toUpperCase() === "PASS"
                );
                oReader.setProperty("/policyTitle", oPolicy.Title || "");
                oReader.setProperty("/policyTitleDisplay", toSentenceCase(oPolicy.Title || ""));
                oReader.setProperty("/sections", aSections);
                oReader.setProperty("/sectionCount", aSections.length);
                oReader.setProperty("/policyLoaded", true);
                oReader.setProperty("/alreadyPassed", bAlreadyPassed);
                oReader.setProperty("/attemptsBlocked", !bAlreadyPassed && aEvaluations.length >= 3);
                oReader.setProperty("/attemptNumber", Math.min(aEvaluations.length + 1, 3));
                this._selectSection(0);
            }).catch((oError) => {
                if (iRequestId !== this._requestId) {
                    return;
                }
                const iStatus = oError && (oError.status ||
                    (oError.response && oError.response.statusCode));
                const sError = oError && oError.message ? oError.message : String(oError);
                const bAuthenticationRequired = iStatus === 401 || iStatus === 403 ||
                    /unauthorized|forbidden|authentication|\b401\b|\b403\b/i.test(sError);
                oReader.setProperty(
                    "/error",
                    bAuthenticationRequired
                        ? "The SAP backend requires authentication to read this policy and its attempts."
                        : sError === "This policy is not available or is no longer active."
                            ? sError
                            : "The policy or previous assessment attempts could not be loaded from SAP. Check your connection and try again."
                );
            }).finally(() => {
                if (iRequestId === this._requestId) {
                    oReader.setProperty("/loading", false);
                    this._destroyBindings();
                }
            });
        },

        _selectSection(iSectionIndex) {
            const oReader = this.getView().getModel("reader");
            const aSections = oReader.getProperty("/sections") || [];
            if (iSectionIndex < 0 || iSectionIndex >= aSections.length) {
                return;
            }

            const aUpdatedSections = aSections.map((oSection, iIndex) => ({
                ...oSection,
                active: iIndex === iSectionIndex,
                read: oSection.read || iIndex === iSectionIndex
            }));
            const iReadCount = aUpdatedSections.filter((oSection) => oSection.read).length;
            oReader.setProperty("/sections", aUpdatedSections);
            oReader.setProperty("/sectionIndex", iSectionIndex);
            oReader.setProperty("/sectionNumber", iSectionIndex + 1);
            oReader.setProperty("/sectionCount", aUpdatedSections.length);
            oReader.setProperty("/selectedSection", aUpdatedSections[iSectionIndex]);
            oReader.setProperty("/readCount", iReadCount);
            oReader.setProperty("/readPercent", Math.round(iReadCount * 100 / aUpdatedSections.length));
            oReader.setProperty("/isLastSection", iSectionIndex === aUpdatedSections.length - 1);
            oReader.setProperty("/canGoPrevious", iSectionIndex > 0);
            oReader.setProperty("/canGoNext", iSectionIndex < aUpdatedSections.length - 1);
            this._updateStartAvailability();
        },

        _updateStartAvailability() {
            const oReader = this.getView().getModel("reader");
            const aSections = oReader.getProperty("/sections") || [];
            const bAllSectionsRead = aSections.length > 0 &&
                aSections.every((oSection) => oSection.read);
            oReader.setProperty(
                "/canStartAssessment",
                oReader.getProperty("/policyLoaded") &&
                    bAllSectionsRead &&
                    oReader.getProperty("/acknowledged") &&
                    !oReader.getProperty("/alreadyPassed") &&
                    !oReader.getProperty("/attemptsBlocked")
            );
        },

        onSectionRowPress(oEvent) {
            const oContext = oEvent.getSource().getBindingContext("reader");
            if (oContext) {
                this._selectSection(oContext.getProperty("index"));
            }
        },

        onPreviousSection() {
            const oReader = this.getView().getModel("reader");
            this._selectSection(oReader.getProperty("/sectionIndex") - 1);
        },

        onNextSection() {
            const oReader = this.getView().getModel("reader");
            this._selectSection(oReader.getProperty("/sectionIndex") + 1);
        },

        onAcknowledgementChange(oEvent) {
            const oReader = this.getView().getModel("reader");
            oReader.setProperty("/acknowledged", oEvent.getParameter("selected") === true);
            this._updateStartAvailability();
        },

        onStartAssessment() {
            const oReader = this.getView().getModel("reader");
            if (!oReader.getProperty("/canStartAssessment")) {
                return;
            }
            this._router.navTo("RouteAssessment", {
                policyId: oReader.getProperty("/policyId")
            });
        },

        onBackToPolicies() {
            this._router.navTo("RouteView1", {}, true);
        },

        onLogout() {
            MessageBox.confirm("Log out of the Vendor Compliance Portal?", {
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
                    MessageToast.show("You have been logged out.");
                    this._router.navTo("RouteLogin", {}, true);
                }
            });
        }
    });
});
