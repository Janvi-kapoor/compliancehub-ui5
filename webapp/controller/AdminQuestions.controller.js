sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/core/Fragment",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "com/va/zvaadmindash/service/aiQuestionService",
    "com/va/zvaadmindash/util/AdminCategory"
], (Controller, JSONModel, Filter, FilterOperator, Fragment, MessageBox, MessageToast, aiQuestionService, AdminCategory) => {
    "use strict";

    const PAGE_SIZE = 250;
    const POLICY_NAMESPACE = "com.sap.gateway.srvd.zui_va_compliance.v0001";
    const POLICY_SELECT = "PolicyId,Title,Description,Category,RiskLevel,IsDeleted";
    const QUESTION_SELECT = [
        "PolicyId",
        "QuestionId",
        "QuestionText",
        "OptionA",
        "OptionB",
        "OptionC",
        "OptionD",
        "CorrectOption",
        "Difficulty",
        "Status",
        "Source",
        "CreatedAt"
    ].join(",");
    const QUESTION_FIELDS = [
        "QuestionId",
        "QuestionText",
        "OptionA",
        "OptionB",
        "OptionC",
        "OptionD",
        "CorrectOption",
        "Difficulty"
    ];
    const TEMPLATE_HEADERS = QUESTION_FIELDS.join(",");
    const DIFFICULTIES = ["EASY", "MEDIUM", "HARD"];
    const CORRECT_OPTIONS = ["A", "B", "C", "D"];
    const DUPLICATE_FILE_QUESTION = "QuestionId is duplicated in this file";

    function isLocalAdminPreview(oSession) {
        const sHostname = window.location.hostname;
        const bLocalHost = sHostname === "localhost" ||
            sHostname === "127.0.0.1" ||
            sHostname === "[::1]";
        return bLocalHost && oSession && oSession.getProperty("/adminId") === "PREVIEW";
    }

    function questionContextKey(sPolicyId, sQuestionId) {
        return sPolicyId + "|" + sQuestionId;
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

    function normalizeQuestionId(sQuestionId) {
        return String(sQuestionId || "").trim().toUpperCase();
    }

    function questionCountFromPrompt(sPrompt) {
        const sText = String(sPrompt || "").trim();
        const oTotalMatch = sText.match(
            /\b(?:generate|create|make|write|need|want)\s+(?:exactly\s+)?(\d+)\s+(?:mcqs?|questions?)\b/i
        ) || sText.match(/\b(?:exactly|total)\s+(\d+)\s+(?:mcqs?|questions?)\b/i) ||
            sText.match(/\b(\d+)\s+(?:mcqs?|questions?)\b/i);
        if (oTotalMatch) {
            return Number(oTotalMatch[1]);
        }

        const rDifficultyCount = /\b(\d+)\s+(easy|medium|hard)\b/gi;
        let oDifficultyMatch = rDifficultyCount.exec(sText);
        let iDifficultyTotal = 0;
        let iDifficultyCount = 0;
        while (oDifficultyMatch) {
            iDifficultyTotal += Number(oDifficultyMatch[1]);
            iDifficultyCount += 1;
            oDifficultyMatch = rDifficultyCount.exec(sText);
        }
        if (iDifficultyCount > 1) {
            return iDifficultyTotal;
        }

        const oSingleDifficultyTotal = sText.match(
            /\b(\d+)\s+(?:easy|medium|hard)\s+(?:mcqs?|questions?)\b/i
        );
        if (oSingleDifficultyTotal) {
            return Number(oSingleDifficultyTotal[1]);
        }

        const oImpliedTotalMatch = sText.match(
            /\b(?:generate|create|make|write|need|want)\s+(?:exactly\s+)?(\d+)\s+(?:(?:easy|medium|hard)\s+)?(?:mcqs?|questions?)\b/i
        ) || sText.match(
            /\b(?:generate|create|make|write|need|want)\s+(?:exactly\s+)?(\d+)(?:\s+(?:about|on|focused|focusing)\b.*)?$/i
        );
        return oImpliedTotalMatch ? Number(oImpliedTotalMatch[1]) : null;
    }

    function isDuplicateKeyError(oError) {
        const sResponseText = oError && oError.responseText || "";
        return /key value is already in use|duplicate key|already exists/i.test(
            errorMessage(oError) + " " + sResponseText
        );
    }

    async function createDraftQuestion(oBinding, sPolicyId, oQuestion, sSource) {
        const oPayload = {};
        QUESTION_FIELDS.forEach((sField) => {
            oPayload[sField] = oQuestion[sField];
        });
        oPayload.PolicyId = sPolicyId;
        oPayload.Source = sSource;
        oPayload.Status = "D";
        try {
            const oCreatedContext = oBinding.create(oPayload);
            try {
                await oCreatedContext.created();
                return { created: true };
            } catch (oError) {
                try {
                    await oCreatedContext.delete("$direct");
                } catch (oCleanupError) {
                    const oCombinedError = new Error(
                        errorMessage(oError) + " Failed to clear the pending create: " +
                        errorMessage(oCleanupError)
                    );
                    oCombinedError.cause = oError;
                    return { error: oCombinedError };
                }
                return { error: oError };
            }
        } catch (oError) {
            return { error: oError };
        }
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

    function parseCsv(sText) {
        const sInput = String(sText || "").replace(/^\uFEFF/, "");
        const aRows = [];
        let aRow = [];
        let sField = "";
        let bQuoted = false;
        for (let iIndex = 0; iIndex < sInput.length; iIndex += 1) {
            const sCharacter = sInput.charAt(iIndex);
            if (sCharacter === '"') {
                if (bQuoted && sInput.charAt(iIndex + 1) === '"') {
                    sField += '"';
                    iIndex += 1;
                } else {
                    bQuoted = !bQuoted;
                }
            } else if (sCharacter === "," && !bQuoted) {
                aRow.push(sField);
                sField = "";
            } else if ((sCharacter === "\n" || sCharacter === "\r") && !bQuoted) {
                if (sCharacter === "\r" && sInput.charAt(iIndex + 1) === "\n") {
                    iIndex += 1;
                }
                aRow.push(sField);
                if (aRow.some((sValue) => sValue.trim() !== "")) {
                    aRows.push(aRow);
                }
                aRow = [];
                sField = "";
            } else {
                sField += sCharacter;
            }
        }
        aRow.push(sField);
        if (aRow.some((sValue) => sValue.trim() !== "")) {
            aRows.push(aRow);
        }
        if (bQuoted) {
            throw new Error("The CSV file contains an unclosed quoted field.");
        }
        return aRows;
    }

    function parseXlsxFile(oFile) {
        const oXlsx = window.XLSX;
        if (!oXlsx || !oXlsx.utils || typeof oXlsx.read !== "function") {
            return Promise.reject(new Error("XLSX parsing is not installed. Please use the CSV template."));
        }
        return new Promise((resolve, reject) => {
            const oReader = new FileReader();
            oReader.onload = () => {
                try {
                    const oWorkbook = oXlsx.read(oReader.result, { type: "array" });
                    const sSheetName = oWorkbook.SheetNames[0];
                    if (!sSheetName) {
                        reject(new Error("The XLSX file does not contain a worksheet."));
                        return;
                    }
                    const aObjects = oXlsx.utils.sheet_to_json(oWorkbook.Sheets[sSheetName], {
                        defval: "",
                        raw: false
                    });
                    const aHeaders = Object.keys(aObjects[0] || {});
                    const aMissing = QUESTION_FIELDS.filter((sField) => aHeaders.indexOf(sField) < 0);
                    if (aMissing.length) {
                        reject(new Error("Missing required XLSX columns: " + aMissing.join(", ") + "."));
                        return;
                    }
                    resolve({
                        headers: aHeaders,
                        rows: aObjects.map((oRow) => aHeaders.map((sHeader) => oRow[sHeader]))
                    });
                } catch (oError) {
                    reject(oError);
                }
            };
            oReader.onerror = () => reject(new Error("Could not read the selected XLSX file."));
            oReader.readAsArrayBuffer(oFile);
        });
    }

    function validateQuestion(oQuestion) {
        const aErrors = [];
        if (!oQuestion.QuestionId || oQuestion.QuestionId.length > 10) {
            aErrors.push("QuestionId is required (max 10 characters)");
        }
        if (!oQuestion.QuestionText) {
            aErrors.push("QuestionText is required");
        }
        ["OptionA", "OptionB", "OptionC", "OptionD"].forEach((sOption) => {
            if (!oQuestion[sOption]) {
                aErrors.push(sOption + " is required");
            } else if (oQuestion[sOption].length > 255) {
                aErrors.push(sOption + " exceeds 255 characters");
            }
        });
        if (CORRECT_OPTIONS.indexOf(oQuestion.CorrectOption) < 0) {
            aErrors.push("CorrectOption must be A, B, C, or D");
        }
        if (DIFFICULTIES.indexOf(oQuestion.Difficulty) < 0) {
            aErrors.push("Difficulty must be EASY, MEDIUM, or HARD");
        }
        return aErrors;
    }

    function makeQuestionPreview(oQuestion) {
        const oNormalized = {};
        QUESTION_FIELDS.forEach((sField) => {
            oNormalized[sField] = String(oQuestion[sField] || "").trim();
        });
        oNormalized.CorrectOption = oNormalized.CorrectOption.toUpperCase();
        oNormalized.Difficulty = oNormalized.Difficulty.toUpperCase();
        const aErrors = validateQuestion(oNormalized);
        return Object.assign(oNormalized, {
            selected: aErrors.length === 0,
            isValid: aErrors.length === 0,
            validationMessage: aErrors.length ? aErrors.join("; ") : "Ready to upload",
            validationError: aErrors.join("; ")
        });
    }

    function readCsvQuestions(sText) {
        const aTable = parseCsv(sText);
        if (!aTable.length) {
            throw new Error("The CSV file is empty.");
        }
        const aHeaders = aTable[0].map((sHeader) => sHeader.trim());
        const mIndexes = new Map(aHeaders.map((sHeader, iIndex) => [sHeader, iIndex]));
        const aMissing = QUESTION_FIELDS.filter((sField) => !mIndexes.has(sField));
        if (aMissing.length) {
            throw new Error("Missing required CSV columns: " + aMissing.join(", ") + ".");
        }
        const aDataRows = Array.isArray(aTable) ? aTable.slice(1) : [];
        const aQuestions = aDataRows.map((aValues) => {
            const oQuestion = {};
            QUESTION_FIELDS.forEach((sField) => {
                oQuestion[sField] = String(aValues[mIndexes.get(sField)] || "").trim();
            });
            return oQuestion;
        });
        return prepareUniquePreviews(aQuestions);
    }

    function prepareUniquePreviews(aQuestions) {
        const mQuestionIds = new Set();
        return aQuestions.map((oQuestion) => {
            const oPreview = makeQuestionPreview(oQuestion);
            const sId = normalizeQuestionId(oPreview.QuestionId);
            if (sId && mQuestionIds.has(sId)) {
                oPreview.isValid = false;
                oPreview.selected = false;
                oPreview.validationError = DUPLICATE_FILE_QUESTION;
                oPreview.validationMessage = oPreview.validationError;
            } else if (sId) {
                mQuestionIds.add(sId);
            }
            return oPreview;
        });
    }

    return Controller.extend("com.va.zvaadmindash.controller.AdminQuestions", {
        onInit() {
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            this._adminCategory = AdminCategory.get(oSession);
            this._isSuperAdmin = AdminCategory.isSuperAdmin(oSession);
            this.getView().setModel(new JSONModel({
                policies: [],
                hasPolicies: false,
                selectedPolicyId: "",
                selectedPolicyLabel: "",
                hasPolicy: false,
                isPreview: isLocalAdminPreview(oSession),
                rows: [],
                visibleRows: [],
                hasRows: false,
                hasVisibleRows: false,
                search: "",
                statusFilter: "ALL",
                counts: {
                    total: 0,
                    draft: 0,
                    approved: 0,
                    rejected: 0
                },
                resultCountText: "0 questions",
                loading: false,
                loadingText: "Loading policies...",
                error: ""
            }), "questions");
            this.getView().setModel(new JSONModel({
                isEdit: false,
                dialogTitle: "Add Question",
                QuestionId: "",
                QuestionText: "",
                OptionA: "",
                OptionB: "",
                OptionC: "",
                OptionD: "",
                CorrectOption: "",
                Difficulty: ""
            }), "questionForm");
            this.getView().setModel(new JSONModel({
                rows: [],
                hasRows: false,
                summary: "",
                message: "",
                messageType: "Information"
            }), "upload");
            this.getView().setModel(new JSONModel({
                totalQuestions: 10,
                difficulty: "MIXED",
                customPrompt: "",
                policyDescriptionPreview: "",
                policyDescriptionLength: 0,
                generating: false,
                saving: false,
                descriptionWarning: "",
                status: "",
                statusType: "Information",
                promptPreview: "",
                previewRows: [],
                previewCountText: "0 questions",
                selectedCount: 0
            }), "ai");
            this._policyContexts = new Map();
            this._questionContexts = new Map();
            this._loadedPolicies = false;
            this._loading = false;
            this._scopeKey = AdminCategory.getSessionKey(oSession);
            this._policyRequestId = 0;
            this._questionRequestId = 0;
        },

        onExit() {
            ["_questionDialog", "_uploadDialog", "_aiDialog"].forEach((sProperty) => {
                if (this[sProperty]) {
                    this[sProperty].destroy();
                    this[sProperty] = null;
                }
            });
            if (this._questionBinding) {
                this._questionBinding.destroy();
                this._questionBinding = null;
            }
            if (this._policyBinding) {
                this._policyBinding.destroy();
                this._policyBinding = null;
            }
        },

        onEnter() {
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sScopeKey = AdminCategory.getSessionKey(oSession);
            if (this._scopeKey !== sScopeKey) {
                this._scopeKey = sScopeKey;
                this._policyRequestId += 1;
                this._questionRequestId += 1;
                this._loading = false;
                this._loadedPolicies = false;
                this._policyContexts.clear();
                this._questionContexts.clear();
                if (this._policyBinding) {
                    this._policyBinding.destroy();
                    this._policyBinding = null;
                }
                if (this._questionBinding) {
                    this._questionBinding.destroy();
                    this._questionBinding = null;
                }
                ["_questionDialog", "_uploadDialog", "_aiDialog"].forEach((sProperty) => {
                    if (this[sProperty]) {
                        this[sProperty].close();
                    }
                });
                const oQuestions = this.getView().getModel("questions");
                oQuestions.setProperty("/policies", []);
                oQuestions.setProperty("/selectedPolicyId", "");
                oQuestions.setProperty("/selectedPolicyLabel", "");
                oQuestions.setProperty("/hasPolicy", false);
                oQuestions.setProperty("/hasPolicies", false);
                this._setQuestionRows([]);
            }
            this._adminCategory = AdminCategory.get(oSession);
            this._isSuperAdmin = AdminCategory.isSuperAdmin(oSession);
            this.getView().getModel("questions").setProperty(
                "/isPreview",
                isLocalAdminPreview(oSession)
            );
            if (!this._loadedPolicies && !this._loading) {
                this._loadPolicies();
            }
        },

        onRefresh() {
            this._policyRequestId += 1;
            this._questionRequestId += 1;
            this._loading = false;
            this._loadedPolicies = false;
            if (this._policyBinding) {
                this._policyBinding.destroy();
                this._policyBinding = null;
            }
            if (this._questionBinding) {
                this._questionBinding.destroy();
                this._questionBinding = null;
            }
            this._loadPolicies();
        },

        async _loadPolicies() {
            if (this._loading) {
                return;
            }
            const oQuestions = this.getView().getModel("questions");
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            const sCategory = AdminCategory.get(oSession);
            const bIsSuperAdmin = AdminCategory.isSuperAdmin(oSession);
            if (isLocalAdminPreview(oSession)) {
                this._loadedPolicies = true;
                this._policyContexts.clear();
                this._questionContexts.clear();
                this._setPolicyRows([]);
                oQuestions.setProperty("/error", "");
                oQuestions.setProperty("/loading", false);
                oQuestions.setProperty("/loadingText", "Loading policies...");
                return;
            }
            if (!bIsSuperAdmin && !sCategory) {
                this._loadedPolicies = false;
                this._policyContexts.clear();
                this._questionContexts.clear();
                this._setPolicyRows([]);
                oQuestions.setProperty("/error", "The logged-in Admin has no assigned Category.");
                oQuestions.setProperty("/loading", false);
                return;
            }

            const oModel = this.getOwnerComponent().getModel();
            if (!oModel) {
                oQuestions.setProperty("/error", "The SAP OData service is unavailable.");
                return;
            }

            const iRequestId = ++this._policyRequestId;
            this._loading = true;
            oQuestions.setProperty("/loading", true);
            oQuestions.setProperty("/loadingText", "Loading policies...");
            oQuestions.setProperty("/error", "");
            if (this._questionBinding) {
                this._questionBinding.destroy();
                this._questionBinding = null;
            }
            if (this._policyBinding) {
                this._policyBinding.destroy();
                this._policyBinding = null;
            }
            this._policyContexts.clear();
            this._questionContexts.clear();
            const oBinding = oModel.bindList(
                "/Policy",
                undefined,
                undefined,
                [new Filter("IsDeleted", FilterOperator.NE, "X")],
                { $select: POLICY_SELECT }
            );
            this._policyBinding = oBinding;

            try {
                const aContexts = await requestAllContexts(oBinding);
                if (iRequestId !== this._policyRequestId) {
                    return;
                }
                const aPolicies = aContexts.map((oContext) => {
                    const oPolicy = oContext.getObject();
                    if (!AdminCategory.matches(oPolicy.Category, bIsSuperAdmin ? "ALL" : sCategory)) {
                        return null;
                    }
                    this._policyContexts.set(oPolicy.PolicyId, oContext);
                    return Object.assign({}, oPolicy, {
                        displayText: oPolicy.PolicyId + " - " + oPolicy.Title +
                            " (" + oPolicy.RiskLevel + ")"
                    });
                }).filter(Boolean);
                const oQuestionsModel = this.getView().getModel("questions");
                const sPreviousSelection = oQuestionsModel.getProperty("/selectedPolicyId");
                const bPreviousStillAvailable = aPolicies.some((oPolicy) =>
                    oPolicy.PolicyId === sPreviousSelection
                );
                const sSelectedPolicyId = bPreviousStillAvailable
                    ? sPreviousSelection
                    : (aPolicies[0] ? aPolicies[0].PolicyId : "");
                oQuestionsModel.setProperty("/policies", aPolicies);
                oQuestionsModel.setProperty("/hasPolicies", aPolicies.length > 0);
                this._setPolicySelection(sSelectedPolicyId, aPolicies);
                this._loadedPolicies = true;
                if (sSelectedPolicyId) {
                    await this._loadQuestions(sSelectedPolicyId);
                } else {
                    this._setQuestionRows([]);
                }
            } catch (oError) {
                if (iRequestId !== this._policyRequestId) {
                    return;
                }
                this._loadedPolicies = false;
                oQuestions.setProperty("/error", "Could not load policies: " + errorMessage(oError));
            } finally {
                if (iRequestId === this._policyRequestId) {
                    this._loading = false;
                    oQuestions.setProperty("/loading", false);
                }
                if (iRequestId === this._policyRequestId &&
                    !this._loadedPolicies && this._policyBinding === oBinding) {
                    oBinding.destroy();
                    this._policyBinding = null;
                }
            }
        },

        _setPolicyRows(aPolicies) {
            const oQuestions = this.getView().getModel("questions");
            this._policyContexts.clear();
            this._questionContexts.clear();
            oQuestions.setProperty("/policies", aPolicies);
            oQuestions.setProperty("/hasPolicies", aPolicies.length > 0);
            this._setPolicySelection("", aPolicies);
            this._setQuestionRows([]);
        },

        _setPolicySelection(sPolicyId, aPolicies) {
            const oQuestions = this.getView().getModel("questions");
            const oPolicy = aPolicies.find((oItem) => oItem.PolicyId === sPolicyId);
            oQuestions.setProperty("/selectedPolicyId", oPolicy ? sPolicyId : "");
            oQuestions.setProperty("/selectedPolicyLabel", oPolicy ? oPolicy.displayText : "");
            oQuestions.setProperty("/hasPolicy", Boolean(oPolicy));
        },

        onPolicyChange(oEvent) {
            const sPolicyId = oEvent.getSource().getSelectedKey();
            const aPolicies = this.getView().getModel("questions").getProperty("/policies") || [];
            this._setPolicySelection(sPolicyId, aPolicies);
            const sSelectedPolicyId = this.getView().getModel("questions").getProperty("/selectedPolicyId");
            this._questionRequestId += 1;
            this._questionContexts.clear();
            this._setQuestionRows([]);
            if (this._questionBinding) {
                this._questionBinding.destroy();
                this._questionBinding = null;
            }
            if (sSelectedPolicyId) {
                this._loadQuestions(sSelectedPolicyId);
            }
        },

        async _loadQuestions(sPolicyId) {
            const oQuestions = this.getView().getModel("questions");
            const oModel = this.getOwnerComponent().getModel();
            const oPolicyContext = this._policyContexts.get(sPolicyId);
            if (!sPolicyId) {
                this._setQuestionRows([]);
                return;
            }
            if (!oPolicyContext || !oModel) {
                oQuestions.setProperty("/error", "The selected policy context is unavailable. Refresh and try again.");
                return;
            }
            const iRequestId = ++this._questionRequestId;
            this._questionContexts.clear();
            oQuestions.setProperty("/loading", true);
            oQuestions.setProperty("/loadingText", "Loading questions for " + sPolicyId + "...");
            oQuestions.setProperty("/error", "");
            if (this._questionBinding) {
                this._questionBinding.destroy();
                this._questionBinding = null;
            }
            const oBinding = oModel.bindList(
                "_Questions",
                oPolicyContext,
                undefined,
                undefined,
                {
                    $select: QUESTION_SELECT,
                    $$groupId: "$direct"
                }
            );
            this._questionBinding = oBinding;
            let bLoadSucceeded = false;
            try {
                const aContexts = await requestAllContexts(oBinding);
                if (iRequestId !== this._questionRequestId ||
                    oQuestions.getProperty("/selectedPolicyId") !== sPolicyId) {
                    return;
                }
                const aRows = aContexts.map((oContext) => {
                    const oQuestion = oContext.getObject() || {};
                    const sPolicyId = String(oQuestion.PolicyId || "");
                    const sQuestionId = String(oQuestion.QuestionId || "");
                    const sStatus = String(oQuestion.Status || "");
                    const sDifficulty = String(oQuestion.Difficulty || "");
                    const sSource = String(oQuestion.Source || "");
                    this._questionContexts.set(
                        questionContextKey(sPolicyId, sQuestionId),
                        oContext
                    );
                    const aOptions = ["A", "B", "C", "D"].map((sLetter) =>
                        sLetter + ": " + String(oQuestion["Option" + sLetter] || "")
                    );
                    return Object.assign({}, oQuestion, {
                        PolicyId: sPolicyId,
                        QuestionId: sQuestionId,
                        QuestionText: String(oQuestion.QuestionText || ""),
                        OptionA: String(oQuestion.OptionA || ""),
                        OptionB: String(oQuestion.OptionB || ""),
                        OptionC: String(oQuestion.OptionC || ""),
                        OptionD: String(oQuestion.OptionD || ""),
                        CorrectOption: String(oQuestion.CorrectOption || ""),
                        Difficulty: sDifficulty,
                        difficultyText: {
                            EASY: "Easy",
                            MEDIUM: "Medium",
                            HARD: "Hard"
                        }[sDifficulty.toUpperCase()] || sDifficulty,
                        Source: sSource,
                        sourceText: sSource.toUpperCase() === "AI" ? "AI-GENERATED" : sSource.toUpperCase(),
                        Status: sStatus,
                        CreatedAt: String(oQuestion.CreatedAt || ""),
                        statusText: {
                            D: "Draft",
                            A: "Approved",
                            R: "Rejected"
                        }[sStatus] || sStatus || "Unknown",
                        optionsPreview: aOptions.join(" · "),
                        optionsTooltip: aOptions.join("\n")
                    });
                });
                this._setQuestionRows(aRows);
                bLoadSucceeded = true;
            } catch (oError) {
                if (iRequestId !== this._questionRequestId) {
                    return;
                }
                oQuestions.setProperty("/error", "Could not load questions: " + errorMessage(oError));
            } finally {
                if (iRequestId === this._questionRequestId) {
                    oQuestions.setProperty("/loading", false);
                }
                if (iRequestId === this._questionRequestId &&
                    !bLoadSucceeded && this._questionBinding === oBinding) {
                    oBinding.destroy();
                    this._questionBinding = null;
                }
            }
        },

        _setQuestionRows(aRows) {
            const oQuestions = this.getView().getModel("questions");
            const iDraft = aRows.filter((oRow) => oRow.Status === "D").length;
            const iApproved = aRows.filter((oRow) => oRow.Status === "A").length;
            const iRejected = aRows.filter((oRow) => oRow.Status === "R").length;
            oQuestions.setProperty("/rows", aRows);
            oQuestions.setProperty("/counts", {
                total: aRows.length,
                draft: iDraft,
                approved: iApproved,
                rejected: iRejected
            });
            oQuestions.setProperty("/hasRows", aRows.length > 0);
            this._applyQuestionFilter();
        },

        _applyQuestionFilter() {
            const oQuestions = this.getView().getModel("questions");
            const aRows = oQuestions.getProperty("/rows") || [];
            const sStatus = oQuestions.getProperty("/statusFilter") || "ALL";
            const sSearch = String(oQuestions.getProperty("/search") || "").trim().toLowerCase();
            const aVisibleRows = aRows.filter((oRow) => {
                const bStatusMatches = sStatus === "ALL" || oRow.Status === sStatus;
                const sSearchText = [
                    oRow.QuestionId,
                    oRow.QuestionText,
                    oRow.OptionA,
                    oRow.OptionB,
                    oRow.OptionC,
                    oRow.OptionD
                ].join(" ").toLowerCase();
                return bStatusMatches && (!sSearch || sSearchText.indexOf(sSearch) >= 0);
            });
            oQuestions.setProperty("/visibleRows", aVisibleRows);
            oQuestions.setProperty("/hasVisibleRows", aVisibleRows.length > 0);
            oQuestions.setProperty("/resultCountText", aVisibleRows.length + (
                aVisibleRows.length === 1 ? " question" : " questions"
            ));
        },

        onQuestionSearch(oEvent) {
            const sSearch = oEvent.getParameter("newValue") ||
                oEvent.getParameter("query") || "";
            this.getView().getModel("questions").setProperty("/search", sSearch || "");
            this._applyQuestionFilter();
        },

        onStatusTabSelect(oEvent) {
            const sStatus = oEvent.getSource().data("status");
            this.getView().getModel("questions").setProperty("/statusFilter", sStatus);
            this._applyQuestionFilter();
        },

        onStatusFilterChange() {
            this._applyQuestionFilter();
        },

        async _loadFragment(sFragmentName, sProperty) {
            try {
                if (!this[sProperty]) {
                    this[sProperty] = await Fragment.load({
                        id: this.getView().getId(),
                        name: "com.va.zvaadmindash.view.fragments." + sFragmentName,
                        controller: this
                    });
                    this.getView().addDependent(this[sProperty]);
                }
                this[sProperty].open();
            } catch (oError) {
                MessageBox.error("Could not open the question dialog: " + errorMessage(oError));
            }
        },

        async onAddQuestion() {
            const oSession = this.getOwnerComponent().getModel("sessionModel");
            if (!this.getView().getModel("questions").getProperty("/hasPolicy") &&
                !isLocalAdminPreview(oSession)) {
                MessageToast.show("Select a policy before adding questions.");
                return;
            }
            this.getView().getModel("questionForm").setData({
                isEdit: false,
                dialogTitle: "Add Question",
                QuestionId: "",
                QuestionText: "",
                OptionA: "",
                OptionB: "",
                OptionC: "",
                OptionD: "",
                CorrectOption: "",
                Difficulty: ""
            });
            await this._loadFragment("QuestionEditDialog", "_questionDialog");
        },

        async onEditQuestion(oEvent) {
            const oQuestion = oEvent.getSource().getBindingContext("questions").getObject();
            this.getView().getModel("questionForm").setData({
                isEdit: true,
                dialogTitle: "Edit Question",
                QuestionId: oQuestion.QuestionId,
                QuestionText: oQuestion.QuestionText,
                OptionA: oQuestion.OptionA,
                OptionB: oQuestion.OptionB,
                OptionC: oQuestion.OptionC,
                OptionD: oQuestion.OptionD,
                CorrectOption: oQuestion.CorrectOption,
                Difficulty: oQuestion.Difficulty
            });
            await this._loadFragment("QuestionEditDialog", "_questionDialog");
        },

        onCancelQuestion() {
            if (this._questionDialog) {
                this._questionDialog.close();
            }
        },

        async onSaveQuestion() {
            const oForm = this.getView().getModel("questionForm").getData();
            const sQuestionId = String(oForm.QuestionId || "").trim();
            const oQuestion = {
                QuestionId: sQuestionId,
                QuestionText: String(oForm.QuestionText || "").trim(),
                OptionA: String(oForm.OptionA || "").trim(),
                OptionB: String(oForm.OptionB || "").trim(),
                OptionC: String(oForm.OptionC || "").trim(),
                OptionD: String(oForm.OptionD || "").trim(),
                CorrectOption: String(oForm.CorrectOption || "").trim().toUpperCase(),
                Difficulty: String(oForm.Difficulty || "").trim().toUpperCase()
            };
            if (oForm.isEdit) {
                oQuestion.QuestionId = String(oForm.QuestionId || "").trim();
            }
            const aErrors = validateQuestion(oQuestion);
            if (aErrors.length) {
                MessageBox.error(aErrors.join(". ") + ".");
                return;
            }
            if (isLocalAdminPreview(this.getOwnerComponent().getModel("sessionModel"))) {
                MessageBox.information("Preview mode is read-only. Sign in to SAP to save questions.");
                return;
            }
            const sPolicyId = this.getView().getModel("questions").getProperty("/selectedPolicyId");
            if (!sPolicyId) {
                MessageBox.error("Select a policy before adding questions.");
                return;
            }
            try {
                if (oForm.isEdit) {
                    const oContext = this._questionContexts.get(
                        questionContextKey(sPolicyId, oQuestion.QuestionId)
                    );
                    if (!oContext) {
                        throw new Error("The selected question is no longer available. Refresh and try again.");
                    }
                    await Promise.all([
                        "QuestionText",
                        "OptionA",
                        "OptionB",
                        "OptionC",
                        "OptionD",
                        "CorrectOption",
                        "Difficulty"
                    ].map((sProperty) => oContext.setProperty(sProperty, oQuestion[sProperty])));
                } else {
                    await this._createDraftQuestions(sPolicyId, [oQuestion], "MANUAL");
                    this.getView().getModel("questions").setProperty("/statusFilter", "ALL");
                }
                this._questionDialog.close();
                MessageToast.show(oForm.isEdit ? "Question updated." : "Question added as a draft.");
                await this._loadQuestions(sPolicyId);
            } catch (oError) {
                MessageBox.error("Could not save the question: " + errorMessage(oError));
            }
        },

        async _loadExistingQuestionIds(sPolicyId) {
            const oPolicyContext = this._policyContexts.get(sPolicyId);
            const oModel = this.getOwnerComponent().getModel();
            if (!oPolicyContext || !oModel) {
                throw new Error("The selected policy context is unavailable. Refresh and try again.");
            }
            const oBinding = oModel.bindList(
                "_Questions",
                oPolicyContext,
                undefined,
                undefined,
                {
                    $select: "QuestionId",
                    $$groupId: "$direct"
                }
            );
            try {
                const aContexts = await requestAllContexts(oBinding);
                return new Set(aContexts.map((oContext) =>
                    normalizeQuestionId(oContext.getObject().QuestionId)
                ).filter(Boolean));
            } finally {
                oBinding.destroy();
            }
        },

        async _createDraftQuestions(sPolicyId, aQuestions, sSource, mOptions) {
            const oPolicyContext = this._policyContexts.get(sPolicyId);
            if (!oPolicyContext) {
                throw new Error("The selected policy context is unavailable. Refresh and try again.");
            }
            const bContinueOnError = Boolean(mOptions && mOptions.continueOnError);
            if (!Array.isArray(aQuestions) || aQuestions.length === 0) {
                return bContinueOnError
                    ? { createdCount: 0, skippedCount: 0, failedCount: 0, errors: [] }
                    : 0;
            }
            const oBinding = this.getOwnerComponent().getModel().bindList(
                "_Questions",
                oPolicyContext,
                undefined,
                undefined,
                { $$updateGroupId: "$direct" }
            );
            let iCreated = 0;
            let iSkipped = 0;
            let iFailed = 0;
            const aErrors = [];
            try {
                for (const oQuestion of aQuestions) {
                    const oResult = await createDraftQuestion(
                        oBinding,
                        sPolicyId,
                        oQuestion,
                        sSource
                    );
                    if (oResult.created) {
                        iCreated += 1;
                        continue;
                    }
                    const sFailureMessage = errorMessage(oResult.error);
                    if (!bContinueOnError) {
                        const oUploadError = new Error(sFailureMessage);
                        oUploadError.createdCount = iCreated;
                        throw oUploadError;
                    }
                    if (isDuplicateKeyError(oResult.error)) {
                        iSkipped += 1;
                    } else {
                        iFailed += 1;
                        aErrors.push(oQuestion.QuestionId + ": " + sFailureMessage);
                    }
                }
                return bContinueOnError
                    ? {
                        createdCount: iCreated,
                        skippedCount: iSkipped,
                        failedCount: iFailed,
                        errors: aErrors
                    }
                    : iCreated;
            } finally {
                oBinding.destroy();
            }
        },

        async _prepareQuestionUpload(sPolicyId, aRows) {
            const mExistingQuestionIds = await this._loadExistingQuestionIds(sPolicyId);
            const mSeenQuestionIds = new Set();
            const aQuestions = [];
            let iSkipped = aRows.filter((oRow) =>
                oRow.validationError === DUPLICATE_FILE_QUESTION
            ).length;
            aRows.forEach((oRow) => {
                if (!oRow.isValid) {
                    return;
                }
                const sQuestionId = normalizeQuestionId(oRow.QuestionId);
                if (mExistingQuestionIds.has(sQuestionId) || mSeenQuestionIds.has(sQuestionId)) {
                    iSkipped += 1;
                    return;
                }
                mSeenQuestionIds.add(sQuestionId);
                aQuestions.push(oRow);
            });
            return { questions: aQuestions, skippedCount: iSkipped };
        },

        async _completeQuestionUpload(sPolicyId, iSkipped, oResult) {
            const iTotalSkipped = iSkipped + oResult.skippedCount;
            const sSummary = oResult.createdCount + " uploaded, " +
                iTotalSkipped + " skipped (duplicate), " + oResult.failedCount + " failed";
            this._uploadDialog.close();
            if (oResult.createdCount || oResult.failedCount || oResult.fatalError) {
                if (oResult.createdCount) {
                    this.getView().getModel("questions").setProperty("/statusFilter", "ALL");
                }
                await this._loadQuestions(sPolicyId);
            }
            if (oResult.fatalError) {
                MessageBox.error(sSummary + "\n\n" + errorMessage(oResult.fatalError));
            } else if (oResult.failedCount) {
                const aErrors = Array.isArray(oResult.errors) ? oResult.errors : [];
                MessageBox.warning(sSummary + "\n\n" + aErrors.slice(0, 5).join("\n"));
            } else {
                MessageToast.show(sSummary);
            }
        },

        async onOpenUploadDialog() {
            this.getView().getModel("upload").setData({
                rows: [],
                hasRows: false,
                summary: "No file selected.",
                message: "",
                messageType: "Information"
            });
            await this._loadFragment("QuestionUploadDialog", "_uploadDialog");
        },

        onCancelQuestionUpload() {
            if (this._uploadDialog) {
                this._uploadDialog.close();
            }
        },

        onDownloadQuestionTemplate() {
            downloadCsv("question-bank-template.csv", [QUESTION_FIELDS]);
        },

        onQuestionUploadFileChange(oEvent) {
            const aFiles = oEvent.getParameter("files");
            const oFile = aFiles && aFiles[0];
            if (!oFile) {
                return;
            }
            const oUpload = this.getView().getModel("upload");
            const sFileName = String(oFile.name || "").toLowerCase();
            if (sFileName.endsWith(".csv")) {
                const oReader = new FileReader();
                oReader.onload = () => {
                    try {
                        this._setUploadPreview(readCsvQuestions(String(oReader.result || "")));
                    } catch (oError) {
                        oUpload.setProperty("/message", errorMessage(oError));
                        oUpload.setProperty("/messageType", "Error");
                        oUpload.setProperty("/rows", []);
                        oUpload.setProperty("/hasRows", false);
                    }
                };
                oReader.onerror = () => {
                    oUpload.setProperty("/message", "Could not read the selected CSV file.");
                    oUpload.setProperty("/messageType", "Error");
                };
                oReader.readAsText(oFile);
                return;
            }
            if (sFileName.endsWith(".xlsx")) {
                parseXlsxFile(oFile).then((oData) => {
                    const aQuestions = oData.rows.map((aValues) => {
                        const oQuestion = {};
                        QUESTION_FIELDS.forEach((sField) => {
                            const iIndex = oData.headers.indexOf(sField);
                            oQuestion[sField] = iIndex < 0 ? "" : String(aValues[iIndex] || "").trim();
                        });
                        return oQuestion;
                    });
                    this._setUploadPreview(prepareUniquePreviews(aQuestions));
                }).catch((oError) => {
                    oUpload.setProperty("/message", errorMessage(oError));
                    oUpload.setProperty("/messageType", "Warning");
                    oUpload.setProperty("/rows", []);
                    oUpload.setProperty("/hasRows", false);
                });
                return;
            }
            oUpload.setProperty("/message", "Choose a .csv or .xlsx file.");
            oUpload.setProperty("/messageType", "Error");
        },

        _setUploadPreview(aRows) {
            const oUpload = this.getView().getModel("upload");
            const iDuplicates = aRows.filter((oRow) =>
                oRow.validationError === DUPLICATE_FILE_QUESTION
            ).length;
            const iInvalid = aRows.filter((oRow) =>
                !oRow.isValid && oRow.validationError !== DUPLICATE_FILE_QUESTION
            ).length;
            let sMessage = "All rows passed validation and are ready to create as drafts.";
            let sMessageType = "Success";
            if (iInvalid) {
                sMessage = "Fix invalid rows before uploading. Duplicate QuestionIds will be skipped.";
                sMessageType = "Warning";
            } else if (iDuplicates) {
                sMessage = iDuplicates + " duplicate row(s) will be skipped; other rows are ready to upload.";
                sMessageType = "Information";
            }
            oUpload.setProperty("/rows", aRows);
            oUpload.setProperty("/hasRows", aRows.length > 0);
            oUpload.setProperty("/summary", aRows.length + " rows · " +
                iInvalid + " invalid · " + iDuplicates + " duplicate");
            oUpload.setProperty("/message", sMessage);
            oUpload.setProperty("/messageType", sMessageType);
        },

        async onUploadAllQuestions() {
            const aRows = this.getView().getModel("upload").getProperty("/rows") || [];
            if (!aRows.length) {
                return;
            }
            const aInvalid = aRows.filter((oRow) =>
                !oRow.isValid && oRow.validationError !== DUPLICATE_FILE_QUESTION
            );
            if (aInvalid.length) {
                MessageBox.error("Correct the " + aInvalid.length + " invalid row(s) before uploading.");
                return;
            }
            const sPolicyId = this.getView().getModel("questions").getProperty("/selectedPolicyId");
            if (isLocalAdminPreview(this.getOwnerComponent().getModel("sessionModel"))) {
                MessageBox.information("Preview mode is read-only. Sign in to SAP to upload questions.");
                return;
            }
            if (!sPolicyId) {
                MessageBox.error("Select a policy before uploading questions.");
                return;
            }
            let oPlan;
            try {
                oPlan = await this._prepareQuestionUpload(sPolicyId, aRows);
            } catch (oError) {
                MessageBox.error("Could not check existing question IDs: " + errorMessage(oError));
                return;
            }
            let oResult;
            try {
                oResult = await this._createDraftQuestions(
                    sPolicyId,
                    oPlan.questions,
                    "EXCEL",
                    { continueOnError: true }
                );
            } catch (oError) {
                const iCreated = Number(oError.createdCount || 0);
                const iCreatedSkipped = Number(oError.skippedCount || 0);
                const iFailed = Math.max(1, oPlan.questions.length - iCreated - iCreatedSkipped);
                oResult = {
                    createdCount: iCreated,
                    skippedCount: iCreatedSkipped,
                    failedCount: iFailed,
                    errors: oError.uploadErrors || [],
                    fatalError: oError
                };
            }
            await this._completeQuestionUpload(sPolicyId, oPlan.skippedCount, oResult);
        },

        async onOpenAiDialog() {
            const sPolicyId = this.getView().getModel("questions").getProperty("/selectedPolicyId");
            const aPolicies = this.getView().getModel("questions").getProperty("/policies") || [];
            const oPolicy = aPolicies.find((oItem) => oItem.PolicyId === sPolicyId);
            const bIsPreview = isLocalAdminPreview(this.getOwnerComponent().getModel("sessionModel"));
            if (!oPolicy && !bIsPreview) {
                MessageToast.show("Select a policy before generating questions.");
                return;
            }
            const sPolicyDescription = String(
                oPolicy && (oPolicy.Description || oPolicy.PolicyText) || ""
            );
            this.getView().getModel("ai").setData({
                policyId: sPolicyId || "",
                policyTitle: oPolicy ? oPolicy.Title : "",
                policyCategory: oPolicy ? oPolicy.Category : "",
                policyDescription: sPolicyDescription,
                policyDescriptionPreview: sPolicyDescription.slice(0, 260),
                policyDescriptionLength: sPolicyDescription.length,
                totalQuestions: 10,
                difficulty: "MIXED",
                customPrompt: "",
                descriptionWarning: !sPolicyDescription.trim()
                    ? "This policy has no extracted description text. Update the policy description before generating grounded questions."
                    : "",
                status: "",
                statusType: "Information",
                promptPreview: "",
                previewRows: [],
                previewCountText: "0 questions",
                selectedCount: 0,
                generating: false,
                saving: false
            });
            await this._loadFragment("QuestionAiDialog", "_aiDialog");
        },

        async onGenerateAiDrafts() {
            const oAi = this.getView().getModel("ai");
            if (oAi.getProperty("/generating") || oAi.getProperty("/saving")) {
                return;
            }
            const sCustomPrompt = String(oAi.getProperty("/customPrompt") || "").trim();
            const iPromptCount = questionCountFromPrompt(sCustomPrompt);
            if (iPromptCount !== null) {
                if (!Number.isInteger(iPromptCount) || iPromptCount < 1 || iPromptCount > 30) {
                    MessageBox.error("The custom prompt requests an invalid question count. Use 1 to 30.");
                    return;
                }
                oAi.setProperty("/totalQuestions", iPromptCount);
            }
            const sCount = String(oAi.getProperty("/totalQuestions") || "").trim();
            const iCount = Number(sCount);
            if (!sCount || !Number.isInteger(iCount) || iCount < 1 || iCount > 30) {
                MessageBox.error("Enter a whole number of questions from 1 to 30.");
                return;
            }
            const sPolicyDescription = String(oAi.getProperty("/policyDescription") || "").trim();
            if (!sPolicyDescription) {
                MessageBox.error("The selected policy has no description text. Add the extracted policy text before generating questions.");
                return;
            }
            const oRequest = {
                policyId: oAi.getProperty("/policyId"),
                policyTitle: oAi.getProperty("/policyTitle"),
                policyCategory: oAi.getProperty("/policyCategory"),
                policyDescription: sPolicyDescription.slice(0, 6000),
                totalQuestions: iCount,
                difficulty: oAi.getProperty("/difficulty") || "MIXED",
                customPrompt: sCustomPrompt
            };
            oAi.setProperty("/generating", true);
            oAi.setProperty("/status", "");
            oAi.setProperty("/previewRows", []);
            oAi.setProperty("/previewCountText", "Generating " + iCount + " questions...");
            oAi.setProperty("/selectedCount", 0);
            try {
                const oResult = await aiQuestionService.generateQuestions(oRequest);
                oAi.setProperty("/promptPreview", oResult.prompt);
                if (!oResult.configured) {
                    oAi.setProperty("/previewCountText", "0 questions");
                    oAi.setProperty("/status", oResult.message);
                    oAi.setProperty("/statusType", "Warning");
                    return;
                }
                const aPreviewRows = prepareUniquePreviews(oResult.questions || []).map((oRow) =>
                    Object.assign({}, oRow, {
                        explanationPreview: oRow.Explanation,
                        optionPreview: [
                            "A. " + oRow.OptionA,
                            "B. " + oRow.OptionB,
                            "C. " + oRow.OptionC,
                            "D. " + oRow.OptionD
                        ].join("   ·   ")
                    })
                );
                oAi.setProperty("/previewRows", aPreviewRows);
                oAi.setProperty("/previewCountText", aPreviewRows.length + (
                    aPreviewRows.length === 1 ? " question" : " questions"
                ));
                oAi.setProperty("/selectedCount", aPreviewRows.filter((oRow) =>
                    oRow.selected && oRow.isValid
                ).length);
                oAi.setProperty("/status",
                    "Questions generated. Review or uncheck items before saving them as drafts.");
                oAi.setProperty("/statusType", "Success");
            } catch (oError) {
                const sError = errorMessage(oError);
                oAi.setProperty("/previewCountText", "0 questions");
                oAi.setProperty("/status", sError);
                oAi.setProperty("/statusType", "Error");
                MessageBox.error(sError);
            } finally {
                oAi.setProperty("/generating", false);
            }
        },

        onAiQuestionSelectionChange() {
            const oAi = this.getView().getModel("ai");
            const aRows = oAi.getProperty("/previewRows") || [];
            oAi.setProperty("/selectedCount", aRows.filter((oRow) => oRow.selected && oRow.isValid).length);
        },

        async onSaveSelectedAiDrafts() {
            const oAi = this.getView().getModel("ai");
            if (oAi.getProperty("/generating") || oAi.getProperty("/saving")) {
                return;
            }
            const aRows = (oAi.getProperty("/previewRows") || [])
                .filter((oRow) => oRow.selected && oRow.isValid);
            if (!aRows.length) {
                return;
            }
            if (isLocalAdminPreview(this.getOwnerComponent().getModel("sessionModel"))) {
                MessageBox.information("Preview mode is read-only. Sign in to SAP to save questions.");
                return;
            }
            const sPolicyId = String(oAi.getProperty("/policyId") || "");
            oAi.setProperty("/saving", true);
            try {
                const oPlan = await this._prepareQuestionUpload(sPolicyId, aRows);
                if (!oPlan.questions.length) {
                    if (oPlan.skippedCount) {
                        this.getView().getModel("questions").setProperty("/statusFilter", "ALL");
                        await this._loadQuestions(sPolicyId);
                    }
                    MessageBox.information(oPlan.skippedCount
                        ? "All selected AI QuestionIds already exist for this policy."
                        : "No selected AI questions are available to save.");
                    return;
                }
                const oResult = await this._createDraftQuestions(
                    sPolicyId,
                    oPlan.questions,
                    "AI",
                    { continueOnError: true }
                );
                if (oResult.createdCount || oPlan.skippedCount || oResult.skippedCount) {
                    this.getView().getModel("questions").setProperty("/statusFilter", "ALL");
                }
                if (oResult.createdCount || oResult.skippedCount || oResult.failedCount) {
                    await this._loadQuestions(sPolicyId);
                }
                const iSkipped = oPlan.skippedCount + oResult.skippedCount;
                const sSummary = oResult.createdCount + " saved as drafts, " +
                    iSkipped + " skipped (duplicate), " + oResult.failedCount + " failed.";
                if (oResult.createdCount) {
                    this._aiDialog.close();
                }
                if (oResult.failedCount) {
                    MessageBox.warning(sSummary + "\n\n" + oResult.errors.slice(0, 5).join("\n"));
                } else if (oResult.createdCount) {
                    MessageToast.show(sSummary);
                } else {
                    MessageBox.information(sSummary);
                }
            } catch (oError) {
                MessageBox.error(errorMessage(oError));
            } finally {
                oAi.setProperty("/saving", false);
            }
        },

        onCloseAiDialog() {
            if (this._aiDialog) {
                this._aiDialog.close();
            }
        },

        onApproveQuestion(oEvent) {
            this._executeQuestionAction(oEvent, "approveQuestion");
        },

        onRejectQuestion(oEvent) {
            this._executeQuestionAction(oEvent, "rejectQuestion");
        },

        async _executeQuestionAction(oEvent, sAction) {
            const oQuestion = oEvent.getSource().getBindingContext("questions").getObject();
            const oQuestions = this.getView().getModel("questions");
            const sPolicyId = String(oQuestions.getProperty("/selectedPolicyId") || "");
            const sQuestionId = String(oQuestion.QuestionId || "");
            const bIsLoaded = String(oQuestion.PolicyId || "") === sPolicyId &&
                (oQuestions.getProperty("/rows") || []).some((oRow) =>
                    String(oRow.PolicyId || "") === sPolicyId &&
                    String(oRow.QuestionId || "") === sQuestionId &&
                    (oRow.Status === "D" || (sAction === "approveQuestion" && oRow.Status === "R"))
                );
            const oContext = this._questionContexts.get(
                questionContextKey(sPolicyId, sQuestionId)
            );
            const oCurrentQuestion = oContext && oContext.getObject();
            if (!bIsLoaded || !oContext || !oCurrentQuestion ||
                String(oCurrentQuestion.PolicyId || "") !== sPolicyId ||
                String(oCurrentQuestion.QuestionId || "") !== sQuestionId ||
                (oCurrentQuestion.Status !== "D" &&
                    !(sAction === "approveQuestion" && oCurrentQuestion.Status === "R"))) {
                MessageBox.error("The selected question is no longer a current draft. Refresh and try again.");
                await this._loadQuestions(sPolicyId);
                return;
            }
            const oAction = this.getOwnerComponent().getModel().bindContext(
                POLICY_NAMESPACE + "." + sAction + "(...)",
                oContext
            );
            try {
                await oAction.execute();
                MessageToast.show(sAction === "approveQuestion" ? "Question approved." : "Question rejected.");
                await this._loadQuestions(sPolicyId);
            } catch (oError) {
                MessageBox.error("Could not complete " + sAction + ": " + errorMessage(oError));
            } finally {
                oAction.destroy();
            }
        },

        async onApproveAllDrafts() {
            const oQuestions = this.getView().getModel("questions");
            const sPolicyId = String(oQuestions.getProperty("/selectedPolicyId") || "");
            if (!sPolicyId) {
                return;
            }
            await this._loadQuestions(sPolicyId);
            if (oQuestions.getProperty("/error") ||
                oQuestions.getProperty("/selectedPolicyId") !== sPolicyId) {
                return;
            }
            const aDrafts = (oQuestions.getProperty("/rows") || []).filter((oQuestion) => {
                if (String(oQuestion.PolicyId || "") !== sPolicyId || oQuestion.Status !== "D") {
                    return false;
                }
                const oContext = this._questionContexts.get(
                    questionContextKey(sPolicyId, oQuestion.QuestionId)
                );
                const oCurrentQuestion = oContext && oContext.getObject();
                return Boolean(oCurrentQuestion) &&
                    String(oCurrentQuestion.PolicyId || "") === sPolicyId &&
                    String(oCurrentQuestion.QuestionId || "") === String(oQuestion.QuestionId || "") &&
                    oCurrentQuestion.Status === "D";
            });
            if (!aDrafts.length) {
                MessageToast.show("No current draft questions are available to approve.");
                return;
            }
            const sLabel = aDrafts.length === 1 ? "draft question" : "draft questions";
            MessageBox.confirm("Approve all " + aDrafts.length + " remaining " + sLabel + "?", {
                actions: ["Cancel", "Approve All"],
                emphasizedAction: "Approve All",
                onClose: (sAction) => {
                    if (sAction === "Approve All") {
                        this._approveDraftQuestions(aDrafts, sPolicyId);
                    }
                }
            });
        },

        async _approveDraftQuestions(aDrafts, sPolicyId) {
            const oQuestions = this.getView().getModel("questions");
            let iApproved = 0;
            let iSkipped = 0;
            try {
                for (const oQuestion of aDrafts) {
                    if (oQuestions.getProperty("/selectedPolicyId") !== sPolicyId) {
                        throw new Error("The selected policy changed before approval completed.");
                    }
                    const oContext = this._questionContexts.get(
                        questionContextKey(sPolicyId, oQuestion.QuestionId)
                    );
                    const oCurrentQuestion = oContext && oContext.getObject();
                    if (!oCurrentQuestion ||
                        String(oCurrentQuestion.PolicyId || "") !== sPolicyId ||
                        String(oCurrentQuestion.QuestionId || "") !== String(oQuestion.QuestionId || "") ||
                        oCurrentQuestion.Status !== "D") {
                        iSkipped += 1;
                        continue;
                    }
                    const oAction = this.getOwnerComponent().getModel().bindContext(
                        POLICY_NAMESPACE + ".approveQuestion(...)",
                        oContext
                    );
                    try {
                        await oAction.execute();
                    } finally {
                        oAction.destroy();
                    }
                    iApproved += 1;
                }
                await this._loadQuestions(sPolicyId);
                MessageToast.show(iApproved + " questions approved" +
                    (iSkipped ? "; " + iSkipped + " stale or changed drafts skipped." : "."));
            } catch (oError) {
                await this._loadQuestions(sPolicyId);
                MessageBox.error(
                    iApproved + " of " + aDrafts.length + " drafts were approved. " +
                    errorMessage(oError)
                );
            }
        }
    });
});
