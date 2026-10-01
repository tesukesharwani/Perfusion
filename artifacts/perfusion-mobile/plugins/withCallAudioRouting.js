const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

function replaceExactlyOnce(file, original, replacement) {
  const source = fs.readFileSync(file, "utf8");
  if (source.includes(replacement)) return;
  if (!source.includes(original) || source.indexOf(original) !== source.lastIndexOf(original)) {
    throw new Error(`Call audio ownership patch needs review: expected code not found exactly once in ${file}`);
  }
  fs.writeFileSync(file, source.replace(original, replacement));
}

function streamPackageRoot(projectRoot) {
  return path.dirname(require.resolve("@stream-io/video-react-native-sdk/package.json", {
    paths: [projectRoot],
  }));
}

function callKitPackageRoot(projectRoot) {
  return path.dirname(require.resolve("expo-callkit-telecom/app.plugin.js", {
    paths: [projectRoot],
  }));
}

function patchAndroid(projectRoot) {
  const streamRoot = streamPackageRoot(projectRoot);
  const streamModuleFile = path.join(
    streamRoot,
    "android/src/main/java/com/streamvideo/reactnative/callmanager/StreamInCallManagerModule.kt",
  );
  replaceExactlyOnce(
    streamModuleFile,
    `    @ReactMethod
    fun setTelecomManagedMode(enabled: Boolean) {
        AudioDeviceManager.runInAudioThread {
            if (audioManagerActivated) {
                Log.e(TAG, "setTelecomManagedMode(): AudioManager is already activated and so telecom-managed mode cannot be changed")
                return@runInAudioThread
            }
            Log.d(TAG, "setTelecomManagedMode(): $enabled")
            mAudioDeviceManager.telecomManagedMode = enabled
        }
    }`,
    `    @ReactMethod
    fun setTelecomManagedMode(enabled: Boolean) {
        AudioDeviceManager.runInAudioThread {
            if (audioManagerActivated) {
                Log.e(TAG, "setTelecomManagedMode(): AudioManager is already activated and so telecom-managed mode cannot be changed")
                return@runInAudioThread
            }
            Log.d(TAG, "setTelecomManagedMode(): $enabled")
            mAudioDeviceManager.telecomManagedMode = enabled
        }
    }

    /** Keeps Stream from changing audio owned by an active Expo Telecom call. */
    @ReactMethod
    fun setExternalAudioSessionManaged(enabled: Boolean, promise: Promise) {
        AudioDeviceManager.runInAudioThread {
            if (audioManagerActivated && mAudioDeviceManager.externalAudioSessionManagedMode != enabled) {
                promise.reject(
                    "AUDIO_SESSION_ACTIVE",
                    "Stream is active; wait for its audio teardown before changing audio ownership.",
                )
                return@runInAudioThread
            }
            mAudioDeviceManager.externalAudioSessionManagedMode = enabled
            promise.resolve(enabled)
        }
    }`,
  );

  const streamAudioManagerFile = path.join(
    streamRoot,
    "android/src/main/java/com/streamvideo/reactnative/audio/AudioDeviceManager.kt",
  );
  replaceExactlyOnce(
    streamAudioManagerFile,
    `    var telecomManagedMode: Boolean = false`,
    `    private var sdkTelecomManagedMode: Boolean = false
    var externalAudioSessionManagedMode: Boolean = false
    var telecomManagedMode: Boolean
        get() = sdkTelecomManagedMode || externalAudioSessionManagedMode
        set(value) { sdkTelecomManagedMode = value }`,
  );

  const callKitAudioManagerFile = path.join(
    callKitPackageRoot(projectRoot),
    "android/src/main/java/expo/modules/callkittelecom/managers/CallAudioManager.kt",
  );
  replaceExactlyOnce(
    callKitAudioManagerFile,
    `    /**
     * Selects the best non-speaker endpoint matching iOS priority: Bluetooth > Wired Headset >
     * Earpiece (audio) / Speaker (video).
     */`,
    `    /**
     * Selects the best non-speaker endpoint for either call type:
     * Bluetooth > Wired Headset > Earpiece.
     */`,
  );
  replaceExactlyOnce(
    callKitAudioManagerFile,
    `        return if (configuredForVideo) {
            available.firstOrNull { it.type == CallEndpointCompat.TYPE_SPEAKER }
        } else {
            available.firstOrNull { it.type == CallEndpointCompat.TYPE_EARPIECE }
        }`,
    `        return available.firstOrNull { it.type == CallEndpointCompat.TYPE_EARPIECE }`,
  );
}

