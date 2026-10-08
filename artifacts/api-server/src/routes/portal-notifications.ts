import { Router, type IRouter } from "express";
import {
  GetPortalNotificationsQueryParams, GetPortalNotificationsResponse,
  MarkPortalNotificationReadParams, MarkPortalNotificationReadResponse,
} from "@workspace/api-zod";
import { isAuthenticated } from "../auth";
import { storage } from "../storage";
import { listDueCallbackDeviceReminders } from "../services/consultation-callback-devices";

const router: IRouter = Router();
router.use("/notifications", isAuthenticated, (_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

router.get("/notifications", async (req: any, res): Promise<void> => {
  const query = GetPortalNotificationsQueryParams.safeParse(req.query);
  if (!query.success) { res.status(400).json({ message: "Invalid notification request" }); return; }
  try {
    const { bookingId } = query.data;
    const missedCalls = await storage.getMissedCallNotifications(req.user.id);
    const items = missedCalls.filter(call => !bookingId || call.bookingId === bookingId).map(call => ({
      id: `missed-call:${call.sessionGeneration}`, kind: "missed_call" as const,
      bookingId: call.bookingId, title: `Missed ${call.callType === "video" ? "video" : "voice"} call`,
      body: [call.callerName, call.serviceName].filter(Boolean).join(" · "),
      createdAt: call.createdAt.toISOString(), readAt: call.readAt?.toISOString() ?? null,
      canMarkRead: true, requiresAction: false,
    }));
    // The reminder belongs to its Case File, not a Dashboard/Profile banner.
    // Reading a notification must never reconfirm a device or clear its cycle.
    const reminders = bookingId && req.user.role === "care_seeker"
      ? (await listDueCallbackDeviceReminders(req.user.id)).filter(reminder => reminder.bookingId === bookingId)
      : [];
    const reminderItems = reminders.map(reminder => ({
      id: `callback-device:${reminder.bookingId}`, kind: "callback_device_reminder" as const,
      bookingId: reminder.bookingId, title: "Confirm call-back device",
      body: [reminder.patientName, reminder.deviceName || "Select a registered device"].join(" · "),
      createdAt: reminder.dueAt, readAt: null, canMarkRead: false, requiresAction: true,
    }));
    const allItems = [...reminderItems, ...items];
    res.json(GetPortalNotificationsResponse.parse({
      items: allItems, unreadCount: allItems.filter(item => item.requiresAction || !item.readAt).length,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Portal notifications could not be loaded");
    res.status(500).json({ message: "Could not load notifications. Nothing was changed." });
  }
});

router.patch("/notifications/:id/read", async (req: any, res): Promise<void> => {
  const params = MarkPortalNotificationReadParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ message: "Invalid notification" }); return; }
  const { id } = params.data;
  if (id.startsWith("callback-device:")) {
    res.status(409).json({ message: "Reconfirm or change the assigned device in its Case File." }); return;
  }
  if (!id.startsWith("missed-call:") || !id.slice("missed-call:".length)) {
    res.status(404).json({ message: "Notification not found" }); return;
  }
  try {
    // Reuse existing recipient-scoped persistence; do not introduce another read
    // ledger or alter installed Mobile clients' routes/contracts.
    const updated = await storage.markMissedCallNotificationRead(req.user.id, id.slice("missed-call:".length));
    if (!updated) { res.status(404).json({ message: "Notification not found" }); return; }
    res.json(MarkPortalNotificationReadResponse.parse({ success: true }));
  } catch (error) {
    req.log.error({ err: error }, "Portal notification read state could not be saved");
    res.status(500).json({ message: "Read status was not confirmed. Please retry." });
  }
});

export default router;
