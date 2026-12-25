sap.ui.define([], () => {
    "use strict";

    const STORAGE_KEY = "compliancehub.assessments.v1";

    function normalizeSummary(oRecord) {
        const oSummary = oRecord || {};
        const sEvalId = String(oSummary.evalId || oSummary.clientEvalId || "");
        const sVendorId = String(oSummary.vendorId || "");
        const sPolicyId = String(oSummary.policyId || "");
        const iTotal = Number(oSummary.totalQuestions);
        const iScore = Number(oSummary.correctCount);
        const iAnswered = Number(oSummary.attemptedCount);
        const nPercentage = Number(oSummary.scorePercentage);
        const nPassScore = Number(oSummary.passScore);
        const iAttempt = Number(oSummary.attemptNo);

        if (!sEvalId || !sVendorId || !sPolicyId ||
            ![iTotal, iScore, iAnswered, nPercentage, nPassScore, iAttempt]
                .every(Number.isFinite) ||
            iTotal <= 0 ||
            iScore < 0 ||
            iScore > iTotal ||
            iAnswered < 0 ||
            iAnswered > iTotal ||
            nPercentage < 0 ||
            nPercentage > 100 ||
            nPassScore < 0 ||
            nPassScore > 100 ||
            iAttempt < 1) {
            throw new Error("The assessment record is missing valid required fields.");
        }

        return {
            evalId: sEvalId,
            clientEvalId: sEvalId,
            vendorId: sVendorId,
            policyId: sPolicyId,
            recordKey: JSON.stringify([sVendorId, sPolicyId, iAttempt]),
            policyTitle: String(oSummary.policyTitle || sPolicyId),
            category: String(oSummary.category || ""),
            attemptNo: iAttempt,
            attemptedCount: iAnswered,
            totalQuestions: iTotal,
            correctCount: iScore,
            scorePercentage: nPercentage,
            passScore: nPassScore,
            resultStatus: nPercentage >= nPassScore ? "PASS" : "FAIL",
            submissionStatus: "Submitted",
            submittedAt: String(oSummary.submittedAt || new Date().toISOString()),
            clientScored: true
        };
    }

    function storage() {
        if (!window.localStorage) {
            throw new Error("Browser local storage is unavailable.");
        }
        return window.localStorage;
    }

    function readAll() {
        const sStored = storage().getItem(STORAGE_KEY);
        if (!sStored) {
            return [];
        }
        let aStored;
        try {
            aStored = JSON.parse(sStored);
        } catch (oError) {
            const oReadError = new Error("Saved assessment history is not valid JSON.");
            oReadError.cause = oError;
            throw oReadError;
        }
        if (!Array.isArray(aStored)) {
            throw new Error("Saved assessment history must be a list.");
        }
        return aStored.map(normalizeSummary)
            .sort((oFirst, oSecond) =>
                new Date(oSecond.submittedAt).getTime() - new Date(oFirst.submittedAt).getTime()
            );
    }

    function save(oRecord) {
        const oSummary = normalizeSummary(oRecord);
        const aRecords = readAll().filter((oExisting) =>
            oExisting.recordKey !== oSummary.recordKey &&
            oExisting.evalId !== oSummary.evalId
        );
        aRecords.unshift(oSummary);
        storage().setItem(STORAGE_KEY, JSON.stringify(aRecords));
        return aRecords;
    }

    function findById(sEvalId) {
        return readAll().find((oRecord) => oRecord.evalId === String(sEvalId || ""));
    }

    return {
        findById,
        readAll,
        save
    };
});