function patchIos(projectRoot) {
  const streamRoot = streamPackageRoot(projectRoot);
  const streamSwiftFile = path.join(streamRoot, "ios/StreamInCallManager.swift");
  replaceExactlyOnce(
    streamSwiftFile,
    `    private var audioManagerActivated = false`,
    `    private var audioManagerActivated = false
    private var externalAudioSessionManaged = false`,
  );
  replaceExactlyOnce(
    streamSwiftFile,
    `    /// Runtime KVC lookup of \`CallingxSessionOwnership.callingxOwnsSession\`.
    /// \`@stream-io/react-native-callingx\` is an optional peer dep, so a direct
    /// Swift \`import\` is not safe
    private static func callingxOwnsSession() -> Bool {
        guard let cls = NSClassFromString("Callingx.CallingxSessionOwnership") else {
            return false
        }
        return ((cls as AnyObject).value(forKey: "callingxOwnsSession") as? Bool) ?? false
    }`,
    `    private func ownsAudioSession() -> Bool {
        externalAudioSessionManaged || Self.callingxOwnsSession()
    }

    /// Runtime KVC lookup of \`CallingxSessionOwnership.callingxOwnsSession\`.
    /// \`@stream-io/react-native-callingx\` is an optional peer dep, so a direct
    /// Swift \`import\` is not safe
    private static func callingxOwnsSession() -> Bool {
        guard let cls = NSClassFromString("Callingx.CallingxSessionOwnership") else {
            return false
        }
        return ((cls as AnyObject).value(forKey: "callingxOwnsSession") as? Bool) ?? false
    }`,
  );
  replaceExactlyOnce(
    streamSwiftFile,
    `    @objc
    func start() {
        setup()`,
    `    @objc(setExternalAudioSessionManaged:resolver:rejecter:)
    func setExternalAudioSessionManaged(
        enabled: Bool,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        audioSessionQueue.async { [self] in
            if audioManagerActivated && externalAudioSessionManaged != enabled {
                reject(
                    "AUDIO_SESSION_ACTIVE",
                    "Stream is active; wait for its audio teardown before changing audio ownership.",
                    nil
                )
                return
            }
            externalAudioSessionManaged = enabled
            resolve(enabled)
        }
    }

    @objc
    func start() {
        setup()`,
  );
  replaceExactlyOnce(
    streamSwiftFile,
    `        audioSessionQueue.async { [self] in
            let adm = getAudioDeviceModule()`,
    `        audioSessionQueue.async { [self] in
            if ownsAudioSession() {
                log("setup: external call owner manages the audio session, skipping")
                return
            }
            let adm = getAudioDeviceModule()`,
  );
  replaceExactlyOnce(
    streamSwiftFile,
    `        if Self.callingxOwnsSession() {
            log("engineWillEnable: callingx owns the session, skipping")`,
    `        if ownsAudioSession() {
            log("engineWillEnable: callingx owns the session, skipping")`,
  );
  replaceExactlyOnce(
    streamSwiftFile,
    `    private func applyConfigForEngineDisable() {
        if Self.callingxOwnsSession() {
            return`,
    `    private func applyConfigForEngineDisable() {
        if ownsAudioSession() {
            return`,
  );
  replaceExactlyOnce(
    streamSwiftFile,
    `    private func clearOutputRouting() {
        if Self.callingxOwnsSession() {
            return`,
    `    private func clearOutputRouting() {
        if ownsAudioSession() {
            return`,
  );
  replaceExactlyOnce(
    streamSwiftFile,
    `                  !Self.callingxOwnsSession() else { return }`,
    `                  !self.ownsAudioSession() else { return }`,
  );

  const streamBridgeFile = path.join(streamRoot, "ios/StreamInCallManager.m");
  replaceExactlyOnce(
    streamBridgeFile,
    `RCT_EXTERN_METHOD(setAudioRole:(NSString *)audioRole)`,
    `RCT_EXTERN_METHOD(setExternalAudioSessionManaged:(BOOL)enabled
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(setAudioRole:(NSString *)audioRole)`,
  );

  const callKitAudioManagerFile = path.join(
    callKitPackageRoot(projectRoot),
    "ios/Managers/AudioManager.swift",
  );
  replaceExactlyOnce(
    callKitAudioManagerFile,
    `      } else {
        try rtcSession.overrideOutputAudioPort(.none)
      }
      Log.audio.debug("Audio port override set to \\(enabled ? "speaker" : "none")")`,
    `      } else {
        // Video preparation includes .defaultToSpeaker; remove only that option so
        // clearing the override can route to the receiver or an attached headset.
        // Change only the active category options rather than applying a fresh RTC
        // configuration, which could reset sample rate or I/O channel preferences.
        let audioSession = AVAudioSession.sharedInstance()
        try audioSession.setCategory(
          audioSession.category,
          mode: audioSession.mode == .videoChat ? .voiceChat : audioSession.mode,
          options: audioSession.categoryOptions.subtracting(.defaultToSpeaker)
        )
        try rtcSession.overrideOutputAudioPort(.none)
      }
      Log.audio.debug("Audio port override set to \\(enabled ? "speaker" : "none")")`,
  );
}

module.exports = (config) => {
  config = withDangerousMod(config, [
    "android",
    (modConfig) => {
      patchAndroid(modConfig.modRequest.projectRoot);
      return modConfig;
    },
  ]);

  return withDangerousMod(config, [
    "ios",
    (modConfig) => {
      patchIos(modConfig.modRequest.projectRoot);
      return modConfig;
    },
  ]);
};