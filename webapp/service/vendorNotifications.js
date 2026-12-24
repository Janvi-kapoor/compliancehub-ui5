sap.ui.define([
    "sap/ui/core/Fragment",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], (Fragment, MessageBox, MessageToast) => {
    "use strict";

    const SERVICE_NAMESPACE = "com.sap.gateway.srvd.zui_va_compliance.v0001";

    function errorMessage(oError) {
        return oError && oError.message
            ? oError.message
            : "The request could not be completed. Check your connection and try again.";
    }

    function escapeODataLiteral(sValue) {
        return String(sValue || "").replace(/'/g, "''");
    }

    function destroyBinding(oController) {
        if (oController._vendorNotificationBinding) {
            oController._vendorNotificationBinding.destroy();
            oController._vendorNotificationBinding = null;
        }
    }

    function setNotifications(oApp, aNotifications) {
        const iUnreadCount = aNotifications.filter((oNotification) => !oNotification.isRead).length;
        oApp.setProperty("/notifications", aNotifications);
        oApp.setProperty("/hasNotifications", aNotifications.length > 0);
        oApp.setProperty("/unreadNotificationCount", iUnreadCount);
        oApp.setProperty("/hasUnreadNotifications", iUnreadCount > 0);
    }

    async function load(oController) {
        const oApp = oController.getOwnerComponent().getModel("app");
        const oSession = oController.getOwnerComponent().getModel("sessionModel");
        const oModel = oController.getOwnerComponent().getModel();
        const sVendorId = String(oSession && oSession.getProperty("/vendorId") || "");
        const iRequestId = (oController._vendorNotificationRequestId || 0) + 1;
        oController._vendorNotificationRequestId = iRequestId;
        destroyBinding(oController);
        oApp.setProperty("/notificationsError", "");
        oApp.setProperty("/notificationsLoading", true);

        if (oSession && oSession.getProperty("/demo") === true) {
            oController._vendorNotificationContexts = new Map();
            setNotifications(oApp, []);
            oApp.setProperty("/notificationsLoading", false);
            return;
        }
        if (!oModel || !sVendorId) {
            oController._vendorNotificationContexts = new Map();
            setNotifications(oApp, []);
            oApp.setProperty("/notificationsError", "Notifications are unavailable for this vendor session.");
            oApp.setProperty("/notificationsLoading", false);
            return;
        }

        let oBinding;
        try {
            oBinding = oModel.bindList(
                "/Notification",
                undefined,
                undefined,
                undefined,
                {
                    $select: "NotifId,VendorId,PolicyId,NotifType,Message,IsRead,CreatedAt",
                    $filter: "VendorId eq '" + escapeODataLiteral(sVendorId) + "'",
                    $orderby: "CreatedAt desc"
                }
            );
            oController._vendorNotificationBinding = oBinding;
            const aContexts = await oBinding.requestContexts(0, 1000);
            if (iRequestId !== oController._vendorNotificationRequestId) {
                return;
            }
            oController._vendorNotificationContexts = new Map();
            const aNotifications = aContexts.map((oContext) => {
                const oNotification = oContext.getObject();
                const sNotificationId = String(oNotification.NotifId || "");
                oController._vendorNotificationContexts.set(sNotificationId, oContext);
                const oCreatedAt = oNotification.CreatedAt ? new Date(oNotification.CreatedAt) : null;
                return {
                    NotifId: sNotificationId,
                    PolicyId: oNotification.PolicyId,
                    NotifType: oNotification.NotifType,
                    Message: oNotification.Message,
                    IsRead: oNotification.IsRead,
                    isRead: oNotification.IsRead === "X",
                    createdAtText: oCreatedAt && !Number.isNaN(oCreatedAt.getTime())
                        ? new Intl.DateTimeFormat("en", {
                            dateStyle: "medium",
                            timeStyle: "short"
                        }).format(oCreatedAt)
                        : ""
                };
            }).filter((oNotification) => oNotification.NotifId);
            setNotifications(oApp, aNotifications);
        } catch (oError) {
            if (iRequestId === oController._vendorNotificationRequestId) {
                oController._vendorNotificationContexts = new Map();
                setNotifications(oApp, []);
                oApp.setProperty("/notificationsError", errorMessage(oError));
            }
            if (oBinding && oController._vendorNotificationBinding === oBinding) {
                destroyBinding(oController);
            }
        } finally {
            if (iRequestId === oController._vendorNotificationRequestId) {
                oApp.setProperty("/notificationsLoading", false);
            }
        }
    }

    async function toggle(oController, oEvent) {
        if (!oController._vendorNotificationPopover) {
            try {
                oController._vendorNotificationPopover = await Fragment.load({
                    id: oController.getView().getId(),
                    name: "com.va.zvaadmindash.view.fragment.NotificationPopover",
                    controller: oController
                });
                oController.getView().addDependent(oController._vendorNotificationPopover);
            } catch (oError) {
                MessageBox.error("Could not open notifications: " + errorMessage(oError));
                return;
            }
        }
        oController._vendorNotificationPopover.openBy(oEvent.getSource());
        await load(oController);
    }

    async function markAsRead(oController, oEvent) {
        const oApp = oController.getOwnerComponent().getModel("app");
        const oContext = oEvent.getSource().getBindingContext("app");
        const oNotification = oContext && oContext.getObject();
        const sNotificationId = String(oNotification && oNotification.NotifId || "");
        const oNotificationContext = oController._vendorNotificationContexts &&
            oController._vendorNotificationContexts.get(sNotificationId);
        const oModel = oController.getOwnerComponent().getModel();
        if (!oNotificationContext || !oModel) {
            MessageBox.error("This notification is no longer available. Reopen the notification list and try again.");
            return;
        }

        let oAction;
        try {
            oAction = oModel.bindContext(
                SERVICE_NAMESPACE + ".markAsRead(...)",
                oNotificationContext
            );
            await oAction.execute();
            const aNotifications = (oApp.getProperty("/notifications") || []).map((oItem) =>
                oItem.NotifId === sNotificationId
                    ? Object.assign({}, oItem, { IsRead: "X", isRead: true })
                    : oItem
            );
            setNotifications(oApp, aNotifications);
            MessageToast.show("Notification marked as read.");
        } catch (oError) {
            MessageBox.error("Could not mark the notification as read: " + errorMessage(oError));
        } finally {
            if (oAction) {
                oAction.destroy();
            }
        }
    }

    function clear(oController) {
        oController._vendorNotificationRequestId =
            (oController._vendorNotificationRequestId || 0) + 1;
        destroyBinding(oController);
        oController._vendorNotificationContexts = new Map();
        const oApp = oController.getOwnerComponent().getModel("app");
        setNotifications(oApp, []);
        oApp.setProperty("/notificationsLoading", false);
        oApp.setProperty("/notificationsError", "");
    }

    function destroy(oController) {
        oController._vendorNotificationRequestId =
            (oController._vendorNotificationRequestId || 0) + 1;
        destroyBinding(oController);
        oController._vendorNotificationContexts = null;
    }

    return {
        clear,
        destroy,
        load,
        markAsRead,
        toggle
    };
});
