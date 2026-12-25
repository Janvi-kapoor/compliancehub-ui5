sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "com/va/zvaadmindash/service/vendorNotifications",
    "com/va/zvaadmindash/service/assessmentStore",
    "com/va/zvaadmindash/util/AdminCategory"
], (Controller, JSONModel, MessageBox, MessageToast, vendorNotifications, assessmentStore, AdminCategory) => {
    "use strict";

    const SVG_ICONS = {
        shieldCheck: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='24' height='24' aria-hidden='true'><path d='M12 2.5 20 5.7v5.7c0 5-3.4 8.5-8 10.1-4.6-1.6-8-5.1-8-10.1V5.7L12 2.5Z' fill='none' stroke='#1d4ed8' stroke-width='1.7' stroke-linejoin='round'/><path d='m8.2 11.9 2.5 2.5 5.2-5.4' fill='none' stroke='#1d4ed8' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>",
        document: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='24' height='24' aria-hidden='true'><path d='M6 2.8h8l4.3 4.3v14.1H6z' fill='none' stroke='#1d4ed8' stroke-width='1.7' stroke-linejoin='round'/><path d='M14 3v4.6h4.2M9 12h6.2M9 15.5h6.2' fill='none' stroke='#1d4ed8' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/></svg>",
        truckShield: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='24' height='24' aria-hidden='true'><path d='M2.5 6.5h11v10h-11zM13.5 10h4l4 4v2.5h-8z' fill='none' stroke='#1d4ed8' stroke-width='1.6' stroke-linejoin='round'/><circle cx='6.5' cy='18' r='1.8' fill='#eff6ff' stroke='#1d4ed8' stroke-width='1.5'/><circle cx='18' cy='18' r='1.8' fill='#eff6ff' stroke='#1d4ed8' stroke-width='1.5'/><path d='m18 8 .5.3 2.1.8v1.6c0 1.6-1 2.8-2.6 3.6-1.5-.8-2.5-2-2.5-3.6V9.1l2.5-1.1Z' fill='#eff6ff' stroke='#1d4ed8' stroke-width='1.2' stroke-linejoin='round'/></svg>",
        bookOpen: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='20' height='20' aria-hidden='true'><path d='M12 6.2c-2.1-2-5.1-2.4-8.3-1.6v13.8c3.2-.8 6.2-.4 8.3 1.6 2.1-2 5.1-2.4 8.3-1.6V4.6c-3.2-.8-6.2-.4-8.3 1.6Z' fill='none' stroke='#1d4ed8' stroke-width='1.7' stroke-linejoin='round'/><path d='M12 6.2V20M6.5 8.2c1.4-.2 2.7 0 3.8.6M17.5 8.2c-1.4-.2-2.7 0-3.8.6' fill='none' stroke='#1d4ed8' stroke-width='1.5' stroke-linecap='round'/></svg>",
        eye: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='20' height='20' aria-hidden='true'><path d='M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z' fill='none' stroke='#1d4ed8' stroke-width='1.7' stroke-linejoin='round'/><circle cx='12' cy='12' r='2.8' fill='none' stroke='#1d4ed8' stroke-width='1.7'/></svg>",
        timer: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='20' height='20' aria-hidden='true'><circle cx='12' cy='13' r='8.2' fill='none' stroke='#fff' stroke-width='1.8'/><path d='M9 2.8h6M12 4.8v2M17.8 7.2l1.4-1.4M12 8.5V13l3 1.8' fill='none' stroke='#fff' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>",
        logout: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'><path d='M10 4H5.5v16H10M14 8l4 4-4 4M8.5 12H18' fill='none' stroke='#fff' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>",
        check: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'><path d='m5 12.5 4.2 4.1L19 7' fill='none' stroke='#fff' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/></svg>",
        arrowLeft: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'><path d='M19 12H5m0 0 6 6m-6-6 6-6' fill='none' stroke='#2563eb' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/></svg>",
        arrowRight: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'><path d='M5 12h14m0 0-6-6m6 6-6 6' fill='none' stroke='#fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/></svg>"
    };

    function toSvgDataUri(sSvg) {
        return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(sSvg);
    }

    function isLocalDemoEnabled() {
        const sHostname = window.location.hostname;
        const bLocalHost = sHostname === "localhost" ||
            sHostname === "127.0.0.1" ||
            sHostname === "[::1]";
        return bLocalHost;
    }

    function formatPolicySummary(sPolicyId, sPolicyText) {
        const aSections = (sPolicyText || "")
            .split(/\r?\n/)
            .slice(1)
            .map((sLine) => sLine.trim())
            .filter((sLine) => /^\d+\.\s+[A-Z][A-Z ,&\/-]+$/.test(sLine))
            .map((sLine) => sLine.replace(/^\d+\.\s+/, "").toLowerCase());

        return aSections.length
            ? sPolicyId + ": Covers " + aSections.join(", ") + "."
            : sPolicyId + ": See the full policy guidelines for details.";
    }

    function toSentenceCase(sValue) {
        return String(sValue || "")
            .toLowerCase()
            .replace(/\bsap\b/gi, "SAP")
            .replace(/^(\s*.)/, (sFirstCharacter) => sFirstCharacter.toUpperCase());
    }

    function formatTableDate(sValue) {
        const oDate = new Date(sValue);
        if (Number.isNaN(oDate.getTime())) {
            return "Not available";
        }
        const sDay = String(oDate.getDate()).padStart(2, "0");
        const sMonth = new Intl.DateTimeFormat("en", { month: "short" }).format(oDate);
        const sHour = String(oDate.getHours()).padStart(2, "0");
        const sMinute = String(oDate.getMinutes()).padStart(2, "0");
        return sDay + " " + sMonth + ", " + sHour + ":" + sMinute;
    }

    function toLocalHistoryRow(oSummary) {
        return {
            evalUuid: oSummary.evalId,
            referenceId: "REF-" + String(oSummary.evalId || "").slice(-8).toUpperCase(),
            policyId: oSummary.policyId,
            policyTitle: toSentenceCase(oSummary.policyTitle || oSummary.policyId),
            attemptNo: oSummary.attemptNo,
            scoreText: oSummary.correctCount + "/" + oSummary.totalQuestions,
            percentageText: String(oSummary.scorePercentage) + "%",
            resultStatus: oSummary.resultStatus,
            submissionStatus: oSummary.submissionStatus,
            submittedAt: formatTableDate(oSummary.submittedAt),
            submittedAtValue: oSummary.submittedAt
        };
    }

    function toBackendHistoryRow(oEvaluation, mPolicyTitles) {
        const sEvalId = String(oEvaluation.EvalId || "");
        const sPolicyId = String(oEvaluation.PolicyId || "");
        return {
            evalUuid: sEvalId,
            referenceId: "REF-" + sEvalId.slice(-8).toUpperCase(),
            policyId: sPolicyId,
            policyTitle: mPolicyTitles.get(sPolicyId) || sPolicyId,
            attemptNo: Number(oEvaluation.AttemptNo),
            scoreText: Number(oEvaluation.CorrectAnswers) + "/" +
                Number(oEvaluation.TotalQuestions),
            percentageText: String(Number(oEvaluation.ScorePct)) + "%",
            resultStatus: String(oEvaluation.ResultStatus || "").toUpperCase(),
            submissionStatus: "Submitted",
            submittedAt: formatTableDate(oEvaluation.SubmittedAt),
            submittedAtValue: oEvaluation.SubmittedAt
        };
    }

    function loginRequestError(oError) {
        const oCause = oError && oError.cause || {};
        const oResponse = oError && oError.response || oCause.response || {};
        const iStatus = Number(oError && (oError.status || oError.statusCode) ||
            oResponse.statusCode || oResponse.status || oCause.status || oCause.statusCode);
        const sResponseText = String(
            oError && (oError.responseText || oError.responseBody) ||
            oResponse.responseText || oCause.responseText || oCause.responseBody || ""
        ).trim();
        let sDetail = "";

        if (sResponseText) {
            try {
                const oPayload = JSON.parse(sResponseText);
                const oODataError = oPayload && oPayload.error;
                const vMessage = oODataError && oODataError.message;
                sDetail = typeof vMessage === "string"
                    ? vMessage
                    : String(vMessage && (vMessage.value || vMessage.message) || "");
                if (!sDetail && oODataError && oODataError.innererror &&
                    Array.isArray(oODataError.innererror.errordetails)) {
                    sDetail = String(
                        oODataError.innererror.errordetails[0] &&
                        oODataError.innererror.errordetails[0].message || ""
                    );
                }
            } catch {
                if (sResponseText.charAt(0) !== "<") {
                    sDetail = sResponseText;
                }
            }
        }

        sDetail = sDetail ||
            String(oResponse.statusText || oCause.message || oError && oError.message || "").trim() ||
            "The SAP request failed without returning an error message.";
        return "Sign-in lookup failed" +
            (Number.isFinite(iStatus) && iStatus > 0 ? " (HTTP " + iStatus + ")" : "") +
            ": " + sDetail.slice(0, 500);
    }

    return Controller.extend("com.va.zvaadmindash.controller.View1", {
        onInit() {
            const oOwner = this.getOwnerComponent();
            const oAppModel = oOwner.getModel("app") || new JSONModel({
                screen: "login",
                vendorId: "",
                vendorInitial: "",
                adminIdentifier: "",
                userLabel: "",
                headerSubtitle: "Vendor Governance Portal",
                loginError: "",
                loginBusy: false,
                policies: [],
                policyCount: 0,
                hasPolicies: false,
                policiesLoaded: false,
                policiesLoading: false,
                policiesError: "",
                enteredVendorId: "",
                vendorName: "",
                vendors: [],
                vendorsLoaded: false,
                vendorsLoading: false,
                vendorsError: "",
                vendorHistory: [],
                hasVendorHistory: false,
                vendorHistoryLoading: false,
                vendorHistoryError: "",
                assessmentRecords: [],
                assessmentPersistenceError: "",
                notifications: [],
                hasNotifications: false,
                unreadNotificationCount: 0,
                hasUnreadNotifications: false,
                notificationsLoading: false,
                notificationsError: "",
                backendState: "connecting",
                backendStatusText: "S/4HANA Connecting",
                backendDotSvg: this._createStatusDot("#60a5fa"),
                logoutIconUri: toSvgDataUri(SVG_ICONS.logout),
                iconUris: {
                    arrowLeft: toSvgDataUri(SVG_ICONS.arrowLeft),
                    arrowRight: toSvgDataUri(SVG_ICONS.arrowRight),
                    timer: toSvgDataUri(SVG_ICONS.timer)
                },
                icons: {
                    shieldCheck: SVG_ICONS.shieldCheck,
                    document: SVG_ICONS.document,
                    truckShield: SVG_ICONS.truckShield,
                    bookOpen: SVG_ICONS.bookOpen,
                    eye: SVG_ICONS.eye,
                    timer: SVG_ICONS.timer,
                    logout: SVG_ICONS.logout,
                    check: SVG_ICONS.check,
                    arrowLeft: SVG_ICONS.arrowLeft,
                    arrowRight: SVG_ICONS.arrowRight
                }
            });
            try {
                oAppModel.setProperty("/assessmentRecords", assessmentStore.readAll());
            } catch (oError) {
                // eslint-disable-next-line no-console
                console.error("Could not load locally saved assessments:", oError);
                oAppModel.setProperty("/assessmentRecords", []);
                oAppModel.setProperty("/assessmentPersistenceError", oError.message);
            }
            oOwner.setModel(oAppModel, "app");
            oAppModel.setProperty("/demoMode", isLocalDemoEnabled());
            this.getView().setModel(oOwner.getModel("sessionModel"), "sessionModel");
            oAppModel.setProperty("/iconUris", {
                ...(oAppModel.getProperty("/iconUris") || {}),
                arrowLeft: toSvgDataUri(SVG_ICONS.arrowLeft),
                arrowRight: toSvgDataUri(SVG_ICONS.arrowRight),
                timer: toSvgDataUri(SVG_ICONS.timer)
            });
            this.getView().setModel(oAppModel, "app");

            this._isLoginView = this.getView().getViewName().endsWith(".Login");
            this._router = oOwner.getRouter();
            this._route = this._router.getRoute(this._isLoginView ? "RouteLogin" : "RouteView1");
            this._route.attachPatternMatched(this._onRoutePatternMatched, this);

            const oModel = this._getServiceModel();
            if (!oModel) {
                this._setBackendState("error");
                return;
            }

            if (oAppModel.getProperty("/demoMode")) {
                oAppModel.setProperty("/backendState", "demo");
                oAppModel.setProperty("/backendStatusText", "Local demo preview");
                if (!this._isLoginView) {
                    this._onRoutePatternMatched();
                }
                return;
            }

            oModel.getMetaModel().requestObject("/")
                .then(() => this._setBackendState("connected"))
                .catch(() => this._setBackendState("error"));

            if (!this._isLoginView) {
                this._onRoutePatternMatched();
            }
        },

        onExit() {
            if (this._route) {
                this._route.detachPatternMatched(this._onRoutePatternMatched, this);
            }
            this._loginRequestId = (this._loginRequestId || 0) + 1;
            this._vendorRequestId = (this._vendorRequestId || 0) + 1;
            this._historyRequestId = (this._historyRequestId || 0) + 1;
            [this._loginBinding, this._vendorBinding]
                .concat(this._policyBindings || [], this._historyBindings || [])
                .forEach((oBinding) => {
                if (oBinding) {
                    oBinding.destroy();
                }
            });
            vendorNotifications.destroy(this);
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

        _onRoutePatternMatched() {
            this._scrollToTop();
            const oApp = this.getView().getModel("app");

            if (this._isLoginView) {
                oApp.setProperty("/screen", "login");
                return;
            }

            const sScreen = oApp.getProperty("/screen");
            if (sScreen === "admin") {
                this._router.navTo("RouteAdmin", {}, true);
                return;
            }
            if (sScreen !== "vendor") {
                this._router.navTo("RouteLogin", {}, true);
                return;
            }

            const oSession = this.getOwnerComponent().getModel("sessionModel");
            vendorNotifications.load(this);
            if (oSession && oSession.getProperty("/demo") === true && isLocalDemoEnabled()) {
                oApp.setProperty("/policies", []);
                oApp.setProperty("/policyCount", 0);
                oApp.setProperty("/hasPolicies", false);
                oApp.setProperty("/policiesLoaded", true);
                oApp.setProperty("/policiesLoading", false);
                oApp.setProperty("/policiesError", "");
                oApp.setProperty("/vendorHistory", []);
                oApp.setProperty("/hasVendorHistory", false);
                oApp.setProperty("/vendorHistoryLoading", false);
                oApp.setProperty("/vendorHistoryError", "");
                return;
            }

            if (sScreen === "vendor" &&
                !oApp.getProperty("/policiesLoaded") &&
                !oApp.getProperty("/policiesLoading")) {
                this._loadVendorPolicies();
            }
            if (sScreen === "vendor") {
                this._loadVendorHistory();
            }
        },

        formatPolicyTitle(sValue) {
            return toSentenceCase(sValue);
        },

        _setBackendState(sState) {
            const oApp = this.getView().getModel("app");
            const mStates = {
                connecting: {
                    text: "S/4HANA Connecting",
                    dot: "#60a5fa"
                },
                connected: {
                    text: "S/4HANA Connected",
                    dot: "#2dd4bf"
                },
                error: {
                    text: "S/4HANA Unavailable",
                    dot: "#e11d48"
                }
            };
            const oState = mStates[sState] || mStates.error;

            oApp.setProperty("/backendState", sState);
            oApp.setProperty("/backendStatusText", oState.text);
            oApp.setProperty("/backendDotSvg", this._createStatusDot(oState.dot));
        },

        _createStatusDot(sColor) {
            return "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' width='10' height='10' aria-hidden='true'><circle cx='6' cy='6' r='4.5' fill='" +
                sColor + "'/></svg>";
        },

        _getServiceModel() {
            const oViewModel = this.getView().getModel();
            const oModel = oViewModel || this.getOwnerComponent().getModel();
            if (oModel && !oViewModel) {
                this.getView().setModel(oModel);
            }
            return oModel;
        },

        async _authenticate(sRole) {
            const oApp = this.getView().getModel("app");
            const bIsAdmin = sRole === "ADMIN";
            const sInputPath = bIsAdmin ? "/adminIdentifier" : "/enteredVendorId";
            const sInput = String(oApp.getProperty(sInputPath) || "").trim();
            if (!sInput) {
                oApp.setProperty("/loginError", "Enter your " + (bIsAdmin ? "Admin" : "Vendor") +
                    " ID or email.");
                return;
            }
            if (oApp.getProperty("/loginBusy")) {
                return;
            }
            const oModel = this._getServiceModel();
            if (!oModel) {
                oApp.setProperty("/loginError",
                    "The SAP OData service is unavailable. Open the portal through its configured Fiori/UI5 server.");
                return;
            }

            const sEntitySet = bIsAdmin ? "/Admin" : "/Vendors";
            const sIdField = bIsAdmin ? "AdminId" : "VendorId";
            const sSelect = bIsAdmin
                ? "AdminId,Name,Email,Category,IsActive"
                : "VendorId,VendorName,VendorType,Email,IsActive";
            const sEscapedInput = sInput.replace(/'/g, "''");
            const sFilter = bIsAdmin
                ? "IsActive eq 'X' and (" + sIdField + " eq '" + sEscapedInput +
                    "' or Email eq '" + sEscapedInput + "')"
                : "IsActive eq 'X' and (VendorId eq '" + sEscapedInput +
                    "' or Email eq '" + sEscapedInput + "')";
            const sNormalizedInput = sInput.trim().toUpperCase();
            const findLoginRecord = (aContexts) =>
                aContexts.map((oContext) => oContext.getObject()).find((oRecord) =>
                    oRecord.IsActive === "X" &&
                    [oRecord[sIdField], oRecord.Email].some((sValue) =>
                        String(sValue || "").trim().toUpperCase() === sNormalizedInput
                    )
                );
            const iRequestId = (this._loginRequestId || 0) + 1;
            this._loginRequestId = iRequestId;
            if (this._loginBinding) {
                this._loginBinding.destroy();
            }
            let oBinding = oModel.bindList(sEntitySet, undefined, undefined, undefined, {
                $select: sSelect,
                $filter: sFilter,
                $$groupId: "$direct"
            });
            this._loginBinding = oBinding;
            oApp.setProperty("/loginError", "");
            oApp.setProperty("/loginBusy", true);

            try {
                let aContexts = await oBinding.requestContexts(0, 2);
                let oRecord = findLoginRecord(aContexts) || null;

                if (!oRecord) {
                    oBinding.destroy();
                    oBinding = oModel.bindList(sEntitySet, undefined, undefined, undefined, {
                        $select: sSelect,
                        $filter: "IsActive eq 'X'",
                        $$groupId: "$direct"
                    });
                    this._loginBinding = oBinding;

                    const iPageSize = 200;
                    let iStart = 0;
                    aContexts = [];
                    while (true) {
                        const aPage = await oBinding.requestContexts(iStart, iPageSize);
                        aContexts.push.apply(aContexts, aPage);
                        iStart += aPage.length;
                        if (aPage.length < iPageSize) {
                            break;
                        }
                    }
                    oRecord = findLoginRecord(aContexts) || null;
                }
                if (iRequestId !== this._loginRequestId) {
                    return;
                }
                if (!oRecord || oRecord.IsActive !== "X") {
                    oApp.setProperty("/loginError", "No active " + (bIsAdmin ? "Admin" : "Vendor") +
                        " record matches that ID or email.");
                    return;
                }

                const oSession = bIsAdmin
                    ? {
                        role: "ADMIN",
                        adminId: String(oRecord.AdminId || ""),
                        name: String(oRecord.Name || ""),
                        email: String(oRecord.Email || ""),
                        category: AdminCategory.normalize(oRecord.Category)
                    }
                    : {
                        role: "VENDOR",
                        vendorId: String(oRecord.VendorId || ""),
                        vendorName: String(oRecord.VendorName || ""),
                        vendorType: String(oRecord.VendorType || ""),
                        email: String(oRecord.Email || "")
                    };
                oSession.sessionId = Date.now().toString(36) + "-" +
                    Math.random().toString(36).slice(2);
                this.getOwnerComponent().getModel("sessionModel").setData(oSession);
                oApp.setProperty("/loginError", "");
                if (bIsAdmin) {
                    oApp.setProperty("/screen", "admin");
                    this._router.navTo("RouteAdmin", {}, true);
                } else {
                    oApp.setProperty("/vendorId", oSession.vendorId);
                    oApp.setProperty("/vendorName", oSession.vendorName);
                    oApp.setProperty("/vendorInitial", oSession.vendorName.charAt(0).toUpperCase());
                    oApp.setProperty("/userLabel", "Vendor: " + oSession.vendorId);
                    oApp.setProperty("/headerSubtitle", "Vendor Governance Portal");
                    oApp.setProperty("/screen", "vendor");
                    oApp.setProperty("/policiesLoaded", false);
                    this._router.navTo("RouteView1", {}, true);
                }
            } catch (oError) {
                if (iRequestId !== this._loginRequestId) {
                    return;
                }
                oApp.setProperty("/loginError", loginRequestError(oError));
                this._setBackendState("error");
            } finally {
                if (iRequestId === this._loginRequestId) {
                    oApp.setProperty("/loginBusy", false);
                    if (this._loginBinding === oBinding) {
                        this._loginBinding = null;
                        oBinding.destroy();
                    }
                }
            }
        },

        onVendorLogin() {
            this._authenticate("VENDOR");
        },

        onAdminLogin() {
            this._authenticate("ADMIN");
        },

        _startLocalDemo(sRole) {
            if (!isLocalDemoEnabled()) {
                return;
            }

            const oApp = this.getView().getModel("app");
            const bIsAdmin = sRole === "ADMIN";
            const oSession = bIsAdmin
                ? {
                    role: "ADMIN",
                    adminId: "PREVIEW",
                    name: "Admin Preview",
                    email: "admin@compliancehub.com",
                    category: "ALL"
                }
                : {
                    role: "VENDOR",
                    vendorId: "LOCAL_PREVIEW",
                    vendorName: "Local Vendor Preview",
                    vendorType: "PREVIEW",
                    email: "",
                    demo: true
                };
            oSession.sessionId = Date.now().toString(36) + "-" +
                Math.random().toString(36).slice(2);
            this.getOwnerComponent().getModel("sessionModel").setData(oSession);
            oApp.setProperty("/loginError", "");
            oApp.setProperty("/loginBusy", false);

            if (bIsAdmin) {
                oApp.setProperty("/screen", "admin");
                this._router.navTo("RouteAdmin", {}, true);
                return;
            }

            oApp.setProperty("/vendorId", oSession.vendorId);
            oApp.setProperty("/vendorName", oSession.vendorName);
            oApp.setProperty("/vendorInitial", "L");
            oApp.setProperty("/userLabel", "Vendor: Local Preview");
            oApp.setProperty("/headerSubtitle", "Vendor Governance Portal · Demo");
            oApp.setProperty("/screen", "vendor");
            this._router.navTo("RouteView1", {}, true);
        },

        onPreviewAdmin() {
            this._startLocalDemo("ADMIN");
        },

        onPreviewVendor() {
            this._startLocalDemo("VENDOR");
        },

        async _loadVendorPolicies() {
            const oApp = this.getView().getModel("app");
            const oModel = this._getServiceModel();
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sVendorId = String(oApp.getProperty("/vendorId") || "");
            const sVendorType = AdminCategory.normalize(oSession && oSession.getProperty("/vendorType"));
            const iRequestId = (this._policyRequestId || 0) + 1;
            this._policyRequestId = iRequestId;

            (this._policyBindings || []).forEach((oBinding) => oBinding.destroy());
            this._policyBindings = [];

            oApp.setProperty("/policies", []);
            oApp.setProperty("/policyCount", 0);
            oApp.setProperty("/hasPolicies", false);
            oApp.setProperty("/policiesLoaded", false);
            oApp.setProperty("/policiesError", "");
            oApp.setProperty("/policiesLoading", true);
            this._setBackendState("connecting");

            if (!oModel || !sVendorId) {
                oApp.setProperty("/policiesLoading", false);
                oApp.setProperty("/policiesError", !oModel
                    ? "The SAP OData service is not available. Please reload the portal."
                    : "The vendor session is unavailable. Sign in again to load assigned policies.");
                oApp.setProperty("/policiesLoaded", true);
                if (!oModel) {
                    this._setBackendState("error");
                }
                return;
            }
            if (!sVendorType) {
                oApp.setProperty("/policiesLoading", false);
                oApp.setProperty("/policiesError",
                    "The vendor category/type is unavailable. Sign in again to load matching policies.");
                oApp.setProperty("/policiesLoaded", true);
                return;
            }

            const sVendorKey = sVendorId.replace(/'/g, "''");
            const oAssignmentsBinding = oModel.bindList(
                "/PolicyAssignment",
                undefined,
                undefined,
                undefined,
                {
                    $select: "VendorId,PolicyId",
                    $filter: "VendorId eq '" + sVendorKey + "'"
                }
            );
            this._policyBindings.push(oAssignmentsBinding);
            try {
                const aAssignmentContexts = await oAssignmentsBinding.requestContexts(0, 1000);
                if (iRequestId !== this._policyRequestId) {
                    return;
                }
                const aPolicyIds = Array.from(new Set(aAssignmentContexts.map((oContext) => {
                    const oAssignment = oContext.getObject();
                    return oAssignment.VendorId === sVendorId
                        ? String(oAssignment.PolicyId || "")
                        : "";
                }).filter(Boolean)));
                let aPolicyContexts = [];
                if (aPolicyIds.length) {
                    const sPolicyFilter = aPolicyIds.map((sPolicyId) =>
                        "PolicyId eq '" + sPolicyId.replace(/'/g, "''") + "'"
                    ).join(" or ");
                    const oPoliciesBinding = oModel.bindList(
                        "/Policy",
                        undefined,
                        undefined,
                        undefined,
                        {
                            $select: "PolicyId,Title,Description,Category,TargetType,IsActive,IsDeleted",
                            $filter: "IsActive eq 'X' and IsDeleted ne 'X' and (" +
                                sPolicyFilter + ")"
                        }
                    );
                    this._policyBindings.push(oPoliciesBinding);
                    aPolicyContexts = await oPoliciesBinding.requestContexts(0, 1000);
                }
                if (iRequestId !== this._policyRequestId) {
                    return;
                }
                const aPolicies = aPolicyContexts.map((oContext) => oContext.getObject())
                    .filter((oPolicy) => {
                        const sPolicyCategory = AdminCategory.normalize(oPolicy.Category);
                        const sTargetType = AdminCategory.normalize(oPolicy.TargetType);
                        const bTargetMatches = sTargetType === "ALL" ||
                            sTargetType === sVendorType ||
                            (sTargetType === "LOGISTICS" && sVendorType === "SAFETY");
                        return oPolicy.IsActive === "X" &&
                            oPolicy.IsDeleted !== "X" &&
                            aPolicyIds.indexOf(String(oPolicy.PolicyId)) >= 0 &&
                            sPolicyCategory === sVendorType &&
                            bTargetMatches;
                    }).map((oPolicy) => {
                        const sPolicyText = String(oPolicy.Description || "").trim();
                        const sPolicyCategory = String(oPolicy.Category || "").trim().toUpperCase();
                        const sTargetType = String(oPolicy.TargetType || "").trim().toUpperCase();
                        return {
                            PolicyId: oPolicy.PolicyId,
                            PolicyTitle: oPolicy.Title,
                            PolicyText: sPolicyText,
                            TargetLabel: sTargetType === "ALL"
                                ? sPolicyCategory + " VENDORS"
                                : sTargetType === "LOGISTICS"
                                    ? "LOGISTICS & SAFETY"
                                    : sTargetType,
                            PolicyIconSvg: sTargetType === "LOGISTICS"
                                ? SVG_ICONS.truckShield
                                : SVG_ICONS.document,
                            ReadIconSvg: SVG_ICONS.bookOpen,
                            TimerIconSvg: SVG_ICONS.timer,
                            Summary: formatPolicySummary(oPolicy.PolicyId, sPolicyText)
                        };
                    });
                this._setBackendState("connected");
                oApp.setProperty("/policies", aPolicies);
                oApp.setProperty("/policyCount", aPolicies.length);
                oApp.setProperty("/hasPolicies", aPolicies.length > 0);
                oApp.setProperty("/policiesLoaded", true);
            } catch (oError) {
                if (iRequestId !== this._policyRequestId) {
                    return;
                }
                const iStatus = oError && (oError.status ||
                    (oError.response && oError.response.statusCode));
                const sError = oError && oError.message ? oError.message : String(oError);
                const bAuthenticationRequired = iStatus === 401 || iStatus === 403 ||
                    /unauthorized|forbidden|authentication|\b401\b|\b403\b/i.test(sError);
                this._setBackendState("error");
                oApp.setProperty(
                    "/policiesError",
                    bAuthenticationRequired
                        ? "The SAP backend requires authentication. Sign in to your SAP system, then try again."
                        : "Policies could not be loaded from SAP. Check your connection and try again."
                );
                oApp.setProperty("/policiesLoaded", true);
            } finally {
                if (iRequestId === this._policyRequestId) {
                    oApp.setProperty("/policiesLoading", false);
                    this._policyBindings.forEach((oBinding) => oBinding.destroy());
                    this._policyBindings = [];
                }
            }
        },

        _loadVendorHistory() {
            const oApp = this.getView().getModel("app");
            const oModel = this._getServiceModel();
            const sVendorId = String(oApp.getProperty("/vendorId") || "");
            const iRequestId = (this._historyRequestId || 0) + 1;
            this._historyRequestId = iRequestId;

            (this._historyBindings || []).forEach((oBinding) => oBinding.destroy());
            this._historyBindings = [];
            let aLocalHistory = [];
            oApp.setProperty("/vendorHistoryError", "");
            try {
                const aStoredRecords = assessmentStore.readAll();
                oApp.setProperty("/assessmentRecords", aStoredRecords);
                aLocalHistory = aStoredRecords
                    .filter((oSummary) => oSummary.vendorId === sVendorId)
                    .map(toLocalHistoryRow);
                oApp.setProperty("/assessmentPersistenceError", "");
            } catch (oError) {
                // eslint-disable-next-line no-console
                console.error("Could not load locally saved assessments:", oError);
                oApp.setProperty("/assessmentPersistenceError", oError.message);
                oApp.setProperty("/vendorHistoryError", "Local assessment history is unavailable: " +
                    oError.message);
            }
            oApp.setProperty("/vendorHistory", aLocalHistory);
            oApp.setProperty("/hasVendorHistory", aLocalHistory.length > 0);
            oApp.setProperty("/vendorHistoryLoading", true);

            if (!oModel || !sVendorId) {
                oApp.setProperty(
                    "/vendorHistoryError",
                    "Your vendor assessment history is unavailable. Return to the vendor login and try again."
                );
                oApp.setProperty("/vendorHistoryLoading", false);
                return;
            }

            const sVendorKey = sVendorId.replace(/'/g, "''");
            const oEvaluationsBinding = oModel.bindList(
                "/Evaluation",
                undefined,
                undefined,
                undefined,
                {
                    $select: "EvalId,VendorId,PolicyId,AttemptNo,CorrectAnswers,TotalQuestions,ScorePct,ResultStatus,SubmittedAt",
                    $filter: "VendorId eq '" + sVendorKey + "'",
                    $orderby: "SubmittedAt desc"
                }
            );
            const oPoliciesBinding = oModel.bindList(
                "/Policy",
                undefined,
                undefined,
                undefined,
                { $select: "PolicyId,Title" }
            );
            this._historyBindings = [oEvaluationsBinding, oPoliciesBinding];

            Promise.all([
                oEvaluationsBinding.requestContexts(0, 1000),
                oPoliciesBinding.requestContexts(0, 1000)
            ])
                .then(([aEvaluationContexts, aPolicyContexts]) => {
                    if (iRequestId !== this._historyRequestId) {
                        return;
                    }
                    const mPolicyTitles = new Map(aPolicyContexts.map((oContext) => {
                        const oPolicy = oContext.getObject();
                        return [
                            String(oPolicy.PolicyId),
                            toSentenceCase(oPolicy.Title)
                        ];
                    }));
                    const aBackendHistory = aEvaluationContexts
                        .map((oContext) => toBackendHistoryRow(oContext.getObject(), mPolicyTitles))
                        .filter((oEvaluation) => oEvaluation.evalUuid);
                    const mHistoryById = new Map(
                        aLocalHistory.map((oHistory) => [oHistory.evalUuid, oHistory])
                    );
                    aBackendHistory.forEach((oHistory) => {
                        mHistoryById.set(oHistory.evalUuid, oHistory);
                    });
                    const aHistory = Array.from(mHistoryById.values())
                        .sort((oFirst, oSecond) =>
                            new Date(oSecond.submittedAtValue).getTime() -
                            new Date(oFirst.submittedAtValue).getTime()
                        );

                    oApp.setProperty("/vendorHistory", aHistory);
                    oApp.setProperty("/hasVendorHistory", aHistory.length > 0);
                })
                .catch((oError) => {
                    if (iRequestId !== this._historyRequestId) {
                        return;
                    }
                    const iStatus = oError && (oError.status ||
                        (oError.response && oError.response.statusCode));
                    const sError = oError && oError.message ? oError.message : String(oError);
                    oApp.setProperty(
                        "/vendorHistoryError",
                        iStatus === 401 || iStatus === 403
                            ? "The SAP backend requires authentication to load your assessment history."
                            : "Your assessment history could not be loaded from SAP. " + sError
                    );
                })
                .finally(() => {
                    if (iRequestId !== this._historyRequestId) {
                        return;
                    }
                    oApp.setProperty("/vendorHistoryLoading", false);
                    this._historyBindings.forEach((oBinding) => oBinding.destroy());
                    this._historyBindings = [];
                });
        },

        onRetryVendorHistory() {
            this._loadVendorHistory();
        },

        onOpenVendorResult(oEvent) {
            const oContext = oEvent.getSource().getBindingContext("app");
            const sEvalUuid = oContext && oContext.getProperty("evalUuid");
            if (!sEvalUuid) {
                MessageToast.show("The saved assessment result could not be opened.");
                return;
            }
            try {
                const oSummary = assessmentStore.findById(sEvalUuid);
                if (oSummary) {
                    this.getView().getModel("app").setProperty("/lastAssessmentSummary", oSummary);
                }
            } catch (oError) {
                // eslint-disable-next-line no-console
                console.error("Could not reload the saved assessment:", oError);
                MessageToast.show("The saved assessment could not be read from this browser.");
                return;
            }
            this._router.navTo("RouteResult", { evalId: sEvalUuid });
        },

        onRetryPolicies() {
            this._loadVendorPolicies();
        },

        onToggleNotifications(oEvent) {
            vendorNotifications.toggle(this, oEvent);
        },

        onMarkNotificationRead(oEvent) {
            vendorNotifications.markAsRead(this, oEvent);
        },

        onReadPolicy(oEvent) {
            const oContext = oEvent.getSource().getBindingContext("app");
            const oPolicy = oContext && oContext.getObject();

            if (!oPolicy) {
                MessageToast.show("The selected policy could not be opened.");
                return;
            }
            this.getOwnerComponent().getRouter().navTo("RoutePolicyReader", {
                policyId: oPolicy.PolicyId
            });
        },

        onStartAssessment(oEvent) {
            const oContext = oEvent.getSource().getBindingContext("app");
            const oPolicy = oContext && oContext.getObject();

            if (!oPolicy) {
                MessageToast.show("The selected policy could not be opened.");
                return;
            }

            this.getOwnerComponent().getRouter().navTo("RouteAssessment", {
                policyId: oPolicy.PolicyId
            });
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
                    const oApp = this.getView().getModel("app");
                    vendorNotifications.clear(this);
                    this.getOwnerComponent().getModel("sessionModel").setData({ role: "" });
                    this._policyRequestId = (this._policyRequestId || 0) + 1;
                    this._historyRequestId = (this._historyRequestId || 0) + 1;
                    (this._policyBindings || []).forEach((oBinding) => oBinding.destroy());
                    this._policyBindings = [];
                    (this._historyBindings || []).forEach((oBinding) => oBinding.destroy());
                    this._historyBindings = [];
                    oApp.setProperty("/screen", "login");
                    oApp.setProperty("/vendorId", "");
                    oApp.setProperty("/vendorName", "");
                    oApp.setProperty("/enteredVendorId", "");
                    oApp.setProperty("/vendorInitial", "");
                    oApp.setProperty("/adminIdentifier", "");
                    oApp.setProperty("/loginError", "");
                    oApp.setProperty("/userLabel", "");
                    oApp.setProperty("/headerSubtitle", "Vendor Governance Portal");
                    oApp.setProperty("/policies", []);
                    oApp.setProperty("/policyCount", 0);
                    oApp.setProperty("/hasPolicies", false);
                    oApp.setProperty("/policiesLoaded", false);
                    oApp.setProperty("/policiesLoading", false);
                    oApp.setProperty("/policiesError", "");
                    oApp.setProperty("/vendorHistory", []);
                    oApp.setProperty("/hasVendorHistory", false);
                    oApp.setProperty("/vendorHistoryLoading", false);
                    oApp.setProperty("/vendorHistoryError", "");
                    MessageToast.show("You have been logged out.");
                    this._router.navTo("RouteLogin", {}, true);
                }
            });
        }
    });
});