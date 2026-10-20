const CACHE_NAME = "perfusion-v1";
let callbackInstallationId = null;
const appBasePath = new URL(self.registration.scope).pathname.replace(/\/$/, "");
const caseFilePath = (bookingId) =>
  `${appBasePath}/case-file/${encodeURIComponent(bookingId)}`;

const incomingCallPath = (bookingId, videoRoomUrl, mediaProvider, sessionGeneration, returnTo) => {
  const bookingLink = mediaProvider === "stream" || videoRoomUrl?.startsWith("stream://default/")
    ? `stream://booking/${bookingId}`
    : videoRoomUrl;
  return `${appBasePath}/video/${encodeURIComponent(bookingLink)}?returnTo=${returnTo}&accepted=true&sessionGeneration=${encodeURIComponent(sessionGeneration)}`;
};

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(clients.claim());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SET_CALLBACK_INSTALLATION_ID" && typeof event.data.installationId === "string") {
    callbackInstallationId = event.data.installationId;
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    console.error("[SW] Failed to parse push payload");
    return;
  }

  const { type, title, body, bookingId, sessionGeneration, callerName, videoRoomUrl, recipientRole } = payload;

  if (type === "callback_device_reminder") {
    if (!bookingId) return;
    const caseFileUrl = caseFilePath(bookingId);
    event.waitUntil(self.registration.showNotification(title || "Call-back device confirmation due", {
      body: body || "Please confirm the consultation call-back device.",
      icon: "/favicon.png",
      badge: "/favicon.png",
      tag: `callback-device-${bookingId}`,
      renotify: false,
      data: { type, bookingId, url: caseFileUrl },
    }));
    return;
  }

  if (type === "missed_call") {
    if (
      !bookingId ||
      !sessionGeneration ||
      typeof payload.recipientUserId !== "string" ||
      !payload.recipientUserId
    ) return;
    const installationId = typeof payload.installationId === "string"
      ? payload.installationId.trim()
      : "";
    // Provider-originated calls are assigned to one seeker installation.
    if (payload.callerRole === "provider" && !installationId) return;
    const missedCallsUrl = installationId
      ? `/api/call/missed?installationId=${encodeURIComponent(installationId)}`
      : "/api/call/missed";
    event.waitUntil((async () => {
      try {
        const userResponse = await fetch("/api/auth/user", {
          credentials: "include",
          cache: "no-store",
        });
        if (!userResponse.ok) return;
        const authenticatedUser = await userResponse.json();
        if (authenticatedUser?.id !== payload.recipientUserId) return;

        const missedCallsResponse = await fetch(missedCallsUrl, {
          credentials: "include",
          cache: "no-store",
        });
        if (!missedCallsResponse.ok) return;
        const missedCalls = await missedCallsResponse.json();
        const verifiedCall = Array.isArray(missedCalls?.items)
          ? missedCalls.items.find((item) =>
              item?.sessionGeneration === sessionGeneration &&
              item?.bookingId === bookingId &&
              (item?.readAt === null || item?.readAt === undefined))
          : null;
        if (!verifiedCall) return;

        const caseFileUrl = caseFilePath(verifiedCall.bookingId);
        const notificationData = {
          type: "missed_call",
          bookingId: verifiedCall.bookingId,
          sessionGeneration: verifiedCall.sessionGeneration,
          recipientUserId: authenticatedUser.id,
          callerId: verifiedCall.callerId,
          callerName: verifiedCall.callerName,
          callerRole: verifiedCall.callerRole,
          callType: verifiedCall.callType,
          serviceName: verifiedCall.serviceName,
          installationId: installationId || undefined,
          url: caseFileUrl,
        };
        const callTypeLabel = verifiedCall.callType === "voice" ? "voice" : "video";
        await self.registration.showNotification("Missed consultation call", {
          body: `You missed a ${callTypeLabel} call from ${verifiedCall.callerName}.`,
          icon: "/favicon.png",
          badge: "/favicon.png",
          tag: `missed-call-${verifiedCall.bookingId}-${verifiedCall.sessionGeneration}`,
          renotify: false,
          data: notificationData,
        });
      } catch (error) {
        console.error("[SW] Could not verify missed-call push", error);
      }
    })());
    return;
  }

  if (type === "incoming_call") {
    // Old Seeker browser subscriptions must never display incoming call UI.
    if (recipientRole !== "provider") return;
    if (!bookingId || !sessionGeneration) {
      console.warn("[SW] Ignoring incoming call without a session generation");
      return;
    }
    // Derive returnTo based on recipient's role so they land on the right portal page
    const returnTo = recipientRole === "provider" ? "/provider/bookings" : "/user/orders";
    const notificationOptions = {
      body: body || `${callerName} is calling`,
      icon: "/favicon.png",
      badge: "/favicon.png",
      tag: `call-${bookingId}`,
      renotify: false,
      silent: false,
      requireInteraction: true,
      vibrate: [300, 100, 300, 100, 300, 100, 300],
      data: {
        type,
        bookingId,
        sessionGeneration,
        callerName,
        callerRole: payload.callerRole,
        videoRoomUrl,
        mediaProvider: payload.mediaProvider,
        serviceName: payload.serviceName,
        callType: payload.callType,
        installationId: payload.installationId || payload.callbackInstallationId || callbackInstallationId,
        url: incomingCallPath(bookingId, videoRoomUrl, payload.mediaProvider, sessionGeneration, returnTo),
      },
      actions: [
        { action: "accept", title: "Accept" },
        { action: "decline", title: "Decline" },
      ],
    };

    event.waitUntil((async () => {
      // A push can arrive after the caller hung up or after a newer session
      // replaced it. Verify the server's current generation before ringing.
      const statusResponse = await fetch(`/api/call/status/${encodeURIComponent(bookingId)}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!statusResponse.ok) return;
      const currentSession = await statusResponse.json();
      if (currentSession?.status !== "ringing" || currentSession.sessionGeneration !== sessionGeneration) {
        return;
      }

      // Show one notification for the currently ringing generation.
      await self.registration.showNotification(title || "Perfusion", notificationOptions);

      // Also message open pages so they can display their incoming-call UI.
      const openClients = await clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of openClients) {
        client.postMessage({
          type: "INCOMING_CALL",
          bookingId,
          sessionGeneration,
          callerName,
          callerRole: payload.callerRole,
          videoRoomUrl,
          mediaProvider: payload.mediaProvider,
          callType: payload.callType,
          serviceName: payload.serviceName,
          subtitle: payload.subtitle,
        });
      }
    })());
    return;
  }

  if (
    bookingId &&
    sessionGeneration &&
    ["call_accepted", "call_declined", "call_timeout", "call_cancelled", "call_ended"].includes(type)
  ) {
    // Acceptance, hang-up, timeout, or cancellation on another device must
    // remove only the notification belonging to this exact call generation.
    event.waitUntil(
      Promise.all([self.registration.getNotifications({ tag: `call-${bookingId}` }).then((notifications) => {
        notifications.forEach((notification) => {
          if (notification.data?.sessionGeneration === sessionGeneration) {
            notification.close();
          }
        });
      }), clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
        windows.forEach((client) => {
          if (new URL(client.url).origin === self.location.origin) {
            client.postMessage({ type: "CALL_STATE_CHANGED", callEventType: type, bookingId, sessionGeneration });
          }
        });
      })])
    );
  }
});

// Reuse the existing incoming notification only when the server confirms it is
// still ringing. Failed HTTP actions are not proof that somebody handled a call.
async function recoverIncomingAction(notification) {
  const data = notification.data || {};
  if (!data.bookingId || !data.sessionGeneration) return;
  const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
  windows.forEach((client) => {
    if (new URL(client.url).origin === self.location.origin) {
      client.postMessage({
        type: "RECONCILE_INCOMING_CALL",
        bookingId: data.bookingId,
        sessionGeneration: data.sessionGeneration,
      });
    }
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`/api/call/status/${encodeURIComponent(data.bookingId)}`, {
      credentials: "include", cache: "no-store", signal: controller.signal,
    });
    if (!response.ok) return;
    const current = await response.json();
    if (current?.status !== "ringing" || current.sessionGeneration !== data.sessionGeneration) return;
    const visible = await self.registration.getNotifications({ tag: notification.tag });
    if (visible.length) return; // Do not replace a newer notification.
    await self.registration.showNotification(notification.title, {
      body: notification.body,
      icon: notification.icon,
      badge: notification.badge,
      tag: notification.tag,
      data,
      actions: notification.actions,
      requireInteraction: true,
      renotify: false,
    });
  } catch {
    // Never invent a successful action or re-display unverified account data.
  } finally {
    clearTimeout(timeout);
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const { bookingId, sessionGeneration, videoRoomUrl, url } = data;
  const installationId = data.installationId || callbackInstallationId;

  if (data.type === "callback_device_reminder") {
    const targetUrl = url || (bookingId ? caseFilePath(bookingId) : `${appBasePath}/user/orders`);
    event.waitUntil((async () => {
      const allClients = await clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of allClients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })());
    return;
  }

  if (data.type === "missed_call") {
    if (!bookingId || !sessionGeneration) return;
    const targetUrl = url || caseFilePath(bookingId);
    const missedCallInstallationId = data.installationId;
    event.waitUntil((async () => {
      let readResponse;
      try {
        readResponse = await fetch(`/api/call/missed/${encodeURIComponent(sessionGeneration)}/read`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(missedCallInstallationId ? { installationId: missedCallInstallationId } : {}),
        });
      } catch (error) {
        console.error("[SW] Could not mark missed call as read", error);
        await self.registration.showNotification("Couldn't open missed call", {
          body: "Check your connection, then tap again.",
          icon: "/favicon.png",
          badge: "/favicon.png",
          tag: `missed-call-${bookingId}-${sessionGeneration}`,
          data,
        });
        return;
      }
      if (!readResponse.ok) {
        const message = readResponse.status === 401 || readResponse.status === 403
          ? "Sign in with the account that received this missed call."
          : readResponse.status === 404
            ? "This missed call isn't available to this account or browser."
            : "Couldn't verify this missed call. Please try again.";
        console.warn("[SW] Missed-call read was not authorized", readResponse.status);
        await self.registration.showNotification(
          readResponse.status === 401 || readResponse.status === 403
            ? "Sign in to open missed call"
            : "Missed call not available",
          {
            body: message,
            icon: "/favicon.png",
            badge: "/favicon.png",
            tag: `missed-call-${bookingId}-${sessionGeneration}`,
            data,
          },
        );
        return;
      }
      const readResult = await readResponse.json().catch(() => null);
      if (readResult?.success !== true) {
        await self.registration.showNotification("Missed call not available", {
          body: "This missed call could not be verified for the current account or browser.",
          icon: "/favicon.png",
          badge: "/favicon.png",
          tag: `missed-call-${bookingId}-${sessionGeneration}`,
          data,
        });
        return;
      }
      const allClients = await clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of allClients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })());
    return;
  }

  if (!event.action && event.notification.data?.type === "incoming_call") {
    // A notification-body click only opens/focuses the incoming-call card.
    // Only the explicit Accept action below is allowed to answer.
    event.waitUntil((async () => {
      const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          client.postMessage({ type: "FOCUS_INCOMING_CALL", bookingId, sessionGeneration });
          return client.focus();
        }
      }
      return clients.openWindow(new URL("provider", self.registration.scope).href);
    })());
    return;
  }

  if (event.action === "decline" && bookingId && sessionGeneration) {
    // Bind the action to the generation that created this notification.
    event.waitUntil(
      fetch(`/api/call/decline/${encodeURIComponent(bookingId)}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionGeneration, ...(installationId ? { installationId } : {}) }),
      }).then(async (response) => {
        if (!response.ok) {
          await recoverIncomingAction(event.notification);
          return;
        }
        const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
        windows.forEach((client) => {
          if (new URL(client.url).origin === self.location.origin) {
            client.postMessage({ type: "CALL_STATE_CHANGED", callEventType: "call_declined", bookingId, sessionGeneration });
          }
        });
      }).catch(() => recoverIncomingAction(event.notification))
    );
    return;
  }

  // Accept or click — open the video room
  // Rebuild Stream links here too, including notifications created by the old worker.
  const targetUrl = data.type === "incoming_call" && bookingId && sessionGeneration &&
    (data.mediaProvider === "stream" || videoRoomUrl?.startsWith("stream://default/"))
    ? incomingCallPath(bookingId, videoRoomUrl, data.mediaProvider, sessionGeneration,
        data.callerRole === "seeker" ? "/provider/bookings" : "/user/orders")
    : url || "/user/orders";

  event.waitUntil(
    (async () => {
      // Accept the call first
      if (bookingId && sessionGeneration) {
        const response = await fetch(`/api/call/accept/${encodeURIComponent(bookingId)}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionGeneration, ...(installationId ? { installationId } : {}) }),
        });
        if (!response.ok) {
          await recoverIncomingAction(event.notification);
          return;
        }
      }

      // Focus existing window or open new one
      const allClients = await clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of allClients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })().catch(() => recoverIncomingAction(event.notification))
  );
});

