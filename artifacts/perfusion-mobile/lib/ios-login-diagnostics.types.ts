// Progress markers remain fixed; error details use the iOS-only bounded sanitizer.
export type NavigationDiagnosticCategory = "login" | "tabs" | "verification" | "profile" | "agreement" | "callback-device" | "other";
export type NavigationDiagnosticReason = "unauthenticated" | "verification" | "profile" | "agreement" | "callback-device" | "authenticated-tabs" | "other" | "none";
export interface NavigationDiagnosticContext {
  currentRoute: NavigationDiagnosticCategory;
  destination: NavigationDiagnosticCategory;
  gateReason: NavigationDiagnosticReason;
  showingWelcome: boolean;
  accountIdentityChanged: boolean;
}

/** Only fixed route categories may enter the navigation diagnostic log. */
export function navigationDiagnosticCategory(href: unknown): NavigationDiagnosticCategory {
  switch (href) {
    case "/login": return "login";
    case "/": case "/(tabs)": return "tabs";
    case "/verify-email": return "verification";
    case "/complete-profile": return "profile";
    case "/agreement": return "agreement";
    case "/callback-device": return "callback-device";
    default: return "other";
  }
}

export interface LoginDiagnosticSwitches {
  keepAliveOnFatal: boolean;
  skipCallsInitialize: boolean;
  skipCallsImport: boolean;
  skipPushPermissionRequest: boolean;
  skipInstallationRead: boolean;
  skipIncomingCallRingtonePlayer: boolean;
  skipTabBarBlur: boolean;
}

export type LoginDiagnosticSwitch = keyof LoginDiagnosticSwitches;

export const defaultLoginDiagnosticSwitches: LoginDiagnosticSwitches = {
  keepAliveOnFatal: false,
  skipCallsInitialize: false,
  skipCallsImport: false,
  skipPushPermissionRequest: false,
  skipInstallationRead: false,
  skipIncomingCallRingtonePlayer: false,
  skipTabBarBlur: false,
};

export const diagnosticStages = [
  "capture.started",
  "login.submit", "login.request", "login.response", "login.json.begin",
  "login.json.end", "login.json.failed", "login.rejected", "login.failed", "login.return",
  "google.exchange.response", "google.exchange.json.begin", "google.exchange.json.end",
  "session.response.begin", "session.response.end", "session.response.failed",
  "session.secure.begin", "session.secure.end", "session.secure.failed",
  "auth.apply.begin", "auth.normalize.begin", "auth.normalize.end", "auth.apply.end",
  "auth.apply.failed", "auth.publish.begin", "auth.publish.return",
  "auth.callback.begin", "auth.callback.end", "auth.callback.failed",
  "cache.cancel.begin", "cache.cancel.return", "cache.cancel.settled",
  "cache.cancel.rejected", "cache.cancel.threw", "cache.clear.begin",
  "cache.clear.return", "cache.clear.threw",
  "route.begin", "route.return", "route.failed", "root.auth.render",
  "root.auth.commit", "root.redirect.render", "root.welcome.render",
  "tabs.render", "tabs.commit",
  "installation.begin", "installation.read.begin", "installation.read.end",
  "installation.write.begin", "installation.write.end", "installation.end",
  "installation.failed",
  "installation.read.failed",
  "push.begin", "push.permissions.begin", "push.permissions.end",
  "push.permission.request", "push.permission.return", "push.permission.denied",
  "push.token.begin", "push.token.end", "push.register.begin", "push.register.end",
  "push.failed",
  "push.permissions.failed", "push.permission.failed",
  "calls.effect", "calls.module.begin", "calls.module.ready", "calls.module.failed",
  "calls.import.begin", "calls.import.fulfilled", "calls.import.rejected",
  "calls.listener.token.begin", "calls.listener.token.end",
  "calls.listener.answer.begin", "calls.listener.answer.end",
  "calls.listener.end.begin", "calls.listener.end.end",
  "calls.voip.register.begin", "calls.voip.register.end",
  "calls.voip.token.begin", "calls.voip.token.end",
  "calls.reconcile.session.begin", "calls.reconcile.session.end",
  "calls.reconcile.session.failed",
  "calls.active.module.begin", "calls.active.module.end",
  "calls.active.session.begin", "calls.active.session.end", "calls.active.session.failed",
  "calls.initialize.continuation.begin", "calls.initialize.continuation.end",
  "calls.initialize.begin", "calls.initialize.unavailable", "calls.listeners.begin",
  "calls.listeners.end", "calls.push.begin", "calls.push.return",
  "calls.initialize.return", "calls.initialize.resolved", "calls.initialize.failed",
  "dashboard.render", "dashboard.commit", "dashboard.query.begin",
  "dashboard.query.response", "dashboard.query.failed",
  "dashboard.process.begin", "dashboard.process.end",
  "dashboard.data.begin", "dashboard.data.end",
  "dashboard.summary.begin", "dashboard.summary.end",
  "missed.installation.begin", "missed.installation.end", "missed.query.begin",
  "missed.query.end", "missed.query.failed",
  "calls.initialize.skipped", "calls.import.skipped",
  "push.permission.skipped", "installation.read.skipped",
  "calls.module.unavailable",
  "calls.ringtone.skipped", "tabs.blur.skipped",
] as const;

export type DiagnosticStage = typeof diagnosticStages[number];
