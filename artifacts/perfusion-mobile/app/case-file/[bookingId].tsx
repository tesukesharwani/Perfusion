import { Feather } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import type { Href } from "expo-router";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { VideoView, useVideoPlayer } from "expo-video";
import { File as ExpoFile, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getGetCaseFileQueryKey, useGetCaseFile } from "@workspace/api-client-react";

import { AppAlert } from "@/components/AppAlert";
import { useAuth } from "@/contexts/AuthContext";
import { useBookingAttachmentUploads, type ChatAttachmentUploadItem } from "@/contexts/BookingAttachmentUploadContext";
import { useAdaptivePollInterval } from "@/hooks/useAdaptivePollInterval";
import { useScreenActive } from "@/hooks/useScreenActive";
import { draftAfterSend } from "@/lib/chat-draft";
import { ringConsultation } from "@/lib/consultation-call";
import { apiFetch } from "@/hooks/useApi";
import { useColors } from "@/hooks/useColors";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import {
  CaseFileAttachmentPreview,
  CaseFileMediaViewer,
  isCaseFileMediaAttachment,
} from "@/components/CaseFileMedia";
import { SkeletonBlock, StateCard } from "@/components/SharedStates";
import { BRAND_GRADIENT, designTokens } from "@/constants/designTokens";
import { cardShadow } from "@/constants/nativeShadows";
import {
  type AttachmentCategory,
  type AttachmentDraft,
  type AttachmentSource,
  pickCaseFileAttachment,
  submitCaseFileAdvisory,
  isVideoDraft,
} from "@/lib/case-file-attachments";
import {
  Advisory,
  CaseFileAggregate,
  CaseFileCallbackDevice,
  CaseFileMessage,
  Vital,
  isSeekerRole,
  statusPresentation,
} from "@/lib/mobile-models";

type SeekerStaffDevice = {
  id: string;
  staffName: string | null;
  deviceName: string;
  installationId: string | null;
};

type ChatTimelineMessage = CaseFileMessage & { upload?: ChatAttachmentUploadItem };

const CATEGORY_LABELS: { label: string; value: AttachmentCategory }[] = [
  { label: "Lab", value: "lab" },
  { label: "Radiology", value: "radiology" },
  { label: "Treatment Chart", value: "treatment_chart" },
  { label: "General", value: "general" },
];

async function requestJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await apiFetch(path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || body.error || "Request failed");
  }
  return response.json();
}

