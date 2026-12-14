import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useAdaptivePollInterval } from "@/hooks/use-adaptive-poll-interval";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  getBookingPatientRecord,
  getCaseFileMessages,
  getGetBookingPatientRecordQueryKey,
  getGetCaseFileAdvisoriesQueryKey,
  getGetCaseFileMessagesQueryKey,
  getGetCaseFileQueryKey,
  getGetCaseFileVitalsQueryKey,
  getGetPortalNotificationsQueryKey,
  getListCallbackDeviceRemindersQueryKey,
  getListConsultationDevicesQueryKey,
  useAssignConsultationCallbackDevice,
  useCreateCaseFileMessage,
  useCreateCaseFileVital,
  useGetCaseFile,
  useGetCaseFileAdvisories,
  useGetCaseFileVitals,
  useListConsultationDevices,
  useSubmitCaseFileAdvisory,
  useUpdateCaseFileFollowUpAccess,
} from "@workspace/api-client-react";
import type {
  BookingPatientConsultation,
  CaseFileAdvisory,
  CaseFileAggregate,
  CaseFileMessage,
} from "@workspace/api-client-react";
import { useCallEvents, type CallEvent } from "@/hooks/use-call-events";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { getWebCaseFileAttachmentAccess } from "@/lib/case-file-attachment-access";
import { getCaseFileMessagePresentation } from "@/lib/case-file-message-presentation";
import { CaseFileChatMedia } from "@/components/case-file-chat-media";
import { DocumentShareConfirmation } from "@/components/document-share-confirmation";
import { useBookingAttachmentUploads, type ChatAttachmentUploadItem } from "@/contexts/BookingAttachmentUploadContext";
import { PortalNotificationsMenu } from "@/components/portal-notifications-menu";
import { consultationCallsAvailable } from "@/lib/consultation-call-lifecycle";
import {
  Activity, AlertCircle, ArrowLeft, ArrowUpRight, Check,
  ChevronRight, Download, FileText, FlaskConical, Heart, Image as ImageIcon,
  LockKeyhole, MessageSquareText, Paperclip, Phone, Plus, RefreshCw, Send,
  ShieldCheck, Stethoscope, Upload, UserRound, Video, X,
} from "lucide-react";
import "./clinical-case-file.css";

type DialogView = "summary" | "profile" | "history" | "flowsheet" | "vitals" | "advisory" | "callback" | "source" | null;
type FeedItem =
  | { type: "message"; id: string; at: string; message: CaseFileMessage }
  | { type: "upload"; id: string; at: string; upload: ChatAttachmentUploadItem }
  | { type: "advisory"; id: string; at: string; advisory: CaseFileAdvisory };
type VitalDraft = {
  systolicBp: string;
  diastolicBp: string;
  heartRate: string;
  respiratoryRate: string;
  intake: string;
  output: string;
  hourlyUrineOutput: string;
  gcs: string;
};
type PendingAttachmentShare = {
  file: File;
  category: string;
  source: "camera" | "photo_gallery" | "document";
  bookingUploadId?: string;
  bookingId?: string;
  senderUserId?: string;
};

const emptyVitalDraft: VitalDraft = {
  systolicBp: "", diastolicBp: "", heartRate: "", respiratoryRate: "",
  intake: "", output: "", hourlyUrineOutput: "", gcs: "",
};

const categories = [
  ["lab", "Lab"],
  ["radiology", "Radiology"],
  ["treatment_chart", "Treatment Chart"],
  ["general", "General"],
] as const;

function splitValues(value?: string | null) {
  return (value || "").split(/\r\n|\n|\r|[,;]\s*/).map((part) => part.trim()).filter(Boolean);
}

function formatDate(value?: string | null, pattern: "date" | "time" | "stamp" = "stamp") {
  if (!value) return "Time not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time not recorded";
  if (pattern === "date") return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  if (pattern === "time") return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function vitalValue(value: number | null | undefined, suffix = "") {
  return value == null ? "—" : `${value}${suffix}`;
}

function recordsScopeCopy(scope?: string) {
  if (scope === "hospital") return "Records linked to this hospital and verified patient identity.";
  if (scope === "provider-participant") return "Only consultations involving this provider organization are shown. This is not a cross-provider record.";
  if (scope === "legacy-booking") return "This booking has no verified patient link. No past records were guessed or matched.";
  return "Loading the records visible to this participant…";
}

function visibleStatus(status: string) {
  return status.replace(/[_-]/g, " ");
}

function PrivateAttachmentButton({
  bookingId,
  attachmentId,
  filename,
}: {
  bookingId: string;
  attachmentId: string;
  filename?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const download = async () => {
    if (busy) return;
    const tab = window.open("", "_blank");
    if (!tab) {
      setError("Your browser blocked the secure download window. Allow pop-ups and try again.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await getWebCaseFileAttachmentAccess(bookingId, attachmentId, "attachment");
      tab.location.replace(result.url);
    } catch (cause) {
      tab?.close();
      setError(cause instanceof Error ? cause.message : "Could not open this file.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-flex max-w-full flex-col">
      <button className="cf-attachment" type="button" onClick={() => void download()} disabled={busy}>
        <Download size={14} aria-hidden="true" />
        <span>{busy ? "Preparing secure download…" : filename || "Download signed PDF"}</span>
      </button>
      {error && <small className="mt-1 text-xs text-destructive" role="alert">{error}</small>}
    </span>
  );
}

function CaseFileLoading() {
  return (
    <div className="clinical-case-file min-h-[100dvh] px-4 py-6">
      <div className="mx-auto grid max-w-5xl gap-4">
        <div className="cf-skeleton-line w-44" />
        <div className="cf-panel p-5">
          <div className="cf-skeleton-line w-56" />
          <div className="cf-skeleton-line mt-3 w-2/3" />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="cf-panel h-64 p-5"><div className="cf-skeleton-line w-40" /></div>
          <div className="cf-panel h-64 p-5"><div className="cf-skeleton-line w-40" /></div>
        </div>
      </div>
    </div>
  );
}

export default function ClinicalCaseFile({ bookingId, isConsultantProvider }: { bookingId: string; isConsultantProvider: boolean }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const bookingAttachmentUploads = useBookingAttachmentUploads();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [dialog, setDialog] = useState<DialogView>(null);
  const [providerCallEmbed] = useState(() => {
    if (typeof window === "undefined" || window.parent === window) return false;
    const params = new URLSearchParams(window.location.search);
    return window.name === "perfusion-clinical-workspace"
      && params.get("clinicalEmbed") === "1"
      && params.get("callWorkspace") === "provider";
  });
  const [inCallChatFocused, setInCallChatFocused] = useState(() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    return window.name === "perfusion-clinical-workspace"
      && params.get("clinicalEmbed") === "1"
      && params.get("focus") === "chat";
  });
  const [messageDraft, setMessageDraft] = useState("");
  const [advisoryDraft, setAdvisoryDraft] = useState("");
  const [vitalDraft, setVitalDraft] = useState<VitalDraft>(emptyVitalDraft);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [callStarting, setCallStarting] = useState(false);
  const callStartingRef = useRef(false);
  const [attachSource, setAttachSource] = useState<"camera" | "photo_gallery" | "document">("document");
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachPreviewUrl, setAttachPreviewUrl] = useState<string | null>(null);
  const [attachCategory, setAttachCategory] = useState<string>("");
  const [attachChecking, setAttachChecking] = useState(false);
  const [pendingAttachmentShare, setPendingAttachmentShare] = useState<PendingAttachmentShare | null>(null);
  const attachmentScope = `${user?.id ?? ""}\0${bookingId}`;
  const attachmentScopeRef = useRef(attachmentScope);
  attachmentScopeRef.current = attachmentScope;
  useEffect(() => {
    setAttachFile(null);
    setAttachCategory("");
    setAttachChecking(false);
    setPendingAttachmentShare(null);
  }, [attachmentScope]);
  const bookingUploadItems = useMemo(
    () => bookingAttachmentUploads.items.filter((item) => item.bookingId === bookingId),
    [bookingAttachmentUploads.items, bookingId],
  );
  const bookingUploadActive = bookingUploadItems.some((item) => item.status === "uploading");
  const chatUploadItems = useMemo(
    () => bookingAttachmentUploads.chatItems.filter((item) => item.bookingId === bookingId
      && item.senderUserId === user?.id && !item.message),
    [bookingAttachmentUploads.chatItems, bookingId, user?.id],
  );
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const documentInput = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastMessageIdRef = useRef<string | null>(null);
  const isProvider = user?.role === "provider" && isConsultantProvider;
  const isSeeker = user?.role === "care_seeker";
  const inCallProviderWorkspace = isProvider && providerCallEmbed;
  const returnPath = isProvider ? "/provider/bookings" : "/user/orders";
  const rawBookingId = useMemo(() => {
    try {
      return decodeURIComponent(bookingId);
    } catch {
      return bookingId;
    }
  }, [bookingId]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const hadDarkClass = root.classList.contains("dark");
    const bodyHadDarkClass = body.classList.contains("dark");
    const priorColorScheme = root.style.colorScheme;
    root.classList.add("perf-clinical-light");
    root.classList.remove("dark");
    body.classList.remove("dark");
    root.style.colorScheme = "light";
    return () => {
      root.classList.remove("perf-clinical-light");
      root.style.colorScheme = priorColorScheme;
      if (hadDarkClass) root.classList.add("dark");
      else root.classList.remove("dark");
      if (bodyHadDarkClass) body.classList.add("dark");
      else body.classList.remove("dark");
    };
  }, []);

  useEffect(() => {
    if (window.name !== "perfusion-clinical-workspace") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("clinicalEmbed") !== "1") return;

    const switchWorkspace = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin
        || event.source !== window.parent
        || event.data?.type !== "PERFUSION_CLINICAL_TAB"
      ) return;
      setInCallChatFocused(event.data.tab === "chat");
    };

    window.addEventListener("message", switchWorkspace);
    window.parent.postMessage({ type: "PERFUSION_CLINICAL_READY" }, window.location.origin);
    return () => window.removeEventListener("message", switchWorkspace);
  }, []);

  useEffect(() => {
    if (!attachFile?.type.startsWith("image/")) {
      setAttachPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(attachFile);
    setAttachPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [attachFile]);

  const pollInterval = useAdaptivePollInterval(15_000, !!bookingId);
  const caseFileQuery = useGetCaseFile(bookingId, {
    query: {
      enabled: !!bookingId,
      queryKey: getGetCaseFileQueryKey(bookingId),
      refetchInterval: pollInterval,
      refetchOnWindowFocus: true,
    },
  });
  const caseFile = caseFileQuery.data as CaseFileAggregate | undefined;
  const caps = caseFile?.capabilities;
  const readOnly = !!caps?.readOnly || ["completed", "cancelled", "missed", "rejected", "expired"].includes(caseFile?.booking.status || "");

  const {
    data: messagePages,
    isLoading: messagesLoading,
    isError: messagesError,
    error: messagesErrorDetails,
    refetch: refetchMessages,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: getGetCaseFileMessagesQueryKey(bookingId),
    queryFn: ({ pageParam }) => getCaseFileMessages(bookingId, { cursor: pageParam as string | undefined, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor || undefined,
    enabled: !!bookingId,
    refetchInterval: pollInterval,
    refetchOnWindowFocus: true,
  });
  const vitalsQuery = useGetCaseFileVitals(bookingId, {
    query: {
      enabled: !!bookingId,
      queryKey: getGetCaseFileVitalsQueryKey(bookingId),
      refetchInterval: pollInterval,
      refetchOnWindowFocus: true,
    },
  });
  const advisoriesQuery = useGetCaseFileAdvisories(bookingId, {
    query: {
      enabled: !!bookingId,
      queryKey: getGetCaseFileAdvisoriesQueryKey(bookingId),
      refetchInterval: pollInterval,
      refetchOnWindowFocus: true,
    },
  });
  const patientRecordQuery = useInfiniteQuery({
    queryKey: getGetBookingPatientRecordQueryKey(bookingId),
    queryFn: ({ pageParam }) => getBookingPatientRecord(bookingId, pageParam ? { cursor: pageParam as string } : undefined),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor || undefined,
    enabled: !!bookingId,
    staleTime: 30000,
    refetchOnWindowFocus: true,
  });
  const callbackDevicesQuery = useListConsultationDevices({
    query: {
      queryKey: [...getListConsultationDevicesQueryKey(), user?.id],
      enabled: isSeeker && !!caps?.canManageCallbackDevice,
      refetchOnWindowFocus: true,
      refetchInterval: 60000,
      staleTime: 0,
    },
  });
  const eligibleCallbackDevices = useMemo(
    () => (callbackDevicesQuery.data ?? []).filter((device) => !!device.installationId?.trim() && !!device.staffName?.trim()),
    [callbackDevicesQuery.data],
  );
  const patientRecord = patientRecordQuery.data?.pages[0];
  const consultations = useMemo(
    () => (patientRecordQuery.data?.pages.flatMap((page) => page.consultations) ?? []).filter((record) => record.id !== rawBookingId),
    [patientRecordQuery.data, rawBookingId],
  );
  const caseMessages = useMemo(() => {
    const all = messagePages?.pages.flatMap((page) => page.messages) ?? [];
    return bookingAttachmentUploads.reconcileChatMessages(bookingId, all)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [messagePages, bookingId, bookingAttachmentUploads.reconcileChatMessages]);
  const caseAdvisories = advisoriesQuery.data ?? [];
  const caseVitals = vitalsQuery.data ?? [];
  const callbackDevice = caseFile?.booking.callbackDevice;
  const name = patientRecord?.patient.fullName || caseFile?.booking.patientName || "Patient record";
  const age = patientRecord?.patient.age ?? caseFile?.booking.patientAge ?? null;
  const sex = patientRecord?.patient.sex || caseFile?.booking.patientGender || "";
  const hospital = caseFile?.booking.seekerHospitalName || "Hospital not recorded";
  const location = caseFile?.booking.seekerHospitalLocation;
  const allergies = splitValues(caseFile?.summary.allergies);
  const comorbidities = splitValues(caseFile?.summary.comorbidities);
  const latestVitals = caseFile?.latestVitals || (caseVitals.length ? [...caseVitals].sort((a, b) => new Date(b.observedAt).getTime() - new Date(a.observedAt).getTime())[0] : null);
  const vitalsFreshness = caseFile?.latestVitalsFreshness || "unknown";

  const sendMessageMutation = useCreateCaseFileMessage({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetCaseFileMessagesQueryKey(bookingId) }),
    },
  });
  const addVitalMutation = useCreateCaseFileVital({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetCaseFileVitalsQueryKey(bookingId) });
        queryClient.invalidateQueries({ queryKey: getGetCaseFileQueryKey(bookingId) });
      },
    },
  });
  const advisoryMutation = useSubmitCaseFileAdvisory({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetCaseFileAdvisoriesQueryKey(bookingId) });
        queryClient.invalidateQueries({ queryKey: getGetCaseFileMessagesQueryKey(bookingId) });
        queryClient.invalidateQueries({ queryKey: getGetCaseFileQueryKey(bookingId) });
      },
    },
  });
  const followUpMutation = useUpdateCaseFileFollowUpAccess({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetCaseFileQueryKey(bookingId) }),
    },
  });
  const assignDeviceMutation = useAssignConsultationCallbackDevice({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetCaseFileQueryKey(bookingId) });
        queryClient.invalidateQueries({ queryKey: getListCallbackDeviceRemindersQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetPortalNotificationsQueryKey() });
        setDialog(null);
        toast({ title: "Call-back device confirmed" });
      },
      onError: (error) => toast({ title: "Could not confirm device", description: error.message, variant: "destructive" }),
    },
  });

  useCallEvents(
    (event: CallEvent) => {
      if (event.bookingId !== rawBookingId) return;
      if (event.type === "document_uploaded" || event.type === "case_file_updated") {
        queryClient.invalidateQueries({ queryKey: getGetCaseFileQueryKey(bookingId) });
        queryClient.invalidateQueries({ queryKey: getGetCaseFileMessagesQueryKey(bookingId) });
        queryClient.invalidateQueries({ queryKey: getGetCaseFileVitalsQueryKey(bookingId) });
        queryClient.invalidateQueries({ queryKey: getGetCaseFileAdvisoriesQueryKey(bookingId) });
        queryClient.invalidateQueries({ queryKey: getGetBookingPatientRecordQueryKey(bookingId) });
      }
    },
    () => {
      queryClient.invalidateQueries({ queryKey: getGetCaseFileQueryKey(bookingId) });
      queryClient.invalidateQueries({ queryKey: getGetCaseFileMessagesQueryKey(bookingId) });
      queryClient.invalidateQueries({ queryKey: getGetCaseFileVitalsQueryKey(bookingId) });
      queryClient.invalidateQueries({ queryKey: getGetCaseFileAdvisoriesQueryKey(bookingId) });
      queryClient.invalidateQueries({ queryKey: getGetBookingPatientRecordQueryKey(bookingId) });
    },
  );

  useEffect(() => {
    const lastMessage = caseMessages[caseMessages.length - 1];
    const lastUpload = chatUploadItems[chatUploadItems.length - 1];
    const latest = lastUpload && (!lastMessage || lastUpload.createdAt >= lastMessage.createdAt)
      ? lastUpload : lastMessage;
    if (latest && latest.id !== lastMessageIdRef.current) {
      lastMessageIdRef.current = latest.id;
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [caseMessages, chatUploadItems]);

  if (caseFileQuery.isLoading) return <CaseFileLoading />;
  if (caseFileQuery.isError || !caseFile) {
    return (
      <div className="clinical-case-file min-h-[100dvh] px-4 py-12">
        <div className="cf-panel mx-auto max-w-lg p-7 text-center">
          <AlertCircle className="mx-auto mb-3 text-[#C94B33]" size={24} />
          <h1 className="cf-error-title">Case File unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">The Case File could not be loaded. Nothing was changed or lost by opening this screen. Retry to check again.</p>
          <button className="cf-primary-button mx-auto mt-5" type="button" onClick={() => void caseFileQuery.refetch()}><RefreshCw size={14} /> Try again</button>
        </div>
      </div>
    );
  }

  const isCurrentlyOngoing = caseFile.booking.postRxCallsEnabled || caseFile.booking.postRxVideoEnabled;
  const consultationClosed = ["completed", "cancelled", "missed", "rejected", "expired"].includes(caseFile.booking.status);
  const callbackAssigned = !!callbackDevice?.deviceId;
  const lifecycleAllowsCalls = consultationCallsAvailable(caseFile.booking);
  const callAvailable = isProvider && lifecycleAllowsCalls && caps?.callsEnabled && callbackAssigned;
  const videoAvailable = isProvider && lifecycleAllowsCalls && caps?.videoEnabled && callbackAssigned;
  const callReason = consultationClosed
    ? "Consultation closed."
    : !callbackAssigned
    ? "No call-back device is assigned to this consultation."
    : !callAvailable
      ? "Calling is not enabled for this consultation at this time."
      : "";
  const videoReason = consultationClosed
    ? "Consultation closed."
    : !callbackAssigned
    ? "No call-back device is assigned to this consultation."
    : !videoAvailable
      ? "Video is not enabled for this consultation at this time."
      : "";

  const startCall = async (type: "voice" | "video") => {
    const enabled = type === "video" ? videoAvailable : callAvailable;
    if (!enabled || callStartingRef.current) return;
    callStartingRef.current = true;
    setCallStarting(true);
    try {
      // Both call types ring here; initiated=true prevents the room from ringing again.
      const response = await apiRequest("POST", `/api/call/ring/${encodeURIComponent(rawBookingId)}`, { callType: type });
      const result = await response.json();
      const roomId = result?.session?.videoRoomUrl;
      if (typeof roomId !== "string" || !roomId.trim()) {
        toast({ title: "Call unavailable", description: "This consultation has no call room.", variant: "destructive" });
        return;
      }
      const params = new URLSearchParams({
        returnTo: `/case-file/${encodeURIComponent(rawBookingId)}`,
        initiated: "true",
      });
      if (type === "voice") params.set("voice", "true");
      navigate(`/video/${encodeURIComponent(roomId)}?${params.toString()}`);
    } catch (error) {
      toast({ title: "Could not start call", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
    } finally {
      callStartingRef.current = false;
      setCallStarting(false);
    }
  };

  const displayedAdvisoryIds = new Set(caseAdvisories.map((advisory) => advisory.id));
  const feedItems: FeedItem[] = [
    ...chatUploadItems.map((upload) => ({ type: "upload" as const, id: upload.id, at: upload.createdAt, upload })),
    ...caseMessages
      .filter((message) => !["advisory", "clinical_advisory"].includes(message.kind))
      .flatMap((message) => {
        const presentation = getCaseFileMessagePresentation(message);
        if (presentation.isAdvisoryReference && (
          (presentation.advisoryId && displayedAdvisoryIds.has(presentation.advisoryId))
          || (!presentation.body && !message.attachment)
        )) return [];
        return [{
          type: "message" as const,
          id: `message-${message.id}`,
          at: message.createdAt,
          message: { ...message, body: presentation.body },
        }];
      }),
    ...caseAdvisories.map((advisory) => ({ type: "advisory" as const, id: `advisory-${advisory.id}`, at: advisory.authoredAt, advisory })),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  const handleMessageSend = () => {
    const body = messageDraft.trim();
    if (!body || sendMessageMutation.isPending || !caps?.canMessage || readOnly) return;
    sendMessageMutation.mutate({ bookingId, data: { body } }, {
      onSuccess: () => setMessageDraft(""),
      onError: (error) => toast({ title: "Message not sent", description: error.message, variant: "destructive" }),
    });
  };

  const clearAttachment = () => {
    setAttachFile(null);
    setAttachCategory("");
    if (cameraInput.current) cameraInput.current.value = "";
    if (galleryInput.current) galleryInput.current.value = "";
    if (documentInput.current) documentInput.current.value = "";
  };

  const measureDuration = (file: File) => new Promise<number>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      resolve(video.duration);
      URL.revokeObjectURL(objectUrl);
    };
    video.onerror = () => {
      reject(new Error("Could not read the video duration."));
      URL.revokeObjectURL(objectUrl);
    };
    video.src = objectUrl;
  });

  const handleFilePick = async (file?: File) => {
    if (!file) return;
    const selectionScope = attachmentScope;
    if (selectionScope !== attachmentScopeRef.current) return;
    const isVideo = file.type.startsWith("video/") || /\.(mp4|mov|webm)$/i.test(file.name);
    if (file.size > (isVideo ? 75 : 25) * 1024 * 1024) {
      toast({ title: "File too large", description: isVideo ? "Choose a video smaller than 75 MB." : "Choose a file smaller than 25 MB.", variant: "destructive" });
      return;
    }
    if (isVideo) {
      setAttachChecking(true);
      try {
        const seconds = await measureDuration(file);
        if (selectionScope !== attachmentScopeRef.current) return;
        if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 120.05) throw new Error("Videos must be two minutes or less.");
      } catch (error) {
        if (selectionScope !== attachmentScopeRef.current) return;
        toast({ title: "Video not selected", description: error instanceof Error ? error.message : "The video could not be checked.", variant: "destructive" });
        setAttachChecking(false);
        return;
      }
      setAttachChecking(false);
    }
    setAttachFile(file);
    setAttachCategory("");
    setDialog(null);
  };

  const sendAttachment = () => {
    if (!attachFile || !attachCategory || readOnly || !caps?.canAttach) return;
    setPendingAttachmentShare({
      file: attachFile, category: attachCategory, source: attachSource, bookingId, senderUserId: user?.id,
    });
  };

  const confirmAttachmentShare = () => {
    const pending = pendingAttachmentShare;
    if (!pending) return;
    setPendingAttachmentShare(null);
    if (pending.bookingUploadId) {
      void bookingAttachmentUploads.confirm(pending.bookingUploadId);
      return;
    }
    if (readOnly || !caps?.canAttach || pending.bookingId !== bookingId || pending.senderUserId !== user?.id) return;
    const accepted = bookingAttachmentUploads.enqueueChat({
      bookingId,
      file: pending.file,
      source: pending.source,
      category: pending.category as "lab" | "radiology" | "treatment_chart" | "general",
    }, caseMessages.map((message) => message.id));
    if (accepted) clearAttachment();
  };

  const submitVitals = () => {
    if (!caps?.canAddVitals || readOnly || addVitalMutation.isPending) return;
    addVitalMutation.mutate({
      bookingId,
      data: {
        observedAt: new Date().toISOString(),
        systolicBp: vitalDraft.systolicBp ? Number(vitalDraft.systolicBp) : null,
        diastolicBp: vitalDraft.diastolicBp ? Number(vitalDraft.diastolicBp) : null,
        heartRate: vitalDraft.heartRate ? Number(vitalDraft.heartRate) : null,
        respiratoryRate: vitalDraft.respiratoryRate ? Number(vitalDraft.respiratoryRate) : null,
        intake: vitalDraft.intake ? Number(vitalDraft.intake) : null,
        output: vitalDraft.output ? Number(vitalDraft.output) : null,
        hourlyUrineOutput: vitalDraft.hourlyUrineOutput ? Number(vitalDraft.hourlyUrineOutput) : null,
        gcs: vitalDraft.gcs ? Number(vitalDraft.gcs) : null,
      },
    }, {
      onSuccess: () => {
        setVitalDraft(emptyVitalDraft);
        setDialog(null);
        toast({ title: "Vitals recorded" });
      },
      onError: (error) => toast({ title: "Vitals not saved", description: error.message || "Please retry.", variant: "destructive" }),
    });
  };

  const submitAdvisory = () => {
    if (!caps?.canComposeAdvisory || readOnly || !advisoryDraft.trim() || advisoryMutation.isPending) return;
    advisoryMutation.mutate({
      bookingId,
      data: { narrative: advisoryDraft.trim() },
    }, {
      onSuccess: () => {
        setAdvisoryDraft("");
        setDialog(null);
        toast({ title: "Clinical Advisory signed and added" });
      },
      onError: (error) => toast({ title: "Advisory not submitted", description: error.message || "Please retry.", variant: "destructive" }),
    });
  };

  const toggleFollowUp = () => {
    if (!caps?.canToggleFollowUp || followUpMutation.isPending) return;
    followUpMutation.mutate({
      bookingId,
      data: { callsEnabled: !isCurrentlyOngoing, videoEnabled: !isCurrentlyOngoing },
    }, {
      onError: (error) => toast({ title: "Follow-up status not changed", description: error.message, variant: "destructive" }),
    });
  };

  const recordDate = (record: BookingPatientConsultation) => record.createdAt || record.appointmentSlot;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "P";
  const historyLink = (recordId: string) => {
    const params = new URLSearchParams({ history: "1" });
    if (patientRecord?.patient.id) params.set("patientId", patientRecord.patient.id);
    if (isProvider) {
      params.set("providerReturnTo", `/case-file/${encodeURIComponent(rawBookingId)}`);
    }
    return `/case-file/${encodeURIComponent(recordId)}?${params.toString()}`;
  };
  const patientHistoryPanel = (
    <section className="cf-panel">
      <div className="cf-panel-head"><div><h2>Patient profile</h2><p>Longitudinal record linked to this identity.</p></div><UserRound size={17} className="text-[#7A2E4D]" /></div>
      <div className="cf-history-list">
        {consultations.length === 0 && !patientRecordQuery.isLoading && !patientRecordQuery.isError && (
          <div className="cf-empty">No past linked consultations were returned.</div>
        )}
        {patientRecordQuery.isLoading && <div className="grid gap-3 p-4"><div className="cf-skeleton-line w-3/4" /><div className="cf-skeleton-line w-1/2" /></div>}
        {patientRecordQuery.isError && (
          <div className="cf-inline-error" role="alert">
            Past records could not be loaded.
            <br /><button className="cf-retry" type="button" onClick={() => void patientRecordQuery.refetch()}>Retry patient records</button>
          </div>
        )}
        {!patientRecordQuery.isError && consultations.map((record) => (
          <article className="cf-history-item" key={record.id}>
            <Link
              href={historyLink(record.id)}
              className="cf-history-link"
              target={inCallProviderWorkspace ? "_blank" : undefined}
              rel={inCallProviderWorkspace ? "noopener noreferrer" : undefined}
            >
              <strong>{record.serviceName}{record.providerName ? ` · ${record.providerName}` : ""}</strong>
              <span className="cf-history-meta">
                <span>{formatDate(recordDate(record), "date")}</span>
                <span>·</span>
                <span>{record.consultationId || "Consultation ID not recorded"}</span>
                <span className="cf-status-tag">{visibleStatus(record.status)}</span>
              </span>
            </Link>
            {record.advisories.length > 0 && (
              <div className="cf-history-advisories">
                <strong>Clinical Advisory · {record.advisories.length} signed {record.advisories.length === 1 ? "entry" : "entries"}</strong>
                <p>{record.advisories[record.advisories.length - 1].narrative}</p>
                {record.advisories[record.advisories.length - 1].documentAttachments?.map((file) => (
                  <PrivateAttachmentButton key={file.id} bookingId={record.id} attachmentId={file.id} filename={file.originalFilename} />
                ))}
              </div>
            )}
            <span className="inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[.1em] text-[#8C7A75]"><LockKeyhole size={10} /> Read-only history</span>
          </article>
        ))}
        {patientRecordQuery.hasNextPage && <button className="cf-load-more my-3" type="button" onClick={() => void patientRecordQuery.fetchNextPage()} disabled={patientRecordQuery.isFetchingNextPage}>{patientRecordQuery.isFetchingNextPage ? "Loading…" : "Load more records"}</button>}
      </div>
      <div className="cf-scope-note">{recordsScopeCopy(patientRecord?.scope)}</div>
      <button className="cf-footer-link w-full text-left" type="button" onClick={() => setDialog("profile")}>
        <span>View patient profile & all recorded details</span><ArrowUpRight size={15} />
      </button>
    </section>
  );

  return (
    <div className={`clinical-case-file${inCallChatFocused && !inCallProviderWorkspace ? " clinical-case-file--in-call-chat" : ""}${inCallProviderWorkspace ? " clinical-case-file--provider-call" : ""}`}>
      <header className="cf-topbar">
        <div className="flex min-w-0 items-center gap-8">
          <Link href={returnPath} className="cf-brand" aria-label="Back to consultations">
            <img className="cf-brand-image" src={`${import.meta.env.BASE_URL}brand/perfusion-logo-full-color.png`} alt="Perfusion" />
            <span className="cf-brand-copy"><span>Clinical workspace</span></span>
          </Link>
          <button className="cf-icon-button hidden md:inline-grid" type="button" onClick={() => navigate(returnPath)} aria-label="Back to consultations">
            <ArrowLeft size={17} />
          </button>
        </div>
        <div className="cf-top-actions">
          <span className="cf-eyebrow hidden sm:inline">Case File</span>
          <PortalNotificationsMenu bookingId={rawBookingId} compact />
          <Link href={returnPath} className="cf-back-button md:hidden" aria-label="Back to consultations"><ArrowLeft size={17} /></Link>
        </div>
      </header>

      <section className="cf-identity" aria-label="Patient identity and consultation actions">
        <div className="cf-identity-inner">
          <div className="cf-patient-title">
            <span className="cf-patient-monogram" aria-hidden="true">{initials}</span>
            <div className="cf-patient-heading">
              <button className="cf-name-trigger" type="button" onClick={() => setDialog("summary")} aria-label="Open Clinical Summary">
                <h1>{name}</h1>
              </button>
              <div className="cf-patient-meta">
                {age != null && <span className="cf-age-pill">{age}{sex ? sex.trim().charAt(0).toUpperCase() : ""}</span>}
                {sex && age == null && <span>{sex}</span>}
                <span className="cf-meta-dot">·</span>
                <span>{hospital}</span>
                {location && <><span className="cf-meta-dot">·</span><span>{location}</span></>}
                <span className="cf-meta-dot">·</span>
                <span>{caseFile.booking.serviceName}</span>
              </div>
            </div>
          </div>
          <div className="cf-identity-actions">
            {inCallProviderWorkspace && (
              <>
                <button type="button" className="cf-text-button" onClick={() => setDialog("profile")}><UserRound size={14} /> Profile</button>
                <button type="button" className="cf-text-button" onClick={() => setDialog("history")}><FileText size={14} /> History</button>
              </>
            )}
            {isProvider && (
              caps?.canToggleFollowUp ? (
                <button type="button" className="cf-follow-up" data-state={isCurrentlyOngoing ? "ongoing" : "paused"} onClick={toggleFollowUp} disabled={followUpMutation.isPending} aria-label={`Follow-up ${isCurrentlyOngoing ? "ongoing" : "paused"}; tap to ${isCurrentlyOngoing ? "pause" : "resume"}`}>
                  {followUpMutation.isPending ? "Updating…" : isCurrentlyOngoing ? "Ongoing" : "Paused"}
                </button>
              ) : (
                <span className="cf-follow-up" data-state={isCurrentlyOngoing ? "ongoing" : "paused"} title="Follow-up access status">{isCurrentlyOngoing ? "Ongoing" : "Paused"}</span>
              )
            )}
            {isProvider && !inCallProviderWorkspace && (
              <>
                <button type="button" className="cf-call-action cf-call-action--voice" title={callReason || "Call patient"} aria-label={callReason || "Call patient"} onClick={() => void startCall("voice")} disabled={!callAvailable || callStarting}>
                  <Phone size={14} /> {callStarting ? "Calling…" : "Call"}
                </button>
                <button type="button" className="cf-call-action cf-call-action--video" title={videoReason || "Start video call"} aria-label={videoReason || "Start video call"} onClick={() => void startCall("video")} disabled={!videoAvailable || callStarting}>
                  <Video size={15} /> Video
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <main className="cf-body">
        {isSeeker && !readOnly && (
          <section className="cf-callback" data-due={callbackDevice?.due ? "true" : "false"} data-testid="clinical-callback-device">
            <div className="cf-callback-copy">
              <Phone size={16} className="shrink-0 text-[#7A2E4D]" aria-hidden="true" />
              <span>
                <strong>Call-back device · {callbackDevice?.deviceId ? `${callbackDevice.staffName?.trim() || "Staff name missing"} · ${callbackDevice.deviceName || "Device name missing"}` : "Not selected"}</strong>
                <small>{callbackDevice?.due ? "Confirmation due — check the assigned staff device." : "Used by the care team to reach this consultation."}</small>
              </span>
            </div>
            {caps?.canManageCallbackDevice && (
              <button className="cf-text-button" type="button" onClick={() => {
                setSelectedDeviceId(callbackDevice?.deviceId || "");
                setDialog("callback");
              }} disabled={callbackDevicesQuery.isLoading}>
                {callbackDevice?.due ? "Reconfirm pair" : callbackDevice?.deviceId ? "Change pair" : "Choose pair"}
              </button>
            )}
          </section>
        )}

        {inCallProviderWorkspace && (
          <button type="button" className="cf-call-context" onClick={() => setDialog("summary")} aria-label="Open Clinical Summary, allergies and comorbidities">
            <span className="cf-call-complaint" title={caseFile.summary.presentingComplaint || undefined}>
              <span className="cf-eyebrow">Presenting complaint</span>
              <strong>{caseFile.summary.presentingComplaint?.trim() || "No presenting complaint recorded for this consultation."}</strong>
            </span>
            <span className="cf-call-safety" title={`Allergies: ${allergies.join(", ") || (caseFile.booking.patientAllergyNotSpecified ? "Not specified" : "No allergies recorded")}. Comorbidities: ${comorbidities.join(", ") || "None recorded"}.`}>
              <span><AlertCircle size={12} /> {allergies.join(", ") || (caseFile.booking.patientAllergyNotSpecified ? "Allergies not specified" : "No allergies recorded")}</span>
              <span><Heart size={12} /> {comorbidities.join(", ") || "No comorbidities recorded"}</span>
            </span>
            <ChevronRight size={14} className="shrink-0" />
          </button>
        )}

        <section className="cf-safety" aria-label="Safety information">
          <button type="button" className="cf-safety-panel text-left" onClick={() => setDialog("summary")}>
            <span className="cf-safety-title"><AlertCircle size={13} className="text-[#C94B33]" /> Allergies</span>
            <span className="cf-chip-row">
              {allergies.length ? allergies.map((entry, index) => <span className="cf-chip cf-chip--allergy" key={`${entry}-${index}`}>{entry}</span>) : <span className="cf-chip cf-chip--empty">{caseFile.booking.patientAllergyNotSpecified ? "Not specified" : "No allergies recorded"}</span>}
            </span>
          </button>
          <button type="button" className="cf-safety-panel text-left" onClick={() => setDialog("summary")}>
            <span className="cf-safety-title"><Heart size={13} /> Comorbidities</span>
            <span className="cf-chip-row">
              {comorbidities.length ? comorbidities.map((entry, index) => <span className="cf-chip" key={`${entry}-${index}`}>{entry}</span>) : <span className="cf-chip cf-chip--empty">None recorded</span>}
            </span>
          </button>
        </section>

        <button type="button" className="cf-complaint" onClick={() => setDialog("summary")}>
          <span className="cf-complaint-copy">
            <span className="cf-eyebrow">Presenting complaint</span>
            <p>{caseFile.summary.presentingComplaint?.trim() || "No presenting complaint recorded for this consultation."}</p>
          </span>
          <ChevronRight size={17} className="shrink-0 text-[#8C7A75]" aria-hidden="true" />
        </button>

        <section className="cf-vitals-dock" aria-label="Latest observations">
          <div className="cf-vitals-click">
            <button type="button" className="cf-vitals-main" onClick={() => setDialog("flowsheet")} aria-label="Open full vitals flowsheet">
              <span className="cf-vitals-primary">
                <span className="cf-eyebrow">Blood pressure</span>
                <strong>{latestVitals?.systolicBp != null || latestVitals?.diastolicBp != null
                  ? `${vitalValue(latestVitals?.systolicBp)}/${vitalValue(latestVitals?.diastolicBp)}`
                  : "—"} <small>mmHg</small></strong>
              </span>
              <span className="cf-vital-metrics">
                <span className="cf-vital-metric"><span>Heart rate</span><strong>{vitalValue(latestVitals?.heartRate, " bpm")}</strong></span>
                <span className="cf-vital-metric"><span>Resp. rate</span><strong>{vitalValue(latestVitals?.respiratoryRate, " /min")}</strong></span>
                <span className="cf-vital-metric"><span>I/O · hourly UO</span><strong>{vitalValue(latestVitals?.intake, " in")} / {vitalValue(latestVitals?.output, " out")} · {vitalValue(latestVitals?.hourlyUrineOutput, " mL/h")}</strong></span>
                <span className="cf-vital-metric"><span>GCS</span><strong>{vitalValue(latestVitals?.gcs)}</strong></span>
              </span>
              <span className="cf-vital-foot">
                <i className="cf-fresh-dot" data-freshness={vitalsFreshness} role="img" aria-label={`Vitals freshness: ${vitalsFreshness === "unknown" ? "not reported" : vitalsFreshness}`} />
                {latestVitals ? `Observed ${formatDate(latestVitals.observedAt)}` : "No observations recorded"}
              </span>
            </button>
            <div className="cf-vitals-controls">
              <button className="cf-chart-link" type="button" onClick={() => setDialog("flowsheet")}><Activity size={13} /> Full chart</button>
              {isSeeker && caps?.canAddVitals && !readOnly && <button className="cf-add-vital" type="button" aria-label="Add vitals" onClick={() => setDialog("vitals")}><Plus size={17} /></button>}
            </div>
          </div>
        </section>

        <div className="cf-grid">
          <section className="cf-panel" aria-label="Secure Case File timeline">
            <div className="cf-panel-head">
              <div><h2>Case File</h2><p>Secure messages, shared documents and signed clinical advisories.</p></div>
              {readOnly && <span className="cf-status-tag">Read only</span>}
            </div>
            <div className="cf-feed" aria-live="polite">
              {isSeeker && bookingUploadItems.length > 0 && (
                <div className="mb-3 rounded-xl border border-border bg-card p-3 shadow-sm" aria-label="Booking attachment uploads">
                  <h3 className="mb-2 text-xs font-semibold">Booking attachments</h3>
                  <div className="space-y-2">
                    {bookingUploadItems.map((item) => {
                      const statusLabel = item.status === "pending_confirmation"
                        ? "Pending confirmation"
                        : item.status === "pending" ? "Pending"
                        : item.status === "uploading" ? "Uploading…" : item.status === "uploaded" ? "Uploaded" : "Failed";
                      return (
                        <div key={item.id} className="flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2">
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium" title={item.file.name}>{item.file.name}</span>
                            <span className="text-[10px] text-muted-foreground">{item.category === "treatment_chart" ? "Treatment chart" : "Report"}</span>
                          </div>
                          <span className="shrink-0 text-[11px] text-muted-foreground">{statusLabel}</span>
                          {item.status === "pending_confirmation" && (
                            <button
                              className="cf-secondary-button"
                              type="button"
                              disabled={bookingUploadActive}
                              onClick={() => setPendingAttachmentShare({
                                file: item.file,
                                category: item.category,
                                source: "document",
                                bookingUploadId: item.id,
                              })}
                            >
                              Review
                            </button>
                          )}
                          {item.status === "failed" && (
                            <button
                              className="cf-secondary-button"
                              type="button"
                              disabled={bookingUploadActive}
                              onClick={() => setPendingAttachmentShare({
                                file: item.file,
                                category: item.category,
                                source: "document",
                                bookingUploadId: item.id,
                              })}
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {hasNextPage && (
                <button className="cf-load-more" type="button" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
                  {isFetchingNextPage ? "Loading earlier entries…" : "Load earlier entries"}
                </button>
              )}
              {messagesError ? (
                <div className="cf-inline-error" role="alert">
                  <strong>Messages could not be loaded.</strong><br />
                  {messagesErrorDetails instanceof Error ? messagesErrorDetails.message : "The timeline is temporarily unavailable."}
                  <br /><button className="cf-retry" type="button" onClick={() => void refetchMessages()}>Retry messages</button>
                </div>
              ) : messagesLoading && feedItems.length === 0 ? (
                <div className="grid gap-3 p-1" aria-label="Loading messages">
                  <div className="cf-skeleton-line w-2/3" /><div className="cf-skeleton-line ml-auto w-1/2" /><div className="cf-skeleton-line w-3/5" />
                </div>
              ) : feedItems.length === 0 ? (
                <div className="cf-empty m-auto max-w-sm text-center">
                  <MessageSquareText size={24} className="mx-auto mb-2 text-[#B8A9A2]" />
                  <strong className="text-[#2E2220]">No entries yet</strong>
                  <p className="mb-0 mt-1">Shared messages, reports and advisories will appear here.</p>
                </div>
              ) : (
                feedItems.map((item) => item.type === "upload" ? (
                  <div className="cf-feed-row" data-own="true" key={item.id}>
                    <span className="cf-feed-avatar" aria-hidden="true">{isProvider ? "MD" : "CT"}</span>
                    <article className="cf-message" aria-live="polite">
                      <div className="cf-message-meta"><span>You</span><time>{formatDate(item.at, "time")}</time></div>
                      <span className="inline-flex items-center gap-2"><FileText size={16} />{item.upload.fileName}</span>
                      <div className="mt-1 text-xs">
                        {categories.find(([value]) => value === item.upload.category)?.[1]} · {item.upload.status === "failed" ? "Failed" : item.upload.status === "pending" ? "Pending" : "Uploading…"}
                        {item.upload.status === "failed" && !readOnly && caps?.canAttach && (
                          <button type="button" className="cf-retry ml-2" onClick={() => bookingAttachmentUploads.retryChat(item.id)}>Retry</button>
                        )}
                      </div>
                    </article>
                  </div>
                ) : item.type === "advisory" ? (
                  <article className="cf-advisory-card" key={item.id}>
                    <div className="cf-advisory-top"><span className="inline-flex items-center gap-2"><ShieldCheck size={15} /> Clinical Advisory</span><time>{formatDate(item.advisory.authoredAt)}</time></div>
                    <p>{item.advisory.narrative}</p>
                    {!!item.advisory.documentAttachments?.length && (
                      <div className="mt-2 grid justify-items-start gap-1">
                        {item.advisory.documentAttachments.map((file) => <PrivateAttachmentButton key={file.id} bookingId={rawBookingId} attachmentId={file.id} filename={file.originalFilename} />)}
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[.12em] text-[#8C7A75]"><LockKeyhole size={11} /> Immutable record</div>
                  </article>
                ) : (
                  <div className="cf-feed-row" data-own={item.message.senderUserId === user?.id} key={item.id}>
                    <span className="cf-feed-avatar" aria-hidden="true">{item.message.senderRole === "provider" ? "MD" : item.message.senderRole === "care_seeker" ? "CT" : "CF"}</span>
                    <article className="cf-message">
                      <div className="cf-message-meta"><span>{item.message.senderUserId === user?.id ? "You" : item.message.senderRole === "provider" ? "Consultant" : "Care team"}</span><time>{formatDate(item.message.createdAt, "time")}</time></div>
                      {item.message.body && <p>{item.message.body}</p>}
                      {item.message.attachment && <CaseFileChatMedia bookingId={rawBookingId} attachment={item.message.attachment} />}
                    </article>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>
            {!readOnly && !!(caps?.canMessage || caps?.canAttach || (isProvider && caps?.canComposeAdvisory)) ? (
              <form className="cf-compose" onSubmit={(event) => { event.preventDefault(); handleMessageSend(); }}>
                {attachFile && (
                  <div className="cf-source-bar">
                    <strong title={attachFile.name}>{attachFile.name}</strong>
                    {categories.map(([value, label]) => <button key={value} type="button" className="cf-category-chip" aria-pressed={attachCategory === value} onClick={() => setAttachCategory(value)}>{label}</button>)}
                    <button className="cf-icon-button ml-auto !h-7 !w-7" type="button" aria-label="Cancel attachment" onClick={clearAttachment}><X size={14} /></button>
                    <button type="button" className="cf-primary-button" onClick={sendAttachment} disabled={!attachCategory || attachChecking}>
                      <Upload size={13} /> Send file
                    </button>
                  </div>
                )}
                {caps?.canMessage && <textarea value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} placeholder="Write a secure message…" aria-label="Message" onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); handleMessageSend(); } }} />}
                <div className="cf-compose-actions">
                  <div>
                    {caps.canAttach && (
                      <button className="cf-secondary-button" type="button" onClick={() => setDialog("source")} disabled={attachChecking}>
                        <Paperclip size={14} /> {attachChecking ? "Checking…" : "Attach"}
                      </button>
                    )}
                    {caps.canComposeAdvisory && isProvider && <button className="cf-secondary-button" type="button" onClick={() => setDialog("advisory")}><Stethoscope size={14} /> Advise</button>}
                  </div>
                  {caps?.canMessage && <button className="cf-primary-button" type="submit" disabled={!messageDraft.trim() || sendMessageMutation.isPending}>
                    {sendMessageMutation.isPending ? "Sending…" : "Send"} <Send size={13} />
                  </button>}
                </div>
              </form>
            ) : (
              <div className="cf-compose text-xs text-[#8C7A75]">
                <span className="inline-flex items-center gap-2"><LockKeyhole size={14} /> {readOnly ? "This consultation is closed. The Case File remains available as read-only history." : "Messaging is not enabled for this participant."}</span>
              </div>
            )}
          </section>

          {!inCallProviderWorkspace && <aside className="cf-aside-stack">{patientHistoryPanel}</aside>}
        </div>
      </main>

      <input ref={cameraInput} className="hidden" type="file" accept="image/*" capture="environment" onChange={(event) => void handleFilePick(event.target.files?.[0])} />
      <input ref={galleryInput} className="hidden" type="file" accept="image/*,video/*" onChange={(event) => void handleFilePick(event.target.files?.[0])} />
      <input ref={documentInput} className="hidden" type="file" accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt" onChange={(event) => void handleFilePick(event.target.files?.[0])} />

      <DialogPrimitive.Root open={!!dialog} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        {dialog && (
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="cf-backdrop" />
            <DialogPrimitive.Content className={`clinical-case-file cf-modal ${["vitals", "advisory", "callback", "source"].includes(dialog) ? "cf-modal--narrow" : ""}`} aria-describedby={undefined}>
            <div className="cf-modal-head">
              <DialogPrimitive.Title className="cf-modal-title">
                {dialog === "summary" ? "Clinical Summary" :
                  dialog === "profile" ? "Patient Profile" :
                    dialog === "history" ? "Consultation History" :
                    dialog === "flowsheet" ? "Vitals flowsheet" :
                      dialog === "vitals" ? "Add vitals" :
                        dialog === "advisory" ? "Clinical Advisory" :
                          dialog === "callback" ? "Call-back device" :
                            dialog === "source" ? "Choose an attachment source" : "Clinical Summary"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close asChild>
                <button className="cf-icon-button" type="button" aria-label="Close"><X size={17} /></button>
              </DialogPrimitive.Close>
            </div>

            {dialog === "summary" && (
              <div className="cf-modal-body">
                <div className="cf-summary-lock"><LockKeyhole size={15} className="mt-0.5 shrink-0" /><span>Captured for this consultation and locked at intake. Neither role can edit this summary.</span></div>
                <div className="cf-summary-section"><h3>Allergies</h3><p>{caseFile.summary.allergies || (caseFile.booking.patientAllergyNotSpecified ? "Not specified." : "No allergies recorded.")}</p></div>
                <div className="cf-summary-section"><h3>Comorbidities</h3><p>{caseFile.summary.comorbidities || "None recorded."}</p></div>
                <div className="cf-summary-section"><h3>Presenting Complaint</h3><p>{caseFile.summary.presentingComplaint || "Not recorded."}</p></div>
                <div className="cf-summary-section"><h3>Working Diagnosis</h3><p>{caseFile.summary.workingDiagnosis || "Not recorded."}</p></div>
                <div className="cf-summary-section"><h3>Clinical Summary</h3><p>{caseFile.summary.clinicalSummary || "Not recorded."}</p></div>
                <div className="cf-summary-section"><h3>Present Illness</h3><p>{caseFile.summary.presentIllness || "Not recorded."}</p></div>
                {caseFile.summary.examination && <div className="cf-summary-section"><h3>Examination</h3><p>{caseFile.summary.examination}</p></div>}
                {caseFile.summary.investigations && <div className="cf-summary-section"><h3>Investigations</h3><p>{caseFile.summary.investigations}</p></div>}
                <div className="cf-summary-section"><h3>Submitted By</h3><p>{hospital} · {caseFile.summary.submittedByUserId ? "Submitter identity recorded" : "Submitter not recorded"}{caseFile.summary.submittedAt ? ` · ${formatDate(caseFile.summary.submittedAt)}` : ""}</p></div>
                <div className="cf-modal-actions"><button className="cf-primary-button" type="button" onClick={() => setDialog("profile")}>View Patient Profile & Past Records <ChevronRight size={14} /></button></div>
              </div>
            )}

            {dialog === "history" && inCallProviderWorkspace && (
              <div className="cf-modal-body">{patientHistoryPanel}</div>
            )}

            {dialog === "profile" && (
              <div className="cf-modal-body">
                <div className="cf-summary-lock"><UserRound size={15} className="mt-0.5 shrink-0" /><span>Permanent patient information currently available to this participant. Past consultations are shown within the scope noted in the Case File.</span></div>
                <div className="cf-profile-grid">
                  <ProfileField label="Patient name" value={patientRecord?.patient.fullName || caseFile.booking.patientName} />
                  <ProfileField label="Age" value={patientRecord?.patient.age ?? caseFile.booking.patientAge} />
                  <ProfileField label="Sex" value={patientRecord?.patient.sex || caseFile.booking.patientGender} />
                  <ProfileField label="Mobile numbers" value={patientRecord?.patient.mobileNumbers?.join(", ") || null} />
                  <ProfileField label="Allergies" value={caseFile.profile.allergies} />
                  <ProfileField label="Comorbidities" value={caseFile.profile.comorbidities} />
                  <ProfileField label="Baseline medications" value={caseFile.profile.baselineMedications} />
                  <ProfileField label="Baseline parameters" value={caseFile.profile.baselineParameters} />
                  <ProfileField label="Past admissions" value={caseFile.profile.pastAdmissions} />
                  <ProfileField label="Emergency contact" value={caseFile.profile.emergencyContact} />
                  <ProfileField label="Verified patient reference" value={patientRecord?.patient.perfusionPatientId} />
                </div>
                <div className="cf-modal-actions"><button className="cf-secondary-button" type="button" onClick={() => setDialog(null)}>Close</button></div>
              </div>
            )}

            {dialog === "flowsheet" && (
              <div className="cf-modal-body">
                <p className="cf-dialog-note">Latest recorded values by observation time. Missing observations stay visible as a dash.</p>
                {vitalsQuery.isError ? (
                  <div className="cf-inline-error" role="alert">The flowsheet could not be loaded.<br /><button className="cf-retry" type="button" onClick={() => void vitalsQuery.refetch()}>Retry flowsheet</button></div>
                ) : vitalsQuery.isLoading ? (
                  <div className="grid gap-3"><div className="cf-skeleton-line w-full" /><div className="cf-skeleton-line w-4/5" /></div>
                ) : caseVitals.length === 0 ? (
                  <div className="cf-empty rounded-xl bg-[#F0EDE9] text-center">No observations recorded for this consultation.</div>
                ) : (
                  <div className="cf-vitals-table-wrap">
                    <table className="cf-vitals-table">
                      <thead><tr><th>Observed</th><th>BP</th><th>HR</th><th>RR</th><th>Intake</th><th>Output</th><th>Hourly UO</th><th>GCS</th></tr></thead>
                      <tbody>{[...caseVitals].sort((a, b) => new Date(b.observedAt).getTime() - new Date(a.observedAt).getTime()).map((vital) => (
                        <tr key={vital.id}>
                          <td>{formatDate(vital.observedAt)}</td>
                          <td>{vital.systolicBp == null && vital.diastolicBp == null ? "—" : `${vitalValue(vital.systolicBp)}/${vitalValue(vital.diastolicBp)}`}</td>
                          <td>{vitalValue(vital.heartRate)}</td><td>{vitalValue(vital.respiratoryRate)}</td>
                          <td>{vitalValue(vital.intake)}</td><td>{vitalValue(vital.output)}</td><td>{vitalValue(vital.hourlyUrineOutput)}</td><td>{vitalValue(vital.gcs)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
                <div className="cf-modal-actions"><button className="cf-secondary-button" type="button" onClick={() => setDialog(null)}>Close chart</button></div>
              </div>
            )}

            {dialog === "vitals" && (
              <div className="cf-modal-body">
                <p className="cf-dialog-note">Record only observed values. Blank fields stay blank; no value is inferred.</p>
                <div className="cf-form-grid">
                  {([
                    ["systolicBp", "Systolic BP · mmHg"], ["diastolicBp", "Diastolic BP · mmHg"],
                    ["heartRate", "Heart rate · bpm"], ["respiratoryRate", "Respiratory rate · /min"],
                    ["intake", "Intake"], ["output", "Output"], ["hourlyUrineOutput", "Hourly urine output"], ["gcs", "GCS"],
                  ] as const).map(([field, label]) => (
                    <div className="cf-form-field" key={field}><label htmlFor={`vital-${field}`}>{label}</label><input id={`vital-${field}`} type="number" inputMode="decimal" value={vitalDraft[field]} onChange={(event) => setVitalDraft((current) => ({ ...current, [field]: event.target.value }))} /></div>
                  ))}
                </div>
                {addVitalMutation.isError && <p className="mt-3 text-xs text-destructive" role="alert">Vitals were not saved. Your entries are still here; retry or close.</p>}
                <div className="cf-modal-actions">
                  <button className="cf-secondary-button" type="button" onClick={() => setDialog(null)}>Cancel</button>
                  <button className="cf-primary-button" type="button" onClick={submitVitals} disabled={addVitalMutation.isPending || !Object.values(vitalDraft).some(Boolean)}>{addVitalMutation.isPending ? "Saving…" : "Save vitals"} <Check size={14} /></button>
                </div>
              </div>
            )}

            {dialog === "advisory" && (
              <div className="cf-modal-body">
                <p className="cf-dialog-note">Free-text clinical narrative only. Published entries and their signed PDFs become immutable records.</p>
                <textarea className="min-h-40 w-full resize-y rounded-xl border border-[#F0E8E2] bg-white p-3 text-sm leading-relaxed text-[#2E2220] outline-none focus:border-[#F0654A]" value={advisoryDraft} onChange={(event) => setAdvisoryDraft(event.target.value)} maxLength={20000} placeholder="Write the clinical advisory…" aria-label="Clinical Advisory narrative" />
                {advisoryMutation.isError && <p className="mt-3 text-xs text-destructive" role="alert">The advisory was not published. Your text remains here; please retry.</p>}
                <div className="cf-modal-actions">
                  <button className="cf-secondary-button" type="button" onClick={() => setDialog(null)}>Cancel</button>
                  <button className="cf-primary-button" type="button" onClick={submitAdvisory} disabled={advisoryMutation.isPending || !advisoryDraft.trim()}>{advisoryMutation.isPending ? "Publishing…" : "Sign & publish"} <ShieldCheck size={14} /></button>
                </div>
              </div>
            )}

            {dialog === "callback" && (
              <div className="cf-modal-body">
                <p className="cf-dialog-note">This consultation’s call-back device assignment is specific to this booking. Only registered and available staff devices are shown.</p>
                {callbackDevicesQuery.isError ? (
                  <div className="cf-inline-error" role="alert">Device directory unavailable.<br /><button className="cf-retry" type="button" onClick={() => void callbackDevicesQuery.refetch()}>Retry devices</button></div>
                ) : callbackDevicesQuery.isLoading ? (
                  <div className="grid gap-3"><div className="cf-skeleton-line w-full" /><div className="cf-skeleton-line w-3/4" /></div>
                ) : eligibleCallbackDevices.length === 0 ? (
                  <div className="cf-empty rounded-xl bg-[#F0EDE9]">No eligible call-back devices are registered for this hospital.</div>
                ) : (
                  <div className="grid gap-2">
                    {eligibleCallbackDevices.map((device) => (
                      <label key={device.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#F0E8E2] bg-[#FDF6F1] p-3 text-sm">
                        <input type="radio" name="callback-device" checked={selectedDeviceId === device.id} onChange={() => setSelectedDeviceId(device.id)} className="mt-1 accent-[#7A2E4D]" />
                        <span><strong className="block text-[#2E2220]">{device.staffName}</strong><span className="text-xs text-[#8C7A75]">{device.deviceName || "Unnamed device"}</span></span>
                      </label>
                    ))}
                  </div>
                )}
                {assignDeviceMutation.isError && <p className="mt-3 text-xs text-destructive" role="alert">The assignment could not be saved. Select the device and retry.</p>}
                <div className="cf-modal-actions">
                  <button className="cf-secondary-button" type="button" onClick={() => setDialog(null)}>Cancel</button>
                  <button className="cf-primary-button" type="button" disabled={!selectedDeviceId || assignDeviceMutation.isPending || callbackDevicesQuery.isError} onClick={() => assignDeviceMutation.mutate({ bookingId, data: { deviceId: selectedDeviceId } })}>{assignDeviceMutation.isPending ? "Saving…" : "Confirm device"} <Check size={14} /></button>
                </div>
              </div>
            )}

            {dialog === "source" && (
              <div className="cf-modal-body">
                <p className="cf-dialog-note">Choose where the file comes from first. A category will be selected after the file is ready to send.</p>
                <div className="grid gap-2">
                  <button className="cf-secondary-button !min-h-12 !justify-start" type="button" onClick={() => { setAttachSource("camera"); setDialog(null); window.setTimeout(() => cameraInput.current?.click(), 50); }}><Activity size={15} /> Camera</button>
                  <button className="cf-secondary-button !min-h-12 !justify-start" type="button" onClick={() => { setAttachSource("photo_gallery"); setDialog(null); window.setTimeout(() => galleryInput.current?.click(), 50); }}><FlaskConical size={15} /> Photo Gallery</button>
                  <button className="cf-secondary-button !min-h-12 !justify-start" type="button" onClick={() => { setAttachSource("document"); setDialog(null); window.setTimeout(() => documentInput.current?.click(), 50); }}><FileText size={15} /> Document</button>
                </div>
              </div>
            )}
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </DialogPrimitive.Root>
      <DocumentShareConfirmation
        appearance="case-file"
        open={!!pendingAttachmentShare}
        fileName={pendingAttachmentShare?.file.name ?? ""}
        category={categories.find(([value]) => value === pendingAttachmentShare?.category)?.[1] ?? "General"}
        onCancel={() => {
          const pending = pendingAttachmentShare;
          setPendingAttachmentShare(null);
          if (pending?.bookingUploadId) bookingAttachmentUploads.dismiss(pending.bookingUploadId);
          else clearAttachment();
        }}
        onConfirm={confirmAttachmentShare}
      />
    </div>
  );
}

function ProfileField({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <div className="cf-profile-field">
      <small>{label}</small>
      <p>{value == null || String(value).trim() === "" ? "Not recorded" : String(value)}</p>
    </div>
  );
}
