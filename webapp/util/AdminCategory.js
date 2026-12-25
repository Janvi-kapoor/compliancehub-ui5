sap.ui.define([], () => {
    "use strict";

    function normalizeCategory(sCategory) {
        return String(sCategory || "").trim().toUpperCase();
    }

    function getCategory(oSession) {
        const sCategory = normalizeCategory(oSession && oSession.getProperty("/category"));
        return sCategory === "ALL" || sCategory.replace(/[_-]+/g, " ") === "SUPER ADMIN"
            ? "ALL"
            : sCategory;
    }

    function isSuperAdmin(oSession) {
        return getCategory(oSession) === "ALL";
    }

    function matchesCategory(sValue, sAdminCategory) {
        const sScope = normalizeCategory(sAdminCategory);
        return sScope === "ALL" ||
            Boolean(sScope && normalizeCategory(sValue) === sScope);
    }

    function getSessionKey(oSession) {
        return [
            String(oSession && oSession.getProperty("/sessionId") || "").trim(),
            String(oSession && oSession.getProperty("/adminId") || "").trim(),
            getCategory(oSession)
        ].join("|");
    }

    return {
        normalize: normalizeCategory,
        get: getCategory,
        isSuperAdmin,
        matches: matchesCategory,
        getSessionKey
    };
});