function getComorbidityEntries(value: string | null | undefined): string[] {
  return (value || "")
    .split(/\r\n|\n|\r|[,;]\s*/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export default function CaseFileScreen() {
  const { bookingId, focus, history, patientId, hospitalAccountId } = useLocalSearchParams<{ bookingId: string; focus?: string; history?: string; patientId?: string; hospitalAccountId?: string }>();
  const historyMode = history === "1";
  const historyReturnPath = patientId
    ? `/patients/${encodeURIComponent(patientId)}${hospitalAccountId ? `?hospitalAccountId=${encodeURIComponent(hospitalAccountId)}` : ""}`
    : "/patients";
  const returnToPatientHistory = () => router.replace(historyReturnPath as Href);
  const palette = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const bookingAttachmentUploads = useBookingAttachmentUploads();
  const queryClient = useQueryClient();
  const screenActive = useScreenActive();
  const sendInFlight = useRef(false);
  const attachmentInFlight = useRef(false);
  const seeker = isSeekerRole(user?.role);
  const [message, setMessage] = useState("");
  const [sheet, setSheet] = useState<"summary" | "profile" | "vitals" | "add-vitals" | "advisory" | "trail" | "source" | "attach" | null>(
    focus === "summary" ? "summary" : focus === "advisory" ? (seeker ? "trail" : "advisory") : null,
  );
  const [attachment, setAttachment] = useState<AttachmentDraft | null>(null);
  const [attachmentCategory, setAttachmentCategory] = useState<AttachmentCategory | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const attachmentScope = `${user?.id ?? ""}\0${bookingId}`;
  const attachmentScopeRef = useRef(attachmentScope);
  attachmentScopeRef.current = attachmentScope;
  useEffect(() => {
    setAttachment(null);
    setAttachmentCategory(null);
    setAttachmentError(null);
    setSheet((current) => current === "source" || current === "attach" ? null : current);
  }, [attachmentScope]);
  // Review closes when queued, not after network completion.
  const uploading = false;
  const [openingAttachmentId, setOpeningAttachmentId] = useState<string | null>(null);
  const [viewerAttachment, setViewerAttachment] = useState<NonNullable<CaseFileMessage["attachment"]> | null>(null);
  const [startingCall, setStartingCall] = useState<"voice" | "video" | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [callbackPickerOpen, setCallbackPickerOpen] = useState(false);
  const callbackDevices = useQuery<SeekerStaffDevice[]>({
    queryKey: ["mobile-callback-devices"],
    enabled: seeker && !historyMode,
    queryFn: async () => {
      const result = await requestJson("/api/profile/callback-devices");
      if (!Array.isArray(result)) throw new Error("Callback device directory is invalid.");
      return result;
    },
  });
  const callbackDeviceMutation = useMutation({
    mutationFn: (deviceId: string) => requestJson<CaseFileCallbackDevice>(`/api/bookings/${encodeURIComponent(bookingId)}/callback-device`, {
      method: "PUT",
      body: JSON.stringify({ deviceId }),
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetCaseFileQueryKey(bookingId) }),
        queryClient.invalidateQueries({ queryKey: ["booking", bookingId] }),
        queryClient.invalidateQueries({ queryKey: ["bookings"] }),
        queryClient.invalidateQueries({ queryKey: ["consultations"] }),
        queryClient.invalidateQueries({ queryKey: ["mobile-callback-device-reminders"] }),
      ]);
      setCallbackPickerOpen(false);
    },
  });

  const startCall = async (callType: "voice" | "video") => {
    if (startingCall) return;
    setStartingCall(callType);
    setCallError(null);
    try {
      const result = await ringConsultation({
        bookingId, callerId: user?.id,
        appointmentSlot: aggregate.data?.booking.appointmentSlot,
        status: aggregate.data?.booking.status,
        eligible: callType === "voice" ? aggregate.data?.capabilities.callsEnabled : aggregate.data?.capabilities.videoEnabled,
      }, callType);
      router.push(`/call/${bookingId}?mode=${callType}&generation=${result.session.sessionGeneration}`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Could not start the call.";
      setCallError(reason);
      if (Platform.OS !== "web") AppAlert.alert("Cannot start call", reason);
    } finally {
      setStartingCall(null);
    }
  };

  const chooseAttachment = async (source: AttachmentSource) => {
    const selectionScope = attachmentScope;
    if (selectionScope !== attachmentScopeRef.current) return;
    setSheet(null);
    setAttachmentError(null);
    try {
      // Native image/document pickers must wait until the presenting sheet has dismissed.
      // On web, retain the click gesture so the browser permits the file chooser.
      if (Platform.OS !== "web") await new Promise((resolve) => setTimeout(resolve, 350));
      if (selectionScope !== attachmentScopeRef.current) return;
      const picked = await pickCaseFileAttachment(source);
      if (selectionScope !== attachmentScopeRef.current) return;
      if (!picked) return;
      setAttachment(picked);
      setAttachmentCategory(null);
      setSheet("attach");
    } catch (error) {
      if (selectionScope !== attachmentScopeRef.current) return;
      const message = error instanceof Error ? error.message : "Could not open the file picker.";
      setAttachmentError(message);
      setSheet("source");
      if (Platform.OS !== "web" && message.includes("device settings")) {
        AppAlert.alert("Permission needed", message, [
          { text: "Not now", style: "cancel" },
          { text: "Open Settings", onPress: () => void Linking.openSettings() },
        ]);
      }
    }
  };

  const openCaseFileAttachment = async (attachmentId: string, disposition: "inline" | "attachment", filename?: string | null) => {
    if (openingAttachmentId) return;
    setOpeningAttachmentId(attachmentId);
    try {
      const { url } = await requestJson<{ url: string }>(
        `/api/bookings/${encodeURIComponent(bookingId)}/case-file/attachments/${encodeURIComponent(attachmentId)}/signed-url?disposition=${disposition}`,
      );
      if (disposition === "attachment" && Platform.OS !== "web" && await Sharing.isAvailableAsync()) {
        const safeName = (filename || `case-file-${attachmentId}`).replace(/[^a-zA-Z0-9._-]/g, "_");
        const local = await ExpoFile.downloadFileAsync(url, new ExpoFile(Paths.cache, `${Date.now()}-${safeName}`));
        await Sharing.shareAsync(local.uri, { dialogTitle: "Save or share original attachment" });
      } else {
        await Linking.openURL(url);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "The file could not be opened.";
      AppAlert.alert(disposition === "inline" ? "Could not open file" : "Could not download file", reason);
    } finally {
      setOpeningAttachmentId(null);
    }
  };

  const sendAttachment = () => {
    if (!attachment || (seeker && !attachmentCategory) || attachmentInFlight.current) return;
    if (historyMode || aggregate.data?.capabilities.readOnly || !aggregate.data?.capabilities.canAttach) return;
    attachmentInFlight.current = true;
    try {
      const accepted = bookingAttachmentUploads.enqueueChat({
        bookingId, file: attachment, category: seeker ? attachmentCategory! : "uncategorized",
      }, sortedMessages.filter((item) => !item.upload).map((item) => item.id));
      if (!accepted) return;
      setSheet(null);
      setAttachment(null);
      setAttachmentCategory(null);
      setAttachmentError(null);
    } finally {
      attachmentInFlight.current = false;
    }
  };

  const caseFilePollInterval = useAdaptivePollInterval(15_000, !!bookingId && screenActive);

  const aggregate = useGetCaseFile<CaseFileAggregate>(bookingId, {
    query: {
      queryKey: getGetCaseFileQueryKey(bookingId),
      enabled: !!bookingId && screenActive,
      refetchInterval: caseFilePollInterval,
      select: (record) => historyMode ? {
        ...record,
        capabilities: {
          ...record.capabilities,
          canMessage: false,
          canAttach: false,
          canAddVitals: false,
          canComposeAdvisory: false,
          canToggleFollowUp: false,
          canManageCallbackDevice: false,
          callsEnabled: false,
          videoEnabled: false,
          readOnly: true,
        },
      } : record,
    },
  });
  const messages = useQuery<{ messages: CaseFileMessage[]; nextCursor?: string | null }>({
    queryKey: ["case-file-messages", bookingId],
    queryFn: () => requestJson(`/api/bookings/${bookingId}/case-file/messages?limit=100`),
    enabled: !!bookingId && screenActive,
    refetchInterval: caseFilePollInterval,
  });
  const vitals = useQuery<Vital[]>({
    queryKey: ["case-file-vitals", bookingId],
    queryFn: () => requestJson(`/api/bookings/${bookingId}/case-file/vitals`),
    enabled: !!bookingId && screenActive,
    refetchInterval: caseFilePollInterval,
  });
  const advisories = useQuery<Advisory[]>({
    queryKey: ["case-file-advisories", bookingId],
    queryFn: () => requestJson(`/api/bookings/${bookingId}/case-file/advisories`),
    enabled: !!bookingId && screenActive,
    refetchInterval: caseFilePollInterval,
  });

  const sendMessage = useMutation({
    mutationFn: (draft: string) => requestJson(`/api/bookings/${bookingId}/case-file/messages`, {
      method: "POST",
      body: JSON.stringify({ body: draft.trim() }),
    }),
    onSuccess: (_result, draft) => {
      // Do not erase text entered while the previous message was being sent.
      setMessage((current) => draftAfterSend(current, draft));
      queryClient.invalidateQueries({ queryKey: ["case-file-messages", bookingId] });
    },
    onError: (error) => {
      AppAlert.alert("Could not send message", error instanceof Error ? error.message : "Please try again.");
    },
    onSettled: () => { sendInFlight.current = false; },
  });

  const booking = aggregate.data?.booking;
  const capabilities = aggregate.data?.capabilities;
  const sortedMessages = useMemo<ChatTimelineMessage[]>(
    () => {
      const seenAdvisoryIds = new Set<string>();
      return [
        ...bookingAttachmentUploads.reconcileChatMessages(bookingId, messages.data?.messages || []),
        ...bookingAttachmentUploads.chatItems
          .filter((item) => item.bookingId === bookingId && item.senderUserId === user?.id && !item.message)
          .map((upload) => ({
            id: upload.id, senderUserId: upload.senderUserId, senderRole: user?.role || "",
            kind: "attachment", createdAt: upload.createdAt, upload,
          })),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .filter((message) => {
          const advisoryId = getAdvisoryReferenceId(message);
          if (!advisoryId) return true;
          const key = `${bookingId}:${advisoryId}`;
          if (seenAdvisoryIds.has(key)) return false;
          seenAdvisoryIds.add(key);
          return true;
        });
    },
    [messages.data?.messages, bookingId, user?.id, user?.role,
      bookingAttachmentUploads.chatItems, bookingAttachmentUploads.reconcileChatMessages],
  );
  const eligibleStaffDevices = useMemo(
    () => (callbackDevices.data || []).filter((device) => !!device.staffName?.trim() && !!device.installationId?.trim()),
    [callbackDevices.data],
  );

  if (aggregate.isLoading) {
    return <StateView loading label="Opening Case File…" />;
  }
  if (aggregate.isError || !booking || !capabilities) {
    return <StateView label="This Case File could not be opened." retry={() => aggregate.refetch()} />;
  }

  const caseFile = aggregate.data!;
  const comorbidityEntries = getComorbidityEntries(caseFile.summary.comorbidities);
  const allergy = caseFile.summary.allergies?.trim();
  const complaint = caseFile.summary.presentingComplaint?.trim();
  const status = booking.consultationLifecycleAvailable === false
    ? { label: "Schedule unavailable", dot: palette.warning, text: palette.warning }
    : statusPresentation(booking.status, {
        success: palette.success,
        terminal: palette.terminal,
        warning: palette.warning,
        quiet: palette.quiet,
        blue: palette.blue,
      });
  const latest = caseFile.latestVitals;
  const observedAt = latest?.observedAt ? new Date(latest.observedAt) : null;
  const recordedTime = observedAt && !Number.isNaN(observedAt.getTime())
    ? observedAt.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : null;
  const staleness = caseFile.latestVitalsFreshness || "stale";
  const freshnessColor = staleness === "fresh" ? palette.success : staleness === "aging" ? palette.warning : palette.primary;
  const gender = booking.patientGender ? booking.patientGender.slice(0, 1).toUpperCase() : "";
  const vitalHeaderActions = (
    <View style={[styles.vitalHeaderActions, seeker && styles.compactVitalHeaderActions]}>
      <Pressable onPress={() => setSheet("vitals")} style={styles.chartButton}>
        <Text style={[styles.chartLink, { color: palette.primary }]}>Full chart</Text>
      </Pressable>
      {capabilities.canAddVitals && (
        <Pressable onPress={() => setSheet("add-vitals")} style={[styles.addVital, seeker && styles.compactAddVital]} accessibilityLabel="Add vitals">
          <LinearGradient colors={BRAND_GRADIENT} style={[styles.addVitalGradient, seeker && styles.compactAddVitalGradient]}>
            <Feather name="plus" size={seeker ? 17 : 19} color="#FFFFFF" />
          </LinearGradient>
        </Pressable>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.screen, { backgroundColor: palette.conversationBackground }]}>
      <LinearGradient
        colors={BRAND_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Platform.OS === "web" ? 68 : insets.top + 8 }]}
      >
        <Pressable onPress={() => historyMode ? returnToPatientHistory() : router.back()} style={styles.iconButton} accessibilityLabel={historyMode ? "Return to patient history" : "Back"}>
          <Feather name="arrow-left" size={21} color="#FFFFFF" />
        </Pressable>
        <Pressable style={styles.identity} onPress={() => setSheet("summary")}>
          <View style={styles.patientBadge}>
            <Text style={styles.patientBadgeText}>
              {booking.patientName.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("")}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.patientName} numberOfLines={1}>{booking.patientName}</Text>
            <Text style={styles.patientMeta} numberOfLines={1}>
              {booking.serviceName} · {booking.patientAge}{gender}
            </Text>
            <View style={styles.headerStatus}>
              <View style={[styles.statusDot, { backgroundColor: status.dot }]} />
              <Text style={[styles.headerStatusText, { color: "#FFFFFF" }]}>{status.label}</Text>
            </View>
          </View>
        </Pressable>
        {!historyMode && <View style={styles.headerActions}>
          <Pressable disabled={!capabilities.callsEnabled || !!startingCall} onPress={() => startCall("voice")} accessibilityLabel="Call care team" style={[styles.headerAction, { opacity: capabilities.callsEnabled && !startingCall ? 1 : 0.45 }]}>
            <Feather name="phone" size={18} color="#FFFFFF" />
          </Pressable>
          <Pressable disabled={!capabilities.videoEnabled || !!startingCall} onPress={() => startCall("video")} accessibilityLabel="Video call care team" style={[styles.headerAction, { opacity: capabilities.videoEnabled && !startingCall ? 1 : 0.45 }]}>
            <Feather name="video" size={19} color="#FFFFFF" />
          </Pressable>
        </View>}
      </LinearGradient>

      {historyMode && <View testID="history-read-only-banner" style={{ backgroundColor: palette.primary + "12", paddingHorizontal: 15, paddingVertical: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ color: palette.primary, fontFamily: "Inter_600SemiBold", fontSize: 12, flex: 1 }}>Consultation history · read only</Text>
        <Pressable onPress={returnToPatientHistory} accessibilityRole="button" testID="history-return-patient">
          <Text style={{ color: palette.primary, fontFamily: "Inter_600SemiBold", fontSize: 12 }}>Patient history</Text>
        </Pressable>
      </View>}

      <View style={{ paddingHorizontal: 12, paddingTop: 9, paddingBottom: 8, backgroundColor: palette.background }}>
        {!historyMode && seeker && <CallbackDeviceRow
          assignment={booking.callbackDevice || null}
          canManage={seeker && capabilities.canManageCallbackDevice === true}
          devices={eligibleStaffDevices}
          loading={callbackDevices.isLoading}
          directoryError={callbackDevices.isError ? (callbackDevices.error instanceof Error ? callbackDevices.error.message : "Could not load callback devices.") : null}
          saving={callbackDeviceMutation.isPending}
          mutationError={callbackDeviceMutation.isError ? (callbackDeviceMutation.error instanceof Error ? callbackDeviceMutation.error.message : "Could not update callback device.") : null}
          pickerOpen={callbackPickerOpen}
          onTogglePicker={() => setCallbackPickerOpen((open) => !open)}
          onRefreshDevices={() => void callbackDevices.refetch()}
          onSelect={(deviceId) => {
            callbackDeviceMutation.mutate(deviceId);
          }}
        />}
      </View>

      {callError && <Text style={[styles.callError, { color: palette.primary, backgroundColor: palette.conversationCard }]} accessibilityRole="alert">{callError}</Text>}

      <View style={[styles.clinicalContext, { backgroundColor: palette.card, borderBottomColor: palette.conversationBorder }]}>
        <View testID="case-file-conditions" style={styles.conditionRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={{ flex: 1 }}>
            {allergy ? (
              <Pressable onPress={() => setSheet("summary")} accessibilityRole="button" accessibilityLabel={`Allergy: ${allergy}. Open Clinical Summary`} style={[styles.chip, { backgroundColor: palette.redTint, borderColor: palette.conversationBorder }]}>
                <Feather name="alert-triangle" size={12} color={palette.destructive} />
                <Text numberOfLines={1} style={[styles.chipText, { color: palette.destructive }]}>Allergy: {allergy}</Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => setSheet("summary")} accessibilityRole="button" accessibilityLabel="Allergies not recorded. Open Clinical Summary" style={[styles.chip, { backgroundColor: palette.conversationSoft, borderColor: palette.conversationBorder }]}>
                <Text style={[styles.chipText, { color: palette.conversationMuted }]}>Allergies not recorded</Text>
              </Pressable>
            )}
            {comorbidityEntries.length ? comorbidityEntries.map((entry, index) => (
              <Pressable key={`${entry}-${index}`} onPress={() => setSheet("summary")} accessibilityRole="button" accessibilityLabel={`${entry}. Open Clinical Summary`} style={[styles.chip, { backgroundColor: palette.background, borderColor: palette.conversationBorder }]}>
                <Text numberOfLines={1} style={[styles.chipText, { color: palette.foreground }]}>{entry}</Text>
              </Pressable>
            )) : (
              <Pressable onPress={() => setSheet("summary")} accessibilityRole="button" accessibilityLabel="Comorbidities not recorded. Open Clinical Summary" style={[styles.chip, { backgroundColor: palette.background, borderColor: palette.conversationBorder }]}>
                <Text style={[styles.chipText, { color: palette.conversationMuted }]}>Comorbidities not recorded</Text>
              </Pressable>
            )}
          </ScrollView>
          <Pressable onPress={() => setSheet("summary")} accessibilityRole="button" accessibilityLabel="Open allergies and comorbidities in Clinical Summary" style={styles.conditionChevron}>
            <Feather name="chevron-right" size={17} color={palette.conversationMuted} />
          </Pressable>
        </View>
        <Pressable
          onPress={() => setSheet("summary")}
          accessibilityRole="button"
          accessibilityLabel={`Presenting complaint: ${complaint || "Not recorded"}. Open Clinical Summary`}
          testID="case-file-presenting-complaint"
          style={[styles.complaint, { borderTopColor: palette.conversationBorder }]}
        >
          <View style={[styles.complaintIcon, { backgroundColor: palette.blueTint }]}>
            <Feather name="file-text" size={16} color={palette.blue} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: palette.conversationMuted }]}>PRESENTING COMPLAINT</Text>
            <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.complaintText, { color: palette.foreground }]}>
              {complaint || "Not recorded"}
            </Text>
          </View>
          <Feather name="chevron-right" size={17} color={palette.conversationMuted} />
        </Pressable>
      </View>

      <View style={[styles.vitalsDock, { backgroundColor: palette.background, borderBottomColor: palette.conversationBorder }]}>
        <View style={[styles.vitalsHeadingRow, seeker && styles.compactVitalsHeadingRow]}>
          <View style={styles.vitalsHeading}>
            <View style={styles.vitalsTitle}>
              <View style={[styles.freshness, { backgroundColor: freshnessColor }]} />
              <Text style={[styles.eyebrow, { color: palette.conversationMuted }]}>LATEST VITALS</Text>
            </View>
            <Text testID="case-file-vitals-recorded-time" style={[styles.vitalsRecordedTime, { color: palette.conversationMuted }]}>
              {recordedTime ? `Recorded ${recordedTime}` : "Not recorded"}
            </Text>
          </View>
          {!seeker && vitalHeaderActions}
        </View>
        {seeker && vitalHeaderActions}
        <View style={styles.vitalStrip} testID="case-file-vitals-strip">
          <VitalCell label="BP" value={latest?.systolicBp ? `${latest.systolicBp}/${latest.diastolicBp || "—"}` : "—"} detail="mmHg" accent={palette.primary} tint={palette.coralTint} />
          <VitalCell label="HR" value={latest?.heartRate != null ? `${latest.heartRate}` : "—"} detail="bpm" accent={palette.quiet} tint={palette.plumTint} />
          <VitalCell label="UO (last hour)" value={latest?.hourlyUrineOutput != null ? `${latest.hourlyUrineOutput}` : "—"} detail="mL/hr" accent={palette.success} tint={palette.greenTint} />
          <VitalCell label="RR" value={latest?.respiratoryRate != null ? `${latest.respiratoryRate}` : "—"} detail="/min" accent={palette.blue} tint={palette.blueTint} />
          <VitalCell label="GCS" value={latest?.gcs != null ? `${latest.gcs}/15` : "—"} detail={latest?.observedAt ? new Date(latest.observedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "Not recorded"} accent={palette.warning} tint={palette.goldTint} />
        </View>
      </View>

      {seeker && bookingAttachmentUploads.items.some((item) => item.bookingId === bookingId) && (
        <View style={[styles.bookingUploadQueue, { backgroundColor: palette.card, borderColor: palette.border }]} accessibilityLiveRegion="polite">
          <Text style={[styles.bookingUploadTitle, { color: palette.foreground }]}>Booking attachments</Text>
          {bookingAttachmentUploads.items.filter((item) => item.bookingId === bookingId).map((item) => (
            <View key={item.id} style={[styles.bookingUploadRow, { borderColor: palette.border }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[styles.bookingUploadName, { color: palette.foreground }]}>{item.file.name}</Text>
                <Text style={[styles.bookingUploadStatus, { color: item.status === "failed" ? palette.warning : palette.mutedForeground }]}>
                  {item.category === "treatment_chart" ? "Treatment chart" : "Report"} · {item.status === "pending" ? "Pending" : item.status === "uploading" ? "Uploading…" : item.status === "uploaded" ? "Uploaded" : "Failed"}
                </Text>
              </View>
              {item.status === "failed" && item.retryable && (
                <Pressable onPress={() => bookingAttachmentUploads.retry(item.id)} style={styles.bookingUploadAction} accessibilityRole="button">
                  <Text style={[styles.bookingUploadActionText, { color: palette.primary }]}>Retry</Text>
                </Pressable>
              )}
              {item.status === "failed" && !item.retryable && (
                <Pressable onPress={() => bookingAttachmentUploads.dismiss(item.id)} style={styles.bookingUploadAction} accessibilityRole="button" accessibilityLabel="Dismiss upload status">
                  <Feather name="x" size={16} color={palette.mutedForeground} />
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}

      {sortedMessages.length === 0 ? (
        <View style={styles.chat}>
          <View style={styles.chatContent}>
          <View style={styles.emptyChat}>
            <Feather name="message-circle" size={28} color={palette.mutedForeground} />
            <Text style={[styles.emptyChatTitle, { color: palette.foreground }]}>No messages yet</Text>
            <Text style={[styles.emptyChatText, { color: palette.mutedForeground }]}>
              {capabilities.readOnly ? "This Case File remains available as a permanent read-only record." : "Start the clinical conversation here."}
            </Text>
          </View>
          </View>
        </View>
      ) : (
        <FlatList
          data={sortedMessages}
          inverted
          keyExtractor={(item) => item.id}
          style={styles.chat}
          contentContainerStyle={styles.chatContent}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          ListFooterComponent={
            <View style={styles.dateDivider}>
              <View style={[styles.dateLine, { backgroundColor: palette.conversationBorder }]} />
              <Text style={[styles.dateText, { color: palette.conversationMuted }]}>
                {new Date(sortedMessages[sortedMessages.length - 1].createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" }).toUpperCase()}
              </Text>
              <View style={[styles.dateLine, { backgroundColor: palette.conversationBorder }]} />
            </View>
          }
          renderItem={({ item }) => (
            item.upload ? (
              <View style={[styles.messageRow, { alignItems: "flex-end" }]} accessibilityLiveRegion="polite">
                <View style={[styles.messageContent, styles.messageContentOwn]}>
                  <View style={[styles.selectedFile, { backgroundColor: palette.conversationSoft }]}>
                    <Feather name="file-text" size={20} color={palette.foreground} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.selectedFileName, { color: palette.foreground }]}>{item.upload.fileName}</Text>
                      <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>
                        {CATEGORY_LABELS.find((category) => category.value === item.upload?.category)?.label}
                        {item.upload.category !== "uncategorized" ? " · " : ""}
                        {item.upload.status === "failed" ? "Failed" : item.upload.status === "pending" ? "Pending" : "Uploading…"}
                      </Text>
                    </View>
                    {item.upload.status === "failed" && !capabilities.readOnly && capabilities.canAttach && (
                      <Pressable onPress={() => bookingAttachmentUploads.retryChat(item.id)} style={styles.bookingUploadAction} accessibilityRole="button">
                        <Text style={[styles.bookingUploadActionText, { color: palette.primary }]}>Retry</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              </View>
            ) : <MessageBubble
              message={item}
              bookingId={bookingId}
              own={item.senderUserId === user?.id}
              isCareSeeker={seeker}
              onAdvisory={() => setSheet("trail")}
              onOpenAttachment={setViewerAttachment}
            />
          )}
        />
      )}

      {!capabilities.readOnly && (
        <View style={[styles.composer, { paddingBottom: Platform.OS === "web" ? 34 : Math.max(insets.bottom, 10), backgroundColor: palette.conversationCard, borderTopColor: palette.conversationBorder }]}>
          {capabilities.canAttach && (
            <Pressable onPress={() => setSheet("source")} style={[styles.composeIcon, { backgroundColor: palette.conversationSoft }]} accessibilityLabel="Attach clinical file">
              <Feather name="paperclip" size={21} color={palette.foreground} />
            </Pressable>
          )}
          {capabilities.canComposeAdvisory && (
            <Pressable onPress={() => setSheet("advisory")} style={[styles.composeIcon, { backgroundColor: palette.goldTint }]} accessibilityLabel="Add Clinical Advisory">
              <Feather name="edit-3" size={20} color={palette.foreground} />
            </Pressable>
          )}
          <TextInput
            testID="case-file-message"
            value={message}
            onChangeText={setMessage}
            placeholder="Message care team…"
            placeholderTextColor={palette.mutedForeground}
            style={[styles.messageInput, { color: palette.foreground, backgroundColor: palette.conversationBackground, borderColor: palette.conversationBorder }]}
            multiline
          />
          <Pressable
            testID="case-file-send"
            accessibilityLabel="Send message"
            disabled={!message.trim() || sendMessage.isPending}
            onPress={() => {
              if (sendInFlight.current || !message.trim()) return;
              sendInFlight.current = true;
              sendMessage.mutate(message);
            }}
            style={({ pressed }) => [styles.send, { opacity: !message.trim() || sendMessage.isPending ? 0.45 : pressed ? 0.84 : 1 }]}
          >
            <LinearGradient colors={BRAND_GRADIENT} style={styles.sendGradient}>
              {sendMessage.isPending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Feather name="arrow-up" size={19} color="#FFFFFF" />}
            </LinearGradient>
          </Pressable>
        </View>
      )}

      <CaseFileSheet
        type={sheet}
        onClose={() => {
          if (uploading) return;
          if (sheet === "attach") {
            setAttachment(null);
            setAttachmentCategory(null);
            setAttachmentError(null);
          }
          setSheet(null);
        }}
        onChooseAttachment={chooseAttachment}
        attachment={attachment}
        attachmentCategory={attachmentCategory}
        onCategoryChange={setAttachmentCategory}
        attachmentError={attachmentError}
        uploading={uploading}
        onSendAttachment={sendAttachment}
        seeker={seeker}
        provider={user?.role === "provider"}
        aggregate={caseFile}
        vitals={vitals.data || []}
        advisories={advisories.data || caseFile.advisories || []}
        bookingId={bookingId}
        onOpenAdvisoryAttachment={(attachmentId, disposition, filename) =>
          void openCaseFileAttachment(attachmentId, disposition, filename)
        }
        onRefresh={() => {
          queryClient.invalidateQueries({ queryKey: getGetCaseFileQueryKey(bookingId) });
          queryClient.invalidateQueries({ queryKey: ["case-file-vitals", bookingId] });
          queryClient.invalidateQueries({ queryKey: ["case-file-advisories", bookingId] });
          queryClient.invalidateQueries({ queryKey: ["case-file-messages", bookingId] });
        }}
        onOpenProfile={() => setSheet("profile")}
      />
      <CaseFileMediaViewer
        visible={!!viewerAttachment}
        attachment={viewerAttachment}
        bookingId={bookingId}
        downloading={openingAttachmentId === viewerAttachment?.id}
        onClose={() => setViewerAttachment(null)}
        onDownload={() => {
          if (viewerAttachment) {
            void openCaseFileAttachment(
              viewerAttachment.id,
              "attachment",
              viewerAttachment.originalFilename,
            );
          }
        }}
      />
    </KeyboardAvoidingView>
  );
}

function CallbackDeviceRow({
  assignment,
  canManage,
  devices,
  loading,
  directoryError,
  saving,
  mutationError,
  pickerOpen,
  onTogglePicker,
  onRefreshDevices,
  onSelect,
}: {
  assignment: CaseFileCallbackDevice | null;
  canManage: boolean;
  devices: SeekerStaffDevice[];
  loading: boolean;
  directoryError: string | null;
  saving: boolean;
  mutationError: string | null;
  pickerOpen: boolean;
  onTogglePicker: () => void;
  onRefreshDevices: () => void;
  onSelect: (deviceId: string) => void;
}) {
  const palette = useColors();
  const [expanded, setExpanded] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!assignment?.due || !canManage) {
      opacity.setValue(1);
      return;
    }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.28, duration: 550, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 550, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [assignment?.due, canManage, opacity]);

  const assignedStaffName = assignment?.staffName?.trim() || null;
  const currentDeviceName = assignment?.deviceName || null;
  const dueLabel = assignment?.dueAt
    ? `Confirmation due ${new Date(assignment.dueAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`
    : "Confirmation required";

  return (
    <View style={{ borderWidth: 1, borderColor: palette.border, backgroundColor: palette.background, borderRadius: 14, padding: 13, gap: 9 }}>
      <Pressable
        onPress={() => setExpanded((open) => !open)}
        accessibilityRole="button"
        accessibilityLabel={expanded ? "Assigned user and device" : `Assigned user - ${assignedStaffName || "No user assigned"}`}
        accessibilityState={{ expanded }}
        testID="case-file-assignment-toggle"
        hitSlop={expanded ? undefined : 13}
        style={{ flexDirection: "row", alignItems: "center", gap: 9, ...(!expanded && { minHeight: 18 }) }}
      >
        <Feather name="users" size={17} color={palette.primary} />
        <View style={{ flex: 1 }}>
          {expanded ? (
            <>
              <Text style={{ color: palette.mutedForeground, fontSize: 10, letterSpacing: 0.5, fontFamily: "Inter_700Bold" }}>ASSIGNED USER · DEVICE</Text>
              <Text numberOfLines={1} style={{ color: palette.foreground, fontSize: 13, fontFamily: "Inter_600SemiBold", marginTop: 3 }}>
                {assignedStaffName || "No user assigned"}
              </Text>
            </>
          ) : (
            <Text numberOfLines={1} ellipsizeMode="tail" style={{ color: palette.foreground, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>
              Assigned user - {assignedStaffName || "No user assigned"}
            </Text>
          )}
          {expanded && !!currentDeviceName && <Text numberOfLines={1} style={{ color: palette.mutedForeground, fontSize: 11, marginTop: 2 }}>{currentDeviceName}</Text>}
        </View>
        <Feather name="chevron-right" size={17} color={palette.mutedForeground} style={{ transform: [{ rotate: expanded ? "90deg" : "0deg" }] }} />
      </Pressable>
      {expanded && <View testID="case-file-assignment-details" style={{ gap: 9 }}>
      {canManage && loading && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <ActivityIndicator size="small" color={palette.primary} />
          <Text style={{ color: palette.mutedForeground, fontSize: 11 }}>Loading users and devices…</Text>
        </View>
      )}
      {canManage && assignment?.confirmedAt && (
        <Text style={{ color: palette.mutedForeground, fontSize: 11 }}>
          Last confirmed {new Date(assignment.confirmedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
        </Text>
      )}
      {canManage && assignment?.due && (
        <Animated.Text style={{ color: palette.warning, fontSize: 12, fontFamily: "Inter_700Bold", opacity }}>{dueLabel} · please reconfirm</Animated.Text>
      )}
      {canManage && (
        <>
          <Pressable
            onPress={onTogglePicker}
            testID="case-file-change-assignment"
            disabled={saving || loading}
            style={{ minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 10, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.card }}
            accessibilityRole="button"
          >
            {saving ? <ActivityIndicator size="small" color={palette.primary} /> : <Feather name={assignment?.deviceId ? "check-circle" : "edit-2"} size={15} color={palette.primary} />}
            <Text style={{ color: palette.primary, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>
            {saving ? "Saving…" : assignment?.deviceId ? "Change assigned user/device" : "Assign user and device"}
            </Text>
          </Pressable>
          {!!mutationError && <Text style={{ color: palette.destructive, fontSize: 12 }} accessibilityRole="alert">{mutationError}</Text>}
          {pickerOpen && (
            <View style={{ gap: 7 }}>
              {loading ? <ActivityIndicator color={palette.primary} /> : directoryError ? (
                <View style={{ gap: 5 }}>
                  <Text style={{ color: palette.destructive, fontSize: 12 }}>{directoryError}</Text>
                  <Pressable onPress={onRefreshDevices}><Text style={{ color: palette.primary }}>Retry</Text></Pressable>
                </View>
              ) : devices.length ? devices.map((device) => (
                <Pressable
                  key={device.id}
                  disabled={saving}
                  onPress={() => onSelect(device.id)}
                  style={{ padding: 11, borderRadius: 9, backgroundColor: device.id === assignment?.deviceId ? `${palette.primary}12` : palette.card, borderColor: device.id === assignment?.deviceId ? palette.primary : palette.border, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 8 }}
                  accessibilityRole="button"
                >
                  <Feather name={device.id === assignment?.deviceId ? "check-circle" : "smartphone"} size={15} color={device.id === assignment?.deviceId ? palette.primary : palette.mutedForeground} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>{device.staffName}</Text>
                    <Text style={{ color: palette.mutedForeground, fontSize: 11, marginTop: 2 }}>{device.deviceName}</Text>
                  </View>
                </Pressable>
              )) : (
                <View style={{ gap: 6 }}>
                  <Text style={{ color: palette.mutedForeground, fontSize: 12 }}>No devices are ready. Add a name and link a phone to a device.</Text>
                  <Pressable onPress={() => router.push("/callback-device")}><Text style={{ color: palette.primary, fontFamily: "Inter_600SemiBold" }}>Manage registered devices</Text></Pressable>
                </View>
              )}
            </View>
          )}
        </>
      )}
      </View>}
    </View>
  );
}

function VitalCell({
  label,
  value,
  detail,
  accent,
  tint,
}: {
  label: string;
  value: string;
  detail: string;
  accent: string;
  tint: string;
}) {
  const palette = useColors();
  // Keep the longer UO time qualifier readable without changing equal-width pills.
  const isUrineOutput = label === "UO (last hour)";
  const chipValue = label === "GCS" ? value.replace(/\/15$/, "") : value;
  return (
    <View accessibilityLabel={`${label} ${value}, ${detail}`} testID={`case-file-vital-${label}`} style={[styles.chip, styles.vitalCell, isUrineOutput && styles.vitalUrineCell, { backgroundColor: tint, borderColor: palette.border }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.chipText, { color: accent, flexShrink: 1 }]}>{isUrineOutput ? "UO" : label} {chipValue}</Text>
      {isUrineOutput && <Text style={[styles.vitalTimeQualifier, { color: accent }]}>(last hour)</Text>}
    </View>
  );
}

function getAdvisoryReferenceId(message: CaseFileMessage): string | null {
  if (!["clinical_advisory_reference", "clinical_advisory", "advisory"].includes(message.kind)) return null;
  try {
    const reference: unknown = typeof message.body === "string"
      ? JSON.parse(message.body) : message.body;
    if (reference && typeof reference === "object" && !Array.isArray(reference)) {
      const advisoryId = (reference as { advisoryId?: unknown }).advisoryId;
      return typeof advisoryId === "string" && advisoryId.trim() ? advisoryId.trim() : null;
    }
  } catch {
    // Legacy plain-text references have no safe identity to deduplicate by.
  }
  return null;
}

function getVisibleMessageText(message: CaseFileMessage): string {
  const body: unknown = message.body;
  if (message.kind === "attachment") return "";
  const structuredAdvisory =
    message.kind === "clinical_advisory_reference" || message.kind === "advisory";

  if (!structuredAdvisory) {
    return typeof body === "string" ? body : "";
  }

  if (typeof body === "string") {
    const trimmedBody = body.trim();
    if (!trimmedBody) return "";

    try {
      const parsed: unknown = JSON.parse(trimmedBody);
      if (typeof parsed === "string") return parsed;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const narrative = (parsed as { narrative?: unknown }).narrative;
        if (typeof narrative === "string") return narrative;
      }
    } catch {
      // Older advisory references may contain plain narrative text.
      if (!trimmedBody.startsWith("{") && !trimmedBody.startsWith("[")) return body;
    }

    return "";
  }

  if (body && typeof body === "object" && !Array.isArray(body)) {
    const narrative = (body as { narrative?: unknown }).narrative;
    return typeof narrative === "string" ? narrative : "";
  }

  return "";
}

function MessageBubble({
  message,
  bookingId,
  own,
  isCareSeeker,
  onAdvisory,
  onOpenAttachment,
}: {
  message: CaseFileMessage;
  bookingId: string;
  own: boolean;
  isCareSeeker: boolean;
  onAdvisory: () => void;
  onOpenAttachment: (attachment: NonNullable<CaseFileMessage["attachment"]>) => void;
}) {
  const palette = useColors();
  const advisory =
    message.kind === "clinical_advisory_reference" || message.kind === "advisory";
  const media = !advisory && !!message.attachment && isCaseFileMediaAttachment(message.attachment);
  const senderLabel = own
    ? "You"
    : message.senderRole === "provider"
      ? "Consultant"
      : "Treating team";
  const attachmentCategoryLabel = message.kind === "attachment"
    ? CATEGORY_LABELS.find(({ value }) => value === message.attachment?.category)?.label
    : undefined;
  const time = new Date(message.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const visibleMessageText = getVisibleMessageText(message);
  const bubbleStyle = [
    styles.bubble,
    own && !advisory ? styles.ownBubble : styles.otherBubble,
    advisory && { backgroundColor: palette.advisoryBackground, borderColor: palette.advisoryBorder },
    !advisory && !own && { backgroundColor: palette.conversationCard, borderColor: palette.conversationBorder },
  ];
  const bubbleContent = (
    <>
      {advisory && (
        <View style={styles.advisoryHeading}>
          <Feather name="shield" size={15} color={palette.advisoryForeground} />
          <Text style={[styles.advisoryTitle, { color: palette.advisoryForeground }]}>Clinical Advisory</Text>
          <View style={[styles.signedBadge, { backgroundColor: `${palette.advisoryForeground}18` }]}>
            <Text style={[styles.signedBadgeText, { color: palette.advisoryForeground }]}>SIGNED</Text>
          </View>
        </View>
      )}
      {message.attachment && (
        <CaseFileAttachmentPreview
          attachment={message.attachment}
          bookingId={bookingId}
          onOpen={onOpenAttachment}
        />
      )}
      {!!visibleMessageText && <Text style={[styles.messageText, { color: own && !advisory && !media ? palette.conversationPrimaryForeground : palette.foreground }]}>{visibleMessageText}</Text>}
      {advisory && (
        <View style={styles.advisoryFooter}>
          <Feather name="lock" size={11} color={palette.advisoryForeground} />
          <Text style={[styles.advisoryMeta, { color: palette.advisoryForeground }]}>Permanent signed record · {time}</Text>
          <Text style={[styles.fullAdvisory, { color: palette.advisoryForeground }]}>View full</Text>
        </View>
      )}
       {!advisory && <Text style={[styles.messageTime, { color: own && !media ? palette.conversationPrimaryForeground : palette.conversationMuted }]}>{time}</Text>}
    </>
  );

  return (
    <View style={[styles.messageRow, { alignItems: own ? "flex-end" : "flex-start" }]}>
      {!advisory && (
        <View style={[styles.senderLine, own && styles.senderLineOwn]}>
          {!own && (
            <View style={[styles.senderAvatar, { backgroundColor: palette.conversationSoft }]}>
              <Text style={[styles.senderInitials, { color: palette.conversationPrimary }]}>
                {senderLabel.slice(0, 2).toUpperCase()}
              </Text>
            </View>
          )}
          <Text style={[styles.senderLabel, { color: palette.conversationMuted }]}>
            {senderLabel}{attachmentCategoryLabel ? ` · ${attachmentCategoryLabel}` : ""}{isCareSeeker && message.kind === "attachment" ? " · Uploaded" : ""} · {time}
          </Text>
        </View>
      )}
      <View style={[styles.messageContent, own && styles.messageContentOwn]}>
        {advisory ? (
          <Pressable onPress={onAdvisory} style={bubbleStyle} accessibilityRole="button" accessibilityLabel="View Clinical Advisory">
            {bubbleContent}
          </Pressable>
        ) : media ? (
          bubbleContent
        ) : own ? (
          <LinearGradient colors={BRAND_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={bubbleStyle}>
            {bubbleContent}
          </LinearGradient>
        ) : (
          <View style={bubbleStyle}>{bubbleContent}</View>
        )}
      </View>
    </View>
  );
}

function CaseFileVideo({ uri, height = 220 }: { uri: string; height?: number }) {
  const player = useVideoPlayer({ uri });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const subscription = player.addListener("statusChange", ({ status }) => {
      setFailed(status === "error");
    });
    return () => subscription.remove();
  }, [player]);
  return <View>
    <VideoView player={player} nativeControls allowsFullscreen style={{ width: "100%", height, backgroundColor: "#111" }} />
    {failed && <Text style={{ color: "#DB2841", fontSize: 12, padding: 8 }} accessibilityRole="alert">Playback unavailable. Download the original video to view it.</Text>}
  </View>;
}

function CaseFileSheet({
  type,
  onClose,
  onChooseAttachment,
  attachment,
  attachmentCategory,
  onCategoryChange,
  attachmentError,
  uploading,
  onSendAttachment,
  seeker,
  provider,
  aggregate,
  vitals,
  advisories,
  bookingId,
  onRefresh,
  onOpenProfile,
  onOpenAdvisoryAttachment,
}: {
  type: string | null;
  onClose: () => void;
  onChooseAttachment: (source: AttachmentSource) => void;
  attachment: AttachmentDraft | null;
  attachmentCategory: AttachmentCategory | null;
  onCategoryChange: (category: AttachmentCategory) => void;
  attachmentError: string | null;
  uploading: boolean;
  onSendAttachment: () => void;
  seeker: boolean;
  provider: boolean;
  aggregate: CaseFileAggregate;
  vitals: Vital[];
  advisories: Advisory[];
  bookingId: string;
  onRefresh: () => void;
  onOpenProfile: () => void;
  onOpenAdvisoryAttachment: (
    attachmentId: string,
    disposition: "inline" | "attachment",
    filename?: string | null,
  ) => void;
}) {
  const palette = useColors();
  const insets = useSafeAreaInsets();
  const [advisory, setAdvisory] = useState("");
  const [advisoryDocument, setAdvisoryDocument] = useState<AttachmentDraft | null>(null);
  const [downloadingAdvisoryId, setDownloadingAdvisoryId] = useState<string | null>(null);
  const [vitalForm, setVitalForm] = useState({ bp: "", hr: "", rr: "", gcs: "", intake: "", output: "", urine: "" });
  const androidSeekerBp = seeker && Platform.OS === "android";
  const [bpFocused, setBpFocused] = useState(false);
  const bpInputRef = useRef<TextInput>(null);
  const bpSelection = useRef({ start: 0, end: 0 });
  const bpSelectionAfterInsert = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    if (type !== "add-vitals") setBpFocused(false);
  }, [type]);

  // Restore the caret after the controlled value has reached the native input.
  useLayoutEffect(() => {
    const selection = bpSelectionAfterInsert.current;
    if (!selection) return;
    bpSelectionAfterInsert.current = null;
    bpSelection.current = selection;
    bpInputRef.current?.setNativeProps({ selection });
  });

  const insertBpSeparator = () => {
    const start = Math.min(bpSelection.current.start, vitalForm.bp.length);
    const end = Math.min(bpSelection.current.end, vitalForm.bp.length);
    const bp = `${vitalForm.bp.slice(0, start)}/${vitalForm.bp.slice(end)}`;
    bpSelectionAfterInsert.current = { start: start + 1, end: start + 1 };
    setVitalForm((current) => ({ ...current, bp }));
    bpInputRef.current?.focus();
  };

  const chooseAdvisoryDocument = async () => {
    try {
      const picked = await pickCaseFileAttachment("document");
      if (!picked) return;
      if (isVideoDraft(picked)) throw new Error("Choose a document or image, not a video.");
      setAdvisoryDocument(picked);
    } catch (error) {
      AppAlert.alert(
        "Could not select document",
        error instanceof Error ? error.message : "Choose a PDF, image, DICOM, DOC, or DOCX file.",
      );
    }
  };

  const openAdvisoryPdf = async (item: Advisory) => {
    const attachmentId = item.attachmentIds?.[0];
    if (!attachmentId) {
      AppAlert.alert("PDF unavailable", "This Clinical Advisory does not have a PDF attachment.");
      return;
    }
    setDownloadingAdvisoryId(item.id);
    try {
      const { url } = await requestJson<{ url: string }>(
        `/api/bookings/${bookingId}/case-file/attachments/${attachmentId}/signed-url?disposition=inline`,
      );
      await Linking.openURL(url);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Could not open the PDF.";
      AppAlert.alert("Could not open PDF", reason);
    } finally {
      setDownloadingAdvisoryId(null);
    }
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (type === "advisory") {
        return submitCaseFileAdvisory(bookingId, {
          narrative: advisory.trim() || undefined,
          file: advisoryDocument || undefined,
        });
      }
      const [systolic, diastolic] = vitalForm.bp.split("/").map((value) => value ? Number(value) : null);
      return requestJson(`/api/bookings/${bookingId}/case-file/vitals`, {
        method: "POST",
        body: JSON.stringify({
          observedAt: new Date().toISOString(),
          systolicBp: systolic,
          diastolicBp: diastolic,
          heartRate: vitalForm.hr ? Number(vitalForm.hr) : null,
          respiratoryRate: vitalForm.rr ? Number(vitalForm.rr) : null,
          gcs: vitalForm.gcs ? Number(vitalForm.gcs) : null,
          intake: vitalForm.intake ? Number(vitalForm.intake) : null,
          output: vitalForm.output ? Number(vitalForm.output) : null,
          hourlyUrineOutput: vitalForm.urine ? Number(vitalForm.urine) : null,
        }),
      });
    },
    onSuccess: (result) => {
      onRefresh();
      onClose();
      setAdvisory("");
      setAdvisoryDocument(null);
      if (type === "advisory") {
        const savedAdvisory = result as Advisory;
        if (savedAdvisory.attachmentIds?.[0]) void openAdvisoryPdf(savedAdvisory);
        else AppAlert.alert("Clinical Advisory saved", "The record was saved, but its PDF is not available.");
      }
    },
    onError: (error) => {
      if (type === "advisory") {
        AppAlert.alert(
          "Could not publish Clinical Advisory",
          error instanceof Error ? error.message : "Please try again.",
        );
      } else {
        AppAlert.alert("Could not save vitals", error instanceof Error ? error.message : "Please try again.");
      }
    },
  });
  const closeSheet = () => {
    if (uploading || mutation.isPending) return;
    setAdvisory("");
    setAdvisoryDocument(null);
    onClose();
  };
  if (!type) return null;
  const title = type === "summary" ? "Clinical Summary" : type === "profile" ? "Patient Profile" : type === "vitals" ? "Vitals · I/O · GCS" : type === "add-vitals" ? "Add Vitals" : type === "advisory" ? "Add Clinical Advisory" : type === "trail" ? "Clinical Advisory" : type === "attach" ? "Review attachment" : "Attach";

  return (
    <Modal visible transparent animationType="slide" onRequestClose={closeSheet}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeSheet} disabled={uploading || mutation.isPending} />
        <View style={[styles.sheet, { backgroundColor: palette.card, paddingBottom: Math.max(insets.bottom, 18) }]}>
          <View style={[styles.sheetHeader, { borderBottomColor: palette.border }]}>
            <View>
              <Text style={[styles.sheetTitle, { color: palette.foreground }]}>{title}</Text>
              <Text style={[styles.sheetSubtitle, { color: palette.mutedForeground }]}>{aggregate.booking.patientName}</Text>
            </View>
            <Pressable onPress={closeSheet} disabled={uploading || mutation.isPending} style={styles.iconButton}><Feather name="x" size={20} color={palette.foreground} /></Pressable>
          </View>
          <KeyboardAwareScrollViewCompat
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
          >
            {type === "summary" && (
              <>
                <InfoSection label="ALLERGIES" value={aggregate.summary.allergies} warning />
                <InfoSection label="COMORBIDITIES / PAST ILLNESS" value={aggregate.summary.comorbidities} />
                <InfoSection label="PRESENTING COMPLAINT" value={aggregate.summary.presentingComplaint} />
                {!provider && <InfoSection label="PRESENT ILLNESS" value={aggregate.summary.presentIllness} />}
                <Text style={[
                  provider ? styles.providerClinicalDetailsHeading : styles.eyebrow,
                  { color: provider ? palette.foreground : palette.mutedForeground, marginTop: provider ? 12 : 6 },
                ]}>CLINICAL DETAILS</Text>
                <InfoSection label="EXAMINATION" value={aggregate.summary.examination} />
                <InfoSection label="INVESTIGATIONS" value={aggregate.summary.investigations} />
                <InfoSection label="PROVISIONAL DIAGNOSIS" value={aggregate.summary.workingDiagnosis} />
                {!provider && <InfoSection label="CLINICAL SUMMARY" value={aggregate.summary.clinicalSummary} />}
                <Pressable onPress={onOpenProfile} style={[styles.primaryOutline, { borderColor: palette.border }]}>
                  <Text style={[styles.primaryOutlineText, { color: palette.foreground }]}>View Patient Profile</Text>
                  <Feather name="arrow-right" size={17} color={palette.foreground} />
                </Pressable>
              </>
            )}
            {type === "profile" && (
              <>
                <Text style={[styles.eyebrow, { color: palette.mutedForeground }]}>PATIENT DETAILS · THIS CASE</Text>
                <View style={styles.profileGrid}>
                  <View style={styles.profileCell}><InfoSection label="PATIENT" value={aggregate.booking.patientName} /></View>
                  <View style={styles.profileCell}><InfoSection label="AGE" value={aggregate.booking.patientAge != null ? `${aggregate.booking.patientAge} years` : "Not recorded for this case"} /></View>
                  <View style={styles.profileCell}><InfoSection label="GENDER" value={aggregate.booking.patientGender || "Not recorded for this case"} /></View>
                  <View style={styles.profileCell}><InfoSection label="BOOKING NUMBER" value={aggregate.booking.bookingNumber || "Not recorded for this case"} /></View>
                  <View style={styles.profileCell}><InfoSection label="UHID / IP NUMBER" value={aggregate.booking.uhidIpNumber || "Not recorded for this case"} /></View>
                  <View style={styles.profileCell}><InfoSection label="WEIGHT" value={aggregate.booking.patientWeight ? `${aggregate.booking.patientWeight} kg` : "Not recorded for this case"} /></View>
                  <View style={styles.profileCell}><InfoSection label="PATIENT CONTACT" value={aggregate.booking.patientContact || "Not recorded for this case"} /></View>
                  <View style={styles.profileCell}><InfoSection label="HOSPITAL" value={aggregate.booking.seekerHospitalName || "Not recorded for this case"} /></View>
                  <View style={styles.profileCell}><InfoSection label="HOSPITAL LOCATION" value={aggregate.booking.seekerHospitalLocation || "Not recorded for this case"} /></View>
                </View>
                <ClinicalTagSection
                  label="ALLERGIES · THIS CASE"
                  value={aggregate.summary.allergies}
                  warning
                  emptyState={aggregate.booking.patientAllergyNotSpecified
                    ? "Allergy status was not specified for this case."
                    : "No allergy details are recorded for this case."}
                />
                <ClinicalTagSection
                  label="COMORBIDITIES · THIS CASE"
                  value={aggregate.summary.comorbidities}
                  emptyState="Not recorded for this case."
                />
                <View style={[styles.profileNote, { backgroundColor: palette.conversationSoft, borderColor: palette.conversationBorder }]}>
                  <Text style={[styles.profileNoteText, { color: palette.conversationMuted }]}>
                    Baseline medications, baseline parameters, past admissions, and emergency-contact details are not linked to this booking and are not shown.
                  </Text>
                </View>
              </>
            )}
            {type === "vitals" && (
              <View style={[styles.flowsheet, { borderColor: palette.border }]}>
                <View style={[styles.flowRow, styles.flowHeader, { backgroundColor: palette.background }]}>
                  {["TIME", "BP", "HR", "RR", "GCS", "I/O · UO/hr"].map((label) => <Text key={label} style={[styles.flowHead, { color: palette.mutedForeground }]}>{label}</Text>)}
                </View>
                {vitals.length === 0 ? <Text style={[styles.noData, { color: palette.mutedForeground }]}>No vitals recorded.</Text> : vitals.map((item) => (
                  <View key={item.id} style={[styles.flowRow, { borderTopColor: palette.border }]}>
                    <Text style={[styles.flowCell, { color: palette.foreground }]}>{new Date(item.observedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</Text>
                    <Text style={[styles.flowCell, { color: palette.foreground }]}>{item.systolicBp ? `${item.systolicBp}/${item.diastolicBp || "—"}` : "—"}</Text>
                    <Text style={[styles.flowCell, { color: palette.foreground }]}>{item.heartRate ?? "—"}</Text>
                    <Text style={[styles.flowCell, { color: palette.foreground }]}>{item.respiratoryRate ?? "—"}</Text>
                    <Text style={[styles.flowCell, { color: palette.foreground }]}>{item.gcs ?? "—"}</Text>
                    <Text style={[styles.flowCell, { color: palette.foreground }]}>{item.intake != null || item.output != null ? `${(item.intake || 0) - (item.output || 0)} · ${item.hourlyUrineOutput ?? "—"}` : "—"}</Text>
                  </View>
                ))}
              </View>
            )}
            {type === "trail" && (
              <>
                <Text style={[styles.disclaimer, { color: palette.mutedForeground, borderColor: palette.border }]}>
                  This Clinical Advisory reflects clinical opinion and support provided by Perfusion&apos;s consulting physician to the treating team. Treatment and prescribing responsibility remains with the treating physicians at the treating hospital.
                </Text>
                {advisories.map((item) => (
                  <View key={item.id} style={[styles.trailEntry, { borderLeftColor: palette.quiet }]}>
                    <Text style={[styles.trailTime, { color: palette.mutedForeground }]}>{new Date(item.authoredAt).toLocaleString("en-IN")}</Text>
                    <Text style={[styles.trailText, { color: palette.foreground }]}>{item.narrative}</Text>
                    {item.attachmentIds?.[0] && (
                      <Pressable
                        disabled={downloadingAdvisoryId === item.id}
                        onPress={() => void openAdvisoryPdf(item)}
                        accessibilityRole="button"
                        accessibilityLabel="Download Clinical Advisory PDF"
                        testID={`download-advisory-pdf-${item.id}`}
                        style={({ pressed }) => ({
                          alignSelf: "flex-start",
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 7,
                          marginTop: 10,
                          paddingVertical: 7,
                          paddingHorizontal: 10,
                          borderRadius: 9,
                          backgroundColor: pressed ? palette.background : palette.conversationBackground,
                          borderWidth: 1,
                          borderColor: palette.conversationBorder,
                          opacity: downloadingAdvisoryId === item.id ? 0.65 : 1,
                        })}
                      >
                        {downloadingAdvisoryId === item.id
                          ? <ActivityIndicator size="small" color={palette.foreground} />
                          : <Feather name="download" size={15} color={palette.foreground} />}
                        <Text style={{ color: palette.foreground, fontSize: 12, fontWeight: "600" }}>Download Clinical Advisory PDF</Text>
                      </Pressable>
                    )}
                    {item.documentAttachments?.map((document) => (
                      <View
                        key={document.id}
                        style={[styles.selectedFile, { backgroundColor: palette.accent, marginTop: 10 }]}
                      >
                        <Feather name="file-text" size={20} color={palette.foreground} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[styles.selectedFileName, { color: palette.foreground }]} numberOfLines={2}>
                            {document.originalFilename}
                          </Text>
                          <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>
                            {document.mimeType} · {(document.byteSize / 1024 / 1024).toFixed(1)} MB
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => onOpenAdvisoryAttachment(document.id, "inline", document.originalFilename)}
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${document.originalFilename}`}
                          hitSlop={8}
                        >
                          <Feather name="external-link" size={18} color={palette.foreground} />
                        </Pressable>
                        <Pressable
                          onPress={() => onOpenAdvisoryAttachment(document.id, "attachment", document.originalFilename)}
                          accessibilityRole="button"
                          accessibilityLabel={`Download ${document.originalFilename}`}
                          hitSlop={8}
                        >
                          <Feather name="download" size={18} color={palette.foreground} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ))}
              </>
            )}
            {type === "advisory" && (
              <>
                <InfoSection label="PROVISIONAL DIAGNOSIS · (Provided by Seeker Hospital)" value={aggregate.summary.workingDiagnosis} />
                <InfoSection label="PRESENTING COMPLAINT · (Provided by Seeker Hospital)" value={aggregate.summary.presentingComplaint} />
                <InfoSection label="PRESENT ILLNESS · (Provided by Seeker Hospital)" value={aggregate.summary.presentIllness} />
                <Text style={[styles.eyebrow, { color: palette.mutedForeground, marginTop: 6 }]}>CLINICAL DETAILS · (PROVIDED BY SEEKER HOSPITAL)</Text>
                <InfoSection label="EXAMINATION" value={aggregate.summary.examination} />
                <InfoSection label="INVESTIGATIONS" value={aggregate.summary.investigations} />
                <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>The hospital-provided details above are included automatically. Add your own clinical assessment and recommendations below.</Text>
                <TextInput
                  value={advisory}
                  onChangeText={setAdvisory}
                  multiline
                  placeholder="Write your clinical opinion and recommendations…"
                  placeholderTextColor={palette.mutedForeground}
                  style={[styles.longInput, { color: palette.foreground, borderColor: palette.border, backgroundColor: palette.background }]}
                />
                <Pressable
                  onPress={() => void chooseAdvisoryDocument()}
                  disabled={mutation.isPending}
                  accessibilityRole="button"
                  style={[styles.sourceRow, { borderColor: palette.border, opacity: mutation.isPending ? 0.6 : 1 }]}
                >
                  <Feather name="paperclip" size={18} color={palette.foreground} />
                  <Text style={[styles.sourceLabel, { color: palette.foreground, flex: 1 }]}>
                    {advisoryDocument ? "Replace attached file" : "Attach a document or image"}
                  </Text>
                  <Feather name="chevron-right" size={18} color={palette.mutedForeground} />
                </Pressable>
                {advisoryDocument && (
                  <View style={[styles.selectedFile, { backgroundColor: palette.accent }]}>
                    <Feather name="file-text" size={20} color={palette.foreground} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.selectedFileName, { color: palette.foreground }]} numberOfLines={2}>
                        {advisoryDocument.name}
                      </Text>
                      <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>
                        {advisoryDocument.size ? `${(advisoryDocument.size / 1024 / 1024).toFixed(1)} MB · ` : ""}Private to this Case File
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => setAdvisoryDocument(null)}
                      disabled={mutation.isPending}
                      accessibilityRole="button"
                      accessibilityLabel="Remove attached advisory document"
                      hitSlop={8}
                    >
                      <Feather name="x" size={18} color={palette.foreground} />
                    </Pressable>
                  </View>
                )}
                <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>
                  PDF, image, DICOM, DOC, or DOCX · up to 25 MB. You can submit an attachment without typed text.
                </Text>
                <SubmitButton
                  label="Add to Advisory"
                  disabled={!advisory.trim() && !advisoryDocument}
                  pending={mutation.isPending}
                  onPress={() => mutation.mutate()}
                />
              </>
            )}
            {type === "add-vitals" && (
              <>
                <View style={styles.formGrid}>
                  {[
                    ["bp", "BP", "128/82"], ["hr", "Heart rate", "96"], ["rr", "Resp. rate", "18"],
                    ["gcs", "GCS", "14"], ["intake", "Intake (mL)", "800"], ["output", "Output (mL)", "480"], ["urine", "UO (last hour, mL/hr)", "40"],
                  ].map(([key, label, placeholder]) => (
                    <View key={key} style={styles.field}>
                      <Text style={[styles.fieldLabel, { color: palette.mutedForeground }]}>{label}</Text>
                      <TextInput
                        ref={key === "bp" && androidSeekerBp ? bpInputRef : undefined}
                        value={vitalForm[key as keyof typeof vitalForm]}
                        onChangeText={(value) => setVitalForm((current) => ({ ...current, [key]: value }))}
                        placeholder={placeholder}
                        placeholderTextColor={palette.mutedForeground}
                        keyboardType={key === "bp" && !androidSeekerBp ? "numbers-and-punctuation" : "numeric"}
                        onFocus={key === "bp" && androidSeekerBp ? () => setBpFocused(true) : undefined}
                        onBlur={key === "bp" && androidSeekerBp ? () => setBpFocused(false) : undefined}
                        onSelectionChange={key === "bp" && androidSeekerBp
                          ? ({ nativeEvent }) => { bpSelection.current = nativeEvent.selection; }
                          : undefined}
                        style={[styles.fieldInput, { color: palette.foreground, borderColor: palette.border, backgroundColor: palette.background }]}
                      />
                      {key === "bp" && androidSeekerBp && bpFocused && (
                        <Pressable
                          onPress={insertBpSeparator}
                          hitSlop={6}
                          style={[styles.bpSeparatorShortcut, { backgroundColor: palette.accent, borderColor: palette.border }]}
                          accessibilityRole="button"
                          accessibilityLabel="Insert blood pressure separator"
                          testID="bp-insert-separator"
                        >
                          <Text style={[styles.bpSeparatorText, { color: palette.foreground }]}>/</Text>
                        </Pressable>
                      )}
                    </View>
                  ))}
                </View>
                <SubmitButton label="Add to Chart" disabled={!Object.values(vitalForm).some(Boolean)} pending={mutation.isPending} onPress={() => mutation.mutate()} />
              </>
            )}
            {type === "source" && (
              <>
                <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>Choose a source. You can review the file before sending it to this Case File.</Text>
                {attachmentError && <Text style={[styles.uploadError, { color: palette.primary }]} accessibilityRole="alert">{attachmentError}</Text>}
                {([
                  ["camera", "Camera", "camera"],
                  ["image", "Photo Gallery", "photo_gallery"],
                  ["file-text", "Document", "document"],
                  ["film", "Choose video", "video_gallery"],
                  ["video", "Record video", "video_camera"],
                ] as const).map(([icon, label, source]) => (
                  <Pressable key={label} style={[styles.sourceRow, { borderColor: palette.border }]} onPress={() => onChooseAttachment(source)}>
                    <Feather name={icon as keyof typeof Feather.glyphMap} size={20} color={palette.foreground} />
                    <Text style={[styles.sourceLabel, { color: palette.foreground }]}>{label}</Text>
                    <Feather name="chevron-right" size={18} color={palette.mutedForeground} />
                  </Pressable>
                ))}
                <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>Files up to 25 MB · videos up to 75 MB and 2 minutes</Text>
              </>
            )}
            {type === "attach" && attachment && (
              <>
                <View style={[styles.selectedFile, { backgroundColor: palette.accent }]}>
                  <Feather name="file-text" size={22} color={palette.foreground} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.selectedFileName, { color: palette.foreground }]} numberOfLines={2}>{attachment.name}</Text>
                    <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>
                      {attachment.size ? `${(attachment.size / 1024 / 1024).toFixed(1)} MB · ` : ""}{attachment.source === "photo_gallery" ? "Photo Gallery" : attachment.source === "camera" ? "Camera" : "Document"}
                    </Text>
                  </View>
                </View>
                {isVideoDraft(attachment) && (
                  <View style={{ gap: 8 }}>
                    <CaseFileVideo uri={attachment.uri} />
                    <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>Review video · {Math.floor((attachment.durationSeconds || 0) / 60)}:{String(Math.floor((attachment.durationSeconds || 0) % 60)).padStart(2, "0")} · Tap play before sending</Text>
                  </View>
                )}
                {seeker && (
                  <>
                    <Text style={[styles.fieldLabel, { color: palette.mutedForeground }]}>FILE CATEGORY</Text>
                    <View style={styles.categoryRow}>
                      {CATEGORY_LABELS.map(({ label, value }) => (
                        <Pressable
                          key={value}
                          onPress={() => onCategoryChange(value)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: attachmentCategory === value }}
                          style={[styles.categoryChip, { backgroundColor: attachmentCategory === value ? palette.foreground : palette.accent }]}
                        >
                          <Text style={[styles.categoryText, { color: attachmentCategory === value ? palette.card : palette.foreground }]}>{label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                )}
                {attachmentError && <Text style={[styles.uploadError, { color: palette.primary }]} accessibilityRole="alert">{attachmentError}</Text>}
                <SubmitButton label={uploading ? "Uploading…" : "Send to Case File"} disabled={seeker && !attachmentCategory} pending={uploading} onPress={onSendAttachment} />
                <Pressable onPress={onClose} disabled={uploading} style={styles.cancelAttachment}>
                  <Text style={[styles.sheetHint, { color: palette.mutedForeground }]}>Cancel</Text>
                </Pressable>
              </>
            )}
          </KeyboardAwareScrollViewCompat>
        </View>
      </View>
    </Modal>
  );
}

function InfoSection({ label, value, warning }: { label: string; value?: string | null; warning?: boolean }) {
  const palette = useColors();
  return (
    <View style={styles.infoSection}>
      <Text style={[styles.eyebrow, { color: palette.mutedForeground }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: warning && value ? palette.primary : palette.foreground }]}>{value || "Not recorded"}</Text>
    </View>
  );
}

function ClinicalTagSection({
  label,
  value,
  emptyState,
  warning,
}: {
  label: string;
  value?: string | null;
  emptyState: string;
  warning?: boolean;
}) {
  const palette = useColors();
  const entries = getComorbidityEntries(value);
  return (
    <View style={styles.infoSection}>
      <Text style={[styles.eyebrow, { color: palette.mutedForeground }]}>{label}</Text>
      {entries.length > 0 ? (
        <View style={styles.profileTags}>
          {entries.map((entry, index) => (
            <View
              key={`${entry}-${index}`}
              style={[
                styles.profileTag,
                {
                  backgroundColor: warning ? palette.redTint : palette.plumTint,
                  borderColor: warning ? palette.destructive : palette.quiet,
                },
              ]}
            >
              <Text style={[styles.profileTagText, { color: warning ? palette.destructive : palette.quiet }]}>{entry}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={[styles.infoValue, { color: palette.mutedForeground }]}>{emptyState}</Text>
      )}
    </View>
  );
}

function SubmitButton({ label, disabled, pending, onPress }: { label: string; disabled: boolean; pending: boolean; onPress: () => void }) {
  const palette = useColors();
  return (
    <Pressable disabled={disabled || pending} onPress={onPress} style={[styles.submit, { backgroundColor: disabled ? palette.muted : palette.primary }]}>
      {pending ? <ActivityIndicator color="#FFFFFF" /> : <Text style={[styles.submitText, { color: disabled ? palette.mutedForeground : "#FFFFFF" }]}>{label}</Text>}
    </Pressable>
  );
}

function StateView({ loading, label, retry }: { loading?: boolean; label: string; retry?: () => void }) {
  const palette = useColors();
  if (!loading) {
    return (
      <View style={[styles.state, { backgroundColor: palette.background }]}>
        <StateCard
          variant="error"
          icon="folder"
          title={label}
          message="Check your connection and try again."
          actionLabel={retry ? "Retry" : undefined}
          onAction={retry}
          style={styles.stateCard}
        />
      </View>
    );
  }

  return (
    <View style={[styles.state, { backgroundColor: palette.background }]}>
      <View style={[styles.stateSkeletonTop, { backgroundColor: palette.card }]}>
        <SkeletonBlock width={40} height={40} radius={14} />
        <View style={styles.stateSkeletonTitle}>
          <SkeletonBlock width="62%" height={14} />
          <SkeletonBlock width="42%" height={11} />
        </View>
      </View>
      <View style={styles.stateSkeletonVitals}>
        <SkeletonBlock width="100%" height={70} radius={16} />
      </View>
      <View style={styles.stateSkeletonMessages}>
        <SkeletonBlock width="73%" height={58} radius={18} />
        <SkeletonBlock width="61%" height={58} radius={18} style={styles.stateSkeletonOwn} />
        <SkeletonBlock width="78%" height={58} radius={18} />
      </View>
      <Text style={[styles.stateLabel, { color: palette.foreground }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", minHeight: 84, paddingHorizontal: 12, paddingBottom: 14, gap: 8, borderBottomLeftRadius: 22, borderBottomRightRadius: 22 },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,.15)" },
  identity: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minWidth: 0, paddingVertical: 4 },
  patientBadge: { width: 44, height: 44, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,.17)" },
  patientBadgeText: { fontSize: 13, color: "#FFFFFF", fontFamily: "Sora_600SemiBold" },
  patientName: { fontSize: 15, color: "#FFFFFF", fontFamily: "Sora_600SemiBold" },
  patientMeta: { fontSize: 10, color: "rgba(255,255,255,.8)", marginTop: 2, fontFamily: "Inter_400Regular" },
  headerStatus: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  headerStatusText: { fontSize: 9, fontFamily: "Inter_600SemiBold" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerAction: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,.15)" },
  statusBar: { height: 34, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusLabel: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  readOnly: { marginLeft: "auto", fontSize: 11, fontFamily: "Inter_500Medium" },
  followUp: { fontSize: 12, fontFamily: "Inter_700Bold", marginLeft: 5 },
  callError: { paddingHorizontal: 16, paddingVertical: 7, fontSize: 11, fontFamily: "Inter_500Medium" },
  clinicalContext: { borderBottomWidth: StyleSheet.hairlineWidth },
  conditionRow: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  conditionChevron: { minHeight: 44, width: 36, alignItems: "center", justifyContent: "center" },
  contextEmpty: { marginHorizontal: 14, marginTop: 6, fontSize: 11, fontFamily: "Inter_400Regular" },
  chips: { paddingHorizontal: 14, paddingVertical: 8, gap: 6, alignItems: "center" },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 5, maxWidth: 240 },
  chipText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  complaint: { minHeight: 53, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 10 },
  complaintIcon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  eyebrow: { fontSize: 8, letterSpacing: 1, fontFamily: "Inter_700Bold" },
  complaintText: { fontSize: 12, lineHeight: 16, marginTop: 2, fontFamily: "Inter_600SemiBold" },
  vitalsDock: { borderBottomWidth: 1, paddingLeft: 14, paddingRight: 12, paddingTop: 4, paddingBottom: 7 },
  vitalsHeadingRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 33 },
  compactVitalsHeadingRow: { paddingRight: 120 },
  vitalsHeading: { flex: 1, minWidth: 0 },
  vitalsTitle: { flexDirection: "row", alignItems: "center", gap: 7 },
  vitalsRecordedTime: { fontSize: 9, fontFamily: "Inter_400Regular", marginTop: 3 },
  vitalTimeQualifier: { fontSize: 8, fontFamily: "Inter_400Regular", textAlign: "center" },
  vitalHeaderActions: { flexDirection: "row", alignItems: "center", gap: 5 },
  compactVitalHeaderActions: { position: "absolute", top: 0, right: 12, height: 44, zIndex: 1 },
  chartButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  freshness: { width: 7, height: 7, borderRadius: 4 },
  chartLink: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  vitalStrip: { flexDirection: "row", alignItems: "stretch", gap: 5, paddingRight: 12, paddingBottom: 2 },
  vitalGrid: { flexDirection: "row", marginTop: 7 },
  vitalCell: { flex: 1, minWidth: 0, paddingHorizontal: 2, borderRadius: designTokens.radius.pill, justifyContent: "center" },
  vitalUrineCell: { flexDirection: "column", gap: 0 },
  vitalLabel: { fontSize: 9, fontFamily: "Inter_700Bold", letterSpacing: 0.4 },
  vitalValue: { fontSize: 13, marginTop: 2, fontFamily: "Sora_600SemiBold" },
  vitalDetail: { fontSize: 8, lineHeight: 11, marginTop: 2, fontFamily: "Inter_400Regular" },
  addVital: { width: 44, height: 44, borderRadius: 22, overflow: "hidden", marginLeft: 2 },
  addVitalGradient: { flex: 1, alignItems: "center", justifyContent: "center" },
  compactAddVital: { alignItems: "center", justifyContent: "center" },
  compactAddVitalGradient: { flex: 0, width: 32, height: 32, borderRadius: 16 },
  bookingUploadQueue: { marginHorizontal: 14, marginTop: 8, marginBottom: 6, padding: 11, borderWidth: 1, borderRadius: 14, gap: 7 },
  bookingUploadTitle: { fontSize: 11, fontFamily: "Inter_700Bold" },
  bookingUploadRow: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 7 },
  bookingUploadName: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  bookingUploadStatus: { fontSize: 10, marginTop: 2, fontFamily: "Inter_400Regular" },
  bookingUploadAction: { minHeight: 36, minWidth: 42, alignItems: "center", justifyContent: "center", paddingHorizontal: 7 },
  bookingUploadActionText: { fontSize: 11, fontFamily: "Inter_700Bold" },
  chat: { flex: 1 },
  chatContent: { paddingHorizontal: 16, paddingVertical: 12, gap: 11 },
  dateDivider: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 6 },
  dateLine: { height: StyleSheet.hairlineWidth, width: 42 },
  dateText: { fontSize: 9, letterSpacing: 0.5, fontFamily: "Inter_500Medium" },
  messageRow: { marginVertical: 4 },
  messageContent: { width: "86%", alignSelf: "flex-start" },
  messageContentOwn: { alignSelf: "flex-end" },
  senderLine: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 4, marginLeft: 4 },
  senderLineOwn: { marginRight: 4, marginLeft: 0 },
  senderAvatar: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  senderInitials: { fontSize: 8, fontFamily: "Inter_700Bold" },
  senderLabel: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  bubble: { maxWidth: "100%", borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, ...cardShadow },
  ownBubble: { borderColor: "transparent", borderTopRightRadius: 5, borderTopLeftRadius: 18, borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  otherBubble: { borderTopLeftRadius: 5, borderTopRightRadius: 18, borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  advisoryHeading: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 7 },
  advisoryTitle: { fontSize: 11, fontFamily: "Inter_700Bold" },
  signedBadge: { marginLeft: "auto", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  signedBadgeText: { fontSize: 8, fontFamily: "Inter_700Bold" },
  messageText: { fontSize: 13, lineHeight: 20, fontFamily: "Inter_400Regular" },
  advisoryFooter: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8 },
  advisoryMeta: { fontSize: 9, fontFamily: "Inter_500Medium" },
  fullAdvisory: { marginLeft: "auto", fontSize: 9, fontFamily: "Inter_600SemiBold", textDecorationLine: "underline" },
  messageTime: { fontSize: 10, marginTop: 6, alignSelf: "flex-end", fontFamily: "Inter_400Regular" },
  emptyChat: { alignItems: "center", paddingVertical: 54, gap: 8 },
  emptyChatTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  emptyChatText: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_400Regular", textAlign: "center", maxWidth: 270 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 7, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, ...cardShadow },
  composeIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  messageInput: { flex: 1, minHeight: 44, maxHeight: 100, borderRadius: 22, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, fontSize: 13, fontFamily: "Inter_400Regular" },
  send: { width: 44, height: 44, borderRadius: 22, overflow: "hidden" },
  sendGradient: { flex: 1, alignItems: "center", justifyContent: "center" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,.36)", justifyContent: "flex-end" },
  sheet: { maxHeight: "82%", borderTopLeftRadius: designTokens.radius.sheet, borderTopRightRadius: designTokens.radius.sheet, overflow: "hidden" },
  sheetHeader: { paddingHorizontal: 18, paddingVertical: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth },
  sheetTitle: { fontSize: 18, fontFamily: "Sora_600SemiBold" },
  providerClinicalDetailsHeading: { fontSize: 16, fontFamily: "Sora_600SemiBold" },
  sheetSubtitle: { fontSize: 11, marginTop: 2, fontFamily: "Inter_400Regular" },
  sheetContent: { padding: 18, gap: 18 },
  infoSection: { gap: 6 },
  infoValue: { fontSize: 14, lineHeight: 21, fontFamily: "Inter_500Medium" },
  profileGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  profileCell: { width: "47%" },
  profileTags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  profileTag: { borderWidth: 1, borderRadius: 13, paddingHorizontal: 9, paddingVertical: 5 },
  profileTagText: { fontSize: 11, lineHeight: 15, fontFamily: "Inter_600SemiBold" },
  profileNote: { borderWidth: 1, borderRadius: 12, padding: 12 },
  profileNoteText: { fontSize: 11, lineHeight: 16, fontFamily: "Inter_400Regular" },
  primaryOutline: { height: 48, borderRadius: 13, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14 },
  primaryOutlineText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  flowsheet: { borderWidth: 1, borderRadius: 12, overflow: "hidden", minWidth: 620 },
  flowRow: { flexDirection: "row", minHeight: 44, alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth },
  flowHeader: { borderTopWidth: 0 },
  flowHead: { width: 100, paddingHorizontal: 8, fontSize: 9, fontFamily: "Inter_700Bold" },
  flowCell: { width: 100, paddingHorizontal: 8, fontSize: 11, fontFamily: "Inter_500Medium" },
  noData: { padding: 30, textAlign: "center", fontSize: 13 },
  disclaimer: { fontSize: 11, lineHeight: 17, padding: 12, borderWidth: 1, borderRadius: 10, fontFamily: "Inter_400Regular" },
  trailEntry: { borderLeftWidth: 2, paddingLeft: 12, gap: 6 },
  trailTime: { fontSize: 10, fontFamily: "Inter_500Medium" },
  trailText: { fontSize: 14, lineHeight: 21, fontFamily: "Inter_400Regular" },
  sheetHint: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_400Regular" },
  longInput: { minHeight: 150, borderWidth: 1, borderRadius: 13, padding: 13, textAlignVertical: "top", fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular" },
  submit: { height: 50, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  submitText: { fontSize: 14, fontFamily: "Inter_700Bold" },
  formGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  field: { width: "47%", gap: 5 },
  fieldLabel: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  fieldInput: { height: 44, borderRadius: 10, borderWidth: 1, paddingHorizontal: 11, fontSize: 14, fontFamily: "Inter_500Medium" },
  bpSeparatorShortcut: { position: "absolute", right: 6, bottom: 6, width: 32, height: 32, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  bpSeparatorText: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  sourceRow: { borderWidth: 1, borderRadius: 12, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  sourceLabel: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  selectedFile: { borderRadius: 12, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  selectedFileName: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  uploadError: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_500Medium" },
  cancelAttachment: { alignItems: "center", padding: 8 },
  categoryRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  categoryChip: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  categoryText: { fontSize: 11, fontFamily: "Inter_500Medium" },
  state: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  stateLabel: { fontSize: 14, fontFamily: "Inter_500Medium", textAlign: "center" },
  retry: { fontSize: 13, fontFamily: "Inter_700Bold", padding: 8 },
  stateCard: { width: "100%", maxWidth: 360 },
  stateSkeletonTop: { width: "100%", maxWidth: 360, flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderRadius: 18 },
  stateSkeletonTitle: { flex: 1, gap: 8 },
  stateSkeletonVitals: { width: "100%", maxWidth: 360, marginTop: 4 },
  stateSkeletonMessages: { width: "100%", maxWidth: 360, gap: 10, marginTop: 10 },
  stateSkeletonOwn: { alignSelf: "flex-end" },
});