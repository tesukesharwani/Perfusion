const fs = require("node:fs");
const path = require("node:path");
const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const withCallKit = require("expo-callkit-telecom/app.plugin.js").default;

function replaceExactlyOnce(file, original, replacement) {
  const source = fs.readFileSync(file, "utf8");
  if (source.includes(replacement)) return;
  if (!source.includes(original) || source.indexOf(original) !== source.lastIndexOf(original)) {
    throw new Error(`CallKit startup patch needs review: expected code not found exactly once in ${file}`);
  }
  fs.writeFileSync(file, source.replace(original, replacement));
}

module.exports = (config, options) =>
  withDangerousMod(withAndroidManifest(withCallKit(config, options), (config) => {
    const application = config.modResults.manifest.application?.[0];
    if (!application) throw new Error("Native decline receiver requires an Android application manifest");
    const receiverName = "expo.modules.callkittelecom.managers.PerfusionNativeDeclineReceiver";
    application.receiver ||= [];
    const receiver = application.receiver.find((entry) => entry.$?.["android:name"] === receiverName);
    if (receiver) receiver.$["android:exported"] = "false";
    else application.receiver.push({ $: { "android:name": receiverName, "android:exported": "false" } });
    return config;
  }), [
    "android",
    (config) => {
      const moduleRoot = path.dirname(
        require.resolve("expo-callkit-telecom/app.plugin.js", {
          paths: [config.modRequest.projectRoot],
        }),
      );
      const javaDir = path.join(
        moduleRoot,
        "android/src/main/java/expo/modules/callkittelecom",
      );

      // Android 14+ may downgrade a full-screen call to a banner when the user
      // has disabled full-screen intent access. Expose the OS status/settings
      // without changing the existing Telecom incoming-call presentation.
      replaceExactlyOnce(
        path.join(javaDir, "ExpoCallKitTelecomModule.kt"),
        `        Name("ExpoCallKitTelecom")

        // region Events`,
        `        Name("ExpoCallKitTelecom")

        Function("canUseFullScreenIntent") {
            val context = appContext.reactContext ?: return@Function false
            if (android.os.Build.VERSION.SDK_INT < 34) return@Function true
            val manager = context.getSystemService(android.app.NotificationManager::class.java)
            manager?.canUseFullScreenIntent() ?: false
        }

        Function("openFullScreenIntentSettings") {
            val context = appContext.reactContext ?: return@Function false
            if (android.os.Build.VERSION.SDK_INT < 34) return@Function true
            val intent = android.content.Intent(
                "android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT",
            ).apply {
                data = android.net.Uri.parse("package:\${context.packageName}")
                addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                context.startActivity(intent)
                true
            } catch (_: Exception) {
                false
            }
        }

        // region Events`,
      );

      const callManagerFile = path.join(javaDir, "managers/CallManager.kt");
      // Foreground JS can report the same call before FCM arrives. Preserve that
      // native session, but retain FCM's rejection capability for a later background decline.
      replaceExactlyOnce(
        callManagerFile,
        `        val existingSession = CallStore.firstSession()
        if (existingSession != null) {
            CallKitTelecomLog.w(TAG) {
                "Cannot report incoming call - session already exists: \${existingSession.id}"
            }`,
        `        val existingSession = CallStore.firstSession()
        if (existingSession != null) {
            val metadata = event.metadata ?: emptyMap()
            val existingMetadata = existingSession.incomingCallEvent?.metadata ?: emptyMap()
            val generation = metadata["sessionGeneration"] as? String
            val bookingId = metadata["bookingId"] as? String
            if (!generation.isNullOrBlank() && !bookingId.isNullOrBlank() &&
                existingMetadata["sessionGeneration"] == generation &&
                existingMetadata["bookingId"] == bookingId &&
                metadata["nativeDeclineToken"] is String &&
                metadata["nativeDeclineUrl"] is String) {
                CallStore.update(existingSession.id) { current ->
                    val incoming = current.incomingCallEvent
                    if (incoming == null) current else current.copy(
                        incomingCallEvent = incoming.copy(metadata = (incoming.metadata ?: emptyMap()) + mapOf(
                            "nativeDeclineToken" to metadata["nativeDeclineToken"],
                            "nativeDeclineUrl" to metadata["nativeDeclineUrl"],
                        )),
                    )
                }
                return
            }
            CallKitTelecomLog.w(TAG) {
                "Cannot report incoming call - session already exists: \${existingSession.id}"
            }`,
      );
      // Keep rejection delivery independent of React/JS. Timeout and remote-ended
      // paths do not call this hook; an answered native call is no longer RINGING.
      replaceExactlyOnce(
        callManagerFile,
        `    fun endCall(id: UUID) {
        CallKitTelecomLog.d(TAG) { "Ending call - id: $id" }
        finishCall(id, emitEnded = true, reportedReason = null)
    }`,
        `    fun endCall(id: UUID) {
        CallKitTelecomLog.d(TAG) { "Ending call - id: $id" }
        val rejectingSession = CallStore.session(id)
        if (rejectingSession?.status == CallSessionStatus.RINGING) {
            PerfusionNativeDeclineReceiver.dispatch(context, rejectingSession.incomingCallEvent?.metadata)
        }
        finishCall(id, emitEnded = true, reportedReason = null)
    }`,
      );
      replaceExactlyOnce(
        callManagerFile,
        `                        CallKitTelecomLog.d(TAG) {
                            "Call onDisconnect - id: $id, cause: \${cause.code}"
                        }
                        finishCall(`,
        `                        CallKitTelecomLog.d(TAG) {
                            "Call onDisconnect - id: $id, cause: \${cause.code}"
                        }
                        if (cause.code == DisconnectCause.REJECTED) {
                            val rejectingSession = CallStore.session(id)
                            if (rejectingSession?.status == CallSessionStatus.RINGING) {
                                PerfusionNativeDeclineReceiver.dispatch(context, rejectingSession.incomingCallEvent?.metadata)
                            }
                        }
                        finishCall(`,
      );
      fs.writeFileSync(path.join(javaDir, "managers/PerfusionNativeDeclineReceiver.kt"), `package expo.modules.callkittelecom.managers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/** Short, explicit rejection delivery. Never sends an account cookie or logs the capability. */
class PerfusionNativeDeclineReceiver : BroadcastReceiver() {
    companion object {
        private val inFlight = ConcurrentHashMap.newKeySet<String>()

        fun dispatch(context: Context, metadata: Map<String, Any?>?) {
            val token = metadata?.get("nativeDeclineToken") as? String ?: return
            val endpoint = metadata?.get("nativeDeclineUrl") as? String ?: return
            try {
                context.sendBroadcast(Intent(context, PerfusionNativeDeclineReceiver::class.java)
                    .putExtra("token", token).putExtra("endpoint", endpoint))
            } catch (_: Exception) {
                android.util.Log.w("PerfusionNativeDecline", "Could not dispatch native decline")
            }
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        val token = intent.getStringExtra("token") ?: return
        if (token.length > 4096) return
        val endpoint = try {
            URL(intent.getStringExtra("endpoint") ?: return)
        } catch (_: Exception) { return }
        if (endpoint.protocol != "https" || endpoint.path != "/api/call/native-decline" ||
            endpoint.userInfo != null || endpoint.query != null || endpoint.ref != null) return
        if (!inFlight.add(token)) return
        val pending = goAsync()
        Thread({
            try {
                val body = JSONObject().put("token", token).toString().toByteArray(Charsets.UTF_8)
                // Keep work short enough for BroadcastReceiver's background execution window.
                for (attempt in 0..2) {
                    var connection: HttpURLConnection? = null
                    try {
                        connection = endpoint.openConnection() as HttpURLConnection
                        connection.requestMethod = "POST"
                        connection.instanceFollowRedirects = false
                        connection.connectTimeout = 1000
                        connection.readTimeout = 1000
                        connection.doOutput = true
                        connection.setRequestProperty("Content-Type", "application/json")
                        connection.setFixedLengthStreamingMode(body.size)
                        connection.outputStream.use { it.write(body) }
                        val status = connection.responseCode
                        if (status in 200..299 || status == 404 || status == 409) return@Thread
                        // Invalid, expired or unauthorized capabilities must never be retried.
                        if (status != 408 && status != 429 && status < 500) return@Thread
                    } catch (_: Exception) {
                        // Retry transient delivery failures without logging URLs or credentials.
                    } finally {
                        connection?.disconnect()
                    }
                    if (attempt < 2) Thread.sleep(if (attempt == 0) 250L else 750L)
                }
                android.util.Log.w("PerfusionNativeDecline", "Native decline delivery did not complete")
            } finally {
                inFlight.remove(token)
                pending.finish()
            }
        }, "PerfusionNativeDecline").start()
    }
}
`);
      replaceExactlyOnce(
        callManagerFile,
        `    /** Reports externally-ended call with explicit reason (\`onCallReportedEnded\` path). */`,
        `    /**
     * Ends only the native call matching the server-owned booking and generation.
     *
     * The generated Telecom UUID is deliberately resolved from the stored call session; a delayed
     * terminal push can never end a newer call for the same booking.
     */
    fun reportCallEndedIfMatches(bookingId: String, sessionGeneration: String): Boolean {
        if (bookingId.isBlank() || sessionGeneration.isBlank()) return false

        val matchingSession = CallStore.allSessions().firstOrNull { session ->
            val metadata = session.incomingCallEvent?.metadata ?: return@firstOrNull false
            metadata["bookingId"] == bookingId &&
                metadata["sessionGeneration"] == sessionGeneration
        } ?: return false

        reportCallEnded(matchingSession.id, CallEndedReason.REMOTE_ENDED)
        return true
    }

    /** Reports externally-ended call with explicit reason (\`onCallReportedEnded\` path). */`,
      );

      const messagingServiceFile = path.join(
        javaDir,
        "services/ExpoCallKitTelecomMessagingService.kt",
      );
      replaceExactlyOnce(
        messagingServiceFile,
        `        private val MESSAGE_TYPE_INCOMING_CALL = setOf("incomingCall", "incoming_call")
        private val KEYS_INCOMING_CALL = listOf("incomingCall", "incoming_call")
        private const val DEDUP_WINDOW_MS = 120_000L`,
        `        private val MESSAGE_TYPE_INCOMING_CALL = setOf("incomingCall", "incoming_call")
        private val KEYS_INCOMING_CALL = listOf("incomingCall", "incoming_call")
        private val MESSAGE_TYPE_CALL_ENDED = setOf("callEnded", "call_ended")
        private val KEYS_CALL_ENDED = listOf("callEnded", "call_ended")
        private const val DEDUP_WINDOW_MS = 120_000L`,
      );
      replaceExactlyOnce(
        messagingServiceFile,
        `        val data = message.data

        // Try to parse as an incoming call payload.`,
        `        val data = message.data

        // Terminal call-control messages are consumed here rather than delegated to Expo
        // Notifications, so they can clear Telecom even while the React Native process is stopped.
        if (data[KEY_MESSAGE_TYPE] in MESSAGE_TYPE_CALL_ENDED) {
            val terminalCall = parseCallEndedEvent(data)
            if (terminalCall == null) {
                Log.w(TAG, "Dropping malformed native call-ended push")
                return
            }
            Handler(Looper.getMainLooper()).post {
                processCallEnded(terminalCall.first, terminalCall.second)
            }
            return
        }

        // Try to parse as an incoming call payload.`,
      );
      replaceExactlyOnce(
        messagingServiceFile,
        `    private fun parseIncomingCallEvent(data: Map<String, String>): Map<String, Any?>? {`,
        `    private fun processCallEnded(bookingId: String, sessionGeneration: String) {
        try {
            CallManager.shared.initialize(applicationContext)
            if (CallManager.shared.reportCallEndedIfMatches(bookingId, sessionGeneration)) {
                Log.i(TAG, "Ended the matching native call session")
            } else {
                Log.d(TAG, "Ignoring stale or unmatched native call-ended push")
            }
        } catch (error: Throwable) {
            Log.e(TAG, "Failed to process native call-ended push", error)
        }
    }

    private fun parseCallEndedEvent(data: Map<String, String>): Pair<String, String>? {
        if (data[KEY_MESSAGE_TYPE] !in MESSAGE_TYPE_CALL_ENDED) return null
        val nestedPayload = KEYS_CALL_ENDED.firstNotNullOfOrNull { data[it] } ?: return null

        return try {
            val payload = JSONObject(nestedPayload)
            val bookingId = payload.opt("bookingId") as? String ?: return null
            val sessionGeneration = payload.opt("sessionGeneration") as? String ?: return null
            if (
                bookingId.isBlank() ||
                sessionGeneration.isBlank() ||
                bookingId.length > 128 ||
                sessionGeneration.length > 128
            ) {
                return null
            }
            bookingId to sessionGeneration
        } catch (error: Throwable) {
            Log.w(TAG, "Failed to parse native call-ended JSON payload", error)
            null
        }
    }

    private fun parseIncomingCallEvent(data: Map<String, String>): Map<String, Any?>? {`,
      );

      replaceExactlyOnce(
        path.join(javaDir, "managers/VoIPPushManager.kt"),
        `        FirebaseMessaging.getInstance()
            .token
            .addOnSuccessListener { newToken -> updateToken(newToken) }
            .addOnFailureListener { error ->
                Log.e(TAG, "Failed to get FCM token: \${error.message}", error)
            }`,
        `        try {
            FirebaseMessaging.getInstance()
                .token
                .addOnSuccessListener { newToken -> updateToken(newToken) }
                .addOnFailureListener { error ->
                    Log.e(TAG, "Failed to get FCM token: \${error.message}", error)
                }
        } catch (error: IllegalStateException) {
            Log.e(TAG, "FCM is not configured; incoming call push is unavailable", error)
        }`,
      );

      replaceExactlyOnce(
        path.join(javaDir, "ExpoCallKitTelecomModule.kt"),
        `            CallManager.shared.initialize(context)

            VoIPPushManager.register()`,
        `            try {
                CallManager.shared.initialize(context)
            } catch (error: Exception) {
                android.util.Log.e("ExpoCallKitTelecom", "Telecom initialization failed; native calls are unavailable", error)
                return@OnCreate
            }

            VoIPPushManager.register()`,
      );

      // CallStyle notifications normally play their channel sound only once.
      // Keep ringing while the incoming notification is active, including when JS is closed.
      replaceExactlyOnce(
        path.join(javaDir, "managers/CallNotificationManager.kt"),
        `                .setPriority(NotificationCompat.PRIORITY_MAX)
                .build()

        postNotification(ctx, callId, displayName, "incoming call")`,
        `                .setPriority(NotificationCompat.PRIORITY_MAX)
                .build()

        notification.flags = notification.flags or Notification.FLAG_INSISTENT

        postNotification(ctx, callId, displayName, "incoming call")`,
      );

      // The native incoming-call screen runs without JS when the app is closed.
      // Use the authenticated server's patient label instead of a generic subtitle.
      replaceExactlyOnce(
        path.join(javaDir, "IncomingCallActivity.kt"),
        `        bindCallerInfo(caller?.displayName, session.options.hasVideo)`,
        `        bindCallerInfo(
            caller?.displayName,
            session.incomingCallEvent?.metadata?.get("patientName") as? String,
            session.options.hasVideo,
        )`,
      );
      replaceExactlyOnce(
        path.join(javaDir, "IncomingCallActivity.kt"),
        `    private fun bindCallerInfo(displayName: String?, hasVideo: Boolean) {`,
        `    private fun bindCallerInfo(displayName: String?, patientName: String?, hasVideo: Boolean) {`,
      );
      replaceExactlyOnce(
        path.join(javaDir, "IncomingCallActivity.kt"),
        `        findViewById<TextView>(R.id.expo_callkit_telecom_subtitle).text =
            if (hasVideo) "Incoming video call" else "Incoming call"`,
        `        findViewById<TextView>(R.id.expo_callkit_telecom_subtitle).text =
            patientName?.takeIf { it.isNotBlank() }
                ?: if (hasVideo) "Incoming video call" else "Incoming call"`,
      );
      replaceExactlyOnce(
        path.join(javaDir, "managers/CallManager.kt"),
        `            event.caller.displayName,
            event.hasVideo,
        )

        val attributes =`,
        `            event.caller.displayName,
            event.hasVideo,
            event.metadata?.get("patientName") as? String,
        )

        val attributes =`,
      );
      replaceExactlyOnce(
        path.join(javaDir, "managers/CallNotificationManager.kt"),
        `    fun showIncomingCall(context: Context, callId: UUID, callerName: String?, hasVideo: Boolean) {`,
        `    fun showIncomingCall(context: Context, callId: UUID, callerName: String?, hasVideo: Boolean, patientName: String?) {`,
      );
      replaceExactlyOnce(
        path.join(javaDir, "managers/CallNotificationManager.kt"),
        `                    if (hasVideo) "Incoming video call" else "Incoming call",
                )
                .setStyle(`,
        `                    patientName?.takeIf { it.isNotBlank() }
                        ?: if (hasVideo) "Incoming video call" else "Incoming call",
                )
                .setStyle(`,
      );
      return config;
    },
  ]);