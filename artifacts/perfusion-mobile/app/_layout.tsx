import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { useFonts } from "@expo-google-fonts/inter/useFonts";
import { Sora_600SemiBold } from "@expo-google-fonts/sora/600SemiBold";
import { Sora_700Bold } from "@expo-google-fonts/sora/700Bold";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getListMissedCallsQueryKey,
  markMissedCallRead,
  setBaseUrl,
  setCookieGetter,
} from "@workspace/api-client-react";
import { Stack, router, usePathname, useNavigationContainerRef, type Href } from "expo-router";
import * as Notifications from "expo-notifications";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import React, { useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { BrandedLoading } from "@/components/BrandedLoading";
import { IncomingCallOverlay } from "@/components/IncomingCallOverlay";
import { InAppCallContainer } from "@/components/InAppCallContainer";
import { AppAlertHost } from "@/components/AppAlert";
import { navigationStartupState } from "@/lib/navigation-startup";
import { PersistentCallScreen } from "@/app/call/[bookingId]";
import { AppThemeProvider } from "@/contexts/AppThemeContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { BookingAttachmentUploadProvider } from "@/contexts/BookingAttachmentUploadContext";
import { CallProvider, useCall } from "@/contexts/CallContext";
import { useColors } from "@/hooks/useColors";
import { getBaseUrl, getStoredCookie } from "@/hooks/useApi";
import { getPushDeviceId } from "@/lib/push-device";
import { useIsInPiPMode } from "@/lib/stream-pip";
import { AppAlert } from "@/components/AppAlert";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { NetworkProvider } from "@/contexts/NetworkContext";
import { IOSLoginDiagnosticGate } from "@/components/IOSLoginDiagnosticGate";
import { iosLoginDiagnosticsEnabled, loginDiagnostic, recordRootNavigation } from "@/lib/ios-login-diagnostics";
import { navigationDiagnosticCategory, type NavigationDiagnosticReason } from "@/lib/ios-login-diagnostics.types";
import { IOSDiagnosticRedirect } from "@/components/IOSDiagnosticRedirect";

setBaseUrl(getBaseUrl());
setCookieGetter(Platform.OS === "web" ? null : getStoredCookie);
SplashScreen.setOptions({ duration: 220, fade: true });
SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});

function ThemedSystemChrome() {
  const colors = useColors();

  useEffect(() => {
    if (Platform.OS === "web") return;
    void SystemUI.setBackgroundColorAsync(colors.background).catch((error: unknown) => {
      console.warn("Could not update the native app background.", error);
    });
  }, [colors.background]);

  return (
    <StatusBar
      style="dark"
      backgroundColor={colors.background}
    />
  );
}

function ActiveCallHost() {
  const { activeCall, callMinimized, setCallMinimized } = useCall();
  const pathname = usePathname();
  const isInPiPMode = useIsInPiPMode();
  const [appState, setAppState] = useState(AppState.currentState);
  const hadSystemPiP = useRef(false);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!activeCall) {
      hadSystemPiP.current = false;
      return;
    }
    if (isInPiPMode) {
      hadSystemPiP.current = true;
    } else if (hadSystemPiP.current && appState === "active" && activeCall) {
      hadSystemPiP.current = false;
      const callPath = `/call/${encodeURIComponent(activeCall.bookingId)}`;
      if (pathname === callPath) setCallMinimized(false);
      else {
        router.push(`${callPath}?mode=${activeCall.mode || "video"}&generation=${encodeURIComponent(activeCall.generation || "")}` as never);
      }
    }
  }, [activeCall, appState, isInPiPMode, pathname, setCallMinimized]);

  if (!activeCall) return null;
  const mini = callMinimized && !isInPiPMode;
  return (
    <InAppCallContainer minimized={mini}>
      <View style={{
        flex: 1,
        overflow: "hidden",
        borderRadius: mini ? 16 : 0,
        borderWidth: mini ? 1 : 0,
        borderColor: "#FFFFFF",
        backgroundColor: "#20121B",
        elevation: mini ? 14 : 0,
      }}>
        <PersistentCallScreen
          key={`${activeCall.bookingId}:${activeCall.generation || ""}`}
          {...activeCall}
        />
        {mini && (
          <Pressable
            style={StyleSheet.absoluteFillObject}
            onPress={() => {
              router.push(`/call/${encodeURIComponent(activeCall.bookingId)}?mode=${activeCall.mode || "video"}&generation=${encodeURIComponent(activeCall.generation || "")}` as never);
            }}
            accessibilityRole="button"
            accessibilityLabel="Return to video call"
            testID="restore-in-app-call"
          />
        )}
      </View>
    </InAppCallContainer>
  );
}

function RootLayoutNav({ fontsReady }: { fontsReady: boolean }) {
  const { user, loading, callbackDevices, callbackDevicesLoading, callbackDevicesError } = useAuth();
  if (user) loginDiagnostic("root.auth.render");
  useEffect(() => {
    if (user) loginDiagnostic("root.auth.commit");
  }, [user]);
  const { activeCall } = useCall();
  const queryClient = useQueryClient();
  const currentInstallation = useQuery({
    queryKey: ["mobile-push-device-id"],
    queryFn: getPushDeviceId,
    enabled: !!user,
    staleTime: Infinity,
  });
  const colors = useColors();
  const pathname = usePathname();
  const diagnosticNavigationRef = useNavigationContainerRef();
  const diagnosticPreviousAccount = useRef(user?.id);
  const splashDismissed = useRef(false);
  const navigationReadyUserId = useRef<string | null>(null);
  const handledCallNotificationResponses = useRef(new Set<string>());
  const [pendingNotificationResponse, setPendingNotificationResponse] =
    useState<Notifications.NotificationResponse | null>(null);
  const [notificationTarget, setNotificationTarget] = useState<{
    href: string;
    recipientUserId: string;
  } | null>(null);

  const seekerNeedsCallbackDevice = Boolean(
    user &&
    user.role === "care_seeker" &&
    !user.needsVerification &&
    !user.needsProfile &&
    user.approvalStatus === "approved",
  );
  const waitingForCallbackDevice = Boolean(
    seekerNeedsCallbackDevice &&
    (callbackDevicesLoading || currentInstallation.isLoading),
  );
  const linkedCurrentInstallation = callbackDevices.some(
    (device) =>
      !!currentInstallation.data &&
      device.installationId === currentInstallation.data &&
      !!device.staffName?.trim(),
  );

  const publicPaths = [
    "/privacy-policy",
    "/login",
    "/register",
    "/set-password",
    "/verify-email",
    "/forgot-password",
  ];
  const isRecoveryFlow = pathname === "/forgot-password";
  const emailVerificationPending = Boolean(user?.needsVerification);
  const onboardingPaths = [
    ...publicPaths,
    "/complete-profile",
    "/account-status",
  ];
  const providerNeedsAgreement = Boolean(
    user?.role === "provider" &&
    !user.needsProfile &&
    user.approvalStatus === "approved" &&
    user.requiresAgreement,
  );
  let redirectHref: Href | null = null;
  if (!loading && !waitingForCallbackDevice && pathname !== "/privacy-policy") {
    if (!user && !publicPaths.includes(pathname)) {
      redirectHref = "/login";
    } else if (!isRecoveryFlow && emailVerificationPending) {
      // Keep the existing Back to sign in action usable. All other onboarding
      // and protected destinations must wait for server-confirmed verification.
      if (pathname !== "/verify-email" && pathname !== "/login") {
        redirectHref = "/verify-email";
      }
    } else if (
      !isRecoveryFlow &&
      user?.needsProfile &&
      pathname !== "/complete-profile"
    ) {
      redirectHref = "/complete-profile";
    } else if (
      !isRecoveryFlow &&
      user &&
      !user.needsProfile &&
      (user.approvalStatus === "pending" ||
        user.approvalStatus === "rejected") &&
      pathname !== "/account-status"
    ) {
      redirectHref = "/account-status";
    } else if (!isRecoveryFlow && providerNeedsAgreement && pathname !== "/agreement") {
      redirectHref = "/agreement";
    } else if (
      !isRecoveryFlow &&
      seekerNeedsCallbackDevice &&
      (!currentInstallation.data || !linkedCurrentInstallation || callbackDevicesError || currentInstallation.isError) &&
      pathname !== "/callback-device"
    ) {
      redirectHref = "/callback-device";
    } else if (
      !isRecoveryFlow &&
      user &&
      user.role !== "care_seeker" &&
      pathname === "/callback-device"
    ) {
      redirectHref = "/(tabs)";
    } else if (
      !isRecoveryFlow &&
      user &&
      (user.role === "admin" || user.approvalStatus === "approved") &&
      (Platform.OS !== "ios" || !user.needsProfile) &&
      (onboardingPaths.includes(pathname) || (pathname === "/agreement" && !providerNeedsAgreement))
    ) {
      redirectHref = "/(tabs)";
    }
  }
  if (
    !loading &&
    pathname !== "/privacy-policy" &&
    !waitingForCallbackDevice &&
    user &&
    !emailVerificationPending &&
    !user.needsProfile &&
    user.approvalStatus === "approved" &&
    !providerNeedsAgreement &&
    (user.role !== "care_seeker" || (linkedCurrentInstallation && !callbackDevicesError)) &&
    notificationTarget?.recipientUserId === user?.id &&
    notificationTarget.href &&
    pathname !== notificationTarget.href
  ) {
    redirectHref = notificationTarget.href as Href;
  }

  useEffect(() => {
    if (Platform.OS === "web") return;
    const handleResponse = (response: Notifications.NotificationResponse) => {
      setPendingNotificationResponse(response);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) handleResponse(response);
      })
      .catch(() => {});
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS === "web" || !pendingNotificationResponse || loading || !user) return;

    const response = pendingNotificationResponse;
    const responseId = response.notification.request.identifier;
    if (handledCallNotificationResponses.current.has(responseId)) {
      setPendingNotificationResponse(null);
      return;
    }

    const data = response.notification.request.content.data as Record<string, unknown>;
    const isMissedCall = data.type === "missed_call";
    if (data.type !== "callback_device_reminder" && !isMissedCall) {
      handledCallNotificationResponses.current.add(responseId);
      setPendingNotificationResponse(null);
      return;
    }

    const recipientUserId = typeof data.recipientUserId === "string" ? data.recipientUserId : undefined;
    const installationId = typeof data.installationId === "string" ? data.installationId : undefined;
    const needsInstallationCheck = !!installationId || (isMissedCall && user.role === "care_seeker");
    if (needsInstallationCheck && currentInstallation.isLoading) return;

    const bookingId = typeof data.bookingId === "string"
      ? data.bookingId
      : typeof data.booking_id === "string"
        ? data.booking_id
        : "";
    const sessionGeneration = typeof data.sessionGeneration === "string"
      ? data.sessionGeneration
      : "";
    const identityMatches =
      (!recipientUserId || recipientUserId === user.id) &&
      (!needsInstallationCheck ||
        (typeof currentInstallation.data === "string" &&
          !!installationId &&
          currentInstallation.data === installationId));
    const missedCallIdentityValid =
      !isMissedCall ||
      (recipientUserId === user.id &&
        !!sessionGeneration &&
        (user.role !== "care_seeker" || !!installationId));

    if (
      !bookingId ||
      !identityMatches ||
      !missedCallIdentityValid ||
      (data.type === "callback_device_reminder" && user.role !== "care_seeker")
    ) {
      handledCallNotificationResponses.current.add(responseId);
      if (isMissedCall) {
        AppAlert.alert(
          "Missed call not available",
          "This notification belongs to a different account or device.",
        );
      }
      setPendingNotificationResponse(null);
      void Notifications.clearLastNotificationResponseAsync().catch(() => {});
      return;
    }

    if (isMissedCall) {
      handledCallNotificationResponses.current.add(responseId);
      const missedCallsQueryKey = getListMissedCallsQueryKey(
        installationId ? { installationId } : undefined,
      );
      void markMissedCallRead(
        sessionGeneration,
        installationId ? { installationId } : {},
      ).then((result) => {
        if (!result.success) throw new Error("The missed call could not be marked as read.");
        setNotificationTarget({
          href: `/case-file/${encodeURIComponent(bookingId)}`,
          recipientUserId: user.id,
        });
      }).catch((error) => {
        handledCallNotificationResponses.current.delete(responseId);
        console.warn("Could not mark missed call as read", error);
        AppAlert.alert(
          "Couldn't open missed call",
          "This call could not be verified for the current account or installation.",
        );
      }).finally(() => {
        setPendingNotificationResponse(null);
        void Notifications.clearLastNotificationResponseAsync().catch(() => {});
        void queryClient.invalidateQueries({ queryKey: missedCallsQueryKey });
      });
      return;
    }
    handledCallNotificationResponses.current.add(responseId);
    setNotificationTarget({
      href: `/case-file/${encodeURIComponent(bookingId)}`,
      recipientUserId: user.id,
    });
    setPendingNotificationResponse(null);
    void Notifications.clearLastNotificationResponseAsync().catch(() => {});
  }, [
    currentInstallation.data,
    currentInstallation.isLoading,
    loading,
    pendingNotificationResponse,
    queryClient,
    user,
  ]);

  useEffect(() => {
    if (
      notificationTarget &&
      (notificationTarget.recipientUserId !== user?.id ||
        (pathname === notificationTarget.href && !redirectHref))
    ) {
      setNotificationTarget(null);
    }
  }, [notificationTarget, user?.id, pathname, redirectHref]);
  const startup = navigationStartupState(
    user?.id ?? null,
    navigationReadyUserId.current,
    loading,
    waitingForCallbackDevice,
  );
  navigationReadyUserId.current = startup.readyUserId;
  const showingWelcome = startup.showWelcome;
  if (iosLoginDiagnosticsEnabled) {
    try {
      const destination = navigationDiagnosticCategory(redirectHref);
      const gateReason: NavigationDiagnosticReason = !redirectHref ? "none"
        : destination === "login" && !user ? "unauthenticated"
        : destination === "tabs" ? "authenticated-tabs"
        : destination === "verification" || destination === "profile" ||
          destination === "agreement" || destination === "callback-device" ? destination
        : "other";
      recordRootNavigation({
        currentRoute: navigationDiagnosticCategory(pathname), destination, gateReason,
        showingWelcome, accountIdentityChanged: diagnosticPreviousAccount.current !== user?.id,
      }, diagnosticNavigationRef.current?.getRootState()?.routes.find((route) => route.name === "(tabs)")?.key);
      diagnosticPreviousAccount.current = user?.id;
    } catch { /* Observing navigation must never affect the root render. */ }
  }
  const canDismissSplash = fontsReady && (showingWelcome || redirectHref === null);

  useEffect(() => {
    if (!canDismissSplash || splashDismissed.current) return;
    splashDismissed.current = true;
    void SplashScreen.hideAsync();
  }, [canDismissSplash]);

  if (showingWelcome) {
    if (user) loginDiagnostic("root.welcome.render");
    return <BrandedLoading />;
  }
  if (user && redirectHref) loginDiagnostic("root.redirect.render");

  return (
    <>
      <Stack
        screenOptions={{
          headerBackTitle: "Back",
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerTitleStyle: { color: colors.foreground },
        }}
      >
        <Stack.Screen name="agreement" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="privacy-policy" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="login"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="register"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="set-password"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="forgot-password"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="verify-email"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="complete-profile"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="account-status"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="callback-device"
          options={{ title: "Callback Devices", gestureEnabled: linkedCurrentInstallation }}
        />
        <Stack.Screen
          name="help-support"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="booking/[id]"
          options={{ title: "Booking Details" }}
        />
        <Stack.Screen
          name="case-file/[bookingId]"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="patients/index"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="patients/[patientId]"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="new-consultation"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="call/[bookingId]"
          options={{ headerShown: false, gestureEnabled: false }}
        />
      </Stack>
      {redirectHref && <IOSDiagnosticRedirect href={redirectHref} />}
      {user && <IncomingCallOverlay />}
      {user && <ActiveCallHost />}
    </>
  );
}

function NormalRootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Sora_600SemiBold,
    Sora_700Bold,
  });

  const fontsReady = fontsLoaded || !!fontError;
  if (!fontsReady) return null;

  return (
    <AppThemeProvider>
      <SafeAreaProvider>
        <ThemedSystemChrome />
        <ErrorBoundary>
          <QueryClientProvider client={queryClient}>
            <NetworkProvider>
              <GestureHandlerRootView style={{ flex: 1 }}>
                <KeyboardProvider>
                  <AuthProvider>
                    <BookingAttachmentUploadProvider>
                      <CallProvider>
                        <RootLayoutNav fontsReady={fontsReady} />
                        <NetworkStatusBanner />
                        <AppAlertHost />
                      </CallProvider>
                    </BookingAttachmentUploadProvider>
                  </AuthProvider>
                </KeyboardProvider>
              </GestureHandlerRootView>
            </NetworkProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </SafeAreaProvider>
    </AppThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <IOSLoginDiagnosticGate>
      <NormalRootLayout />
    </IOSLoginDiagnosticGate>
  );
}
