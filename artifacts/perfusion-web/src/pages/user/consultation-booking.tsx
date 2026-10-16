import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useParams, Link } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useRazorpay } from "@/hooks/use-razorpay";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Checkbox } from "@/components/ui/checkbox";
import { DocumentShareConfirmation } from "@/components/document-share-confirmation";
import { prepareBookingImage } from "@/lib/booking-image-optimization";
import {
  getConsultationBookingDraftKey,
  readConsultationBookingDraft,
  removeConsultationBookingDraft,
  writeConsultationBookingDraft,
} from "@/lib/consultation-booking-draft";
import { ArrowLeft, Check, CreditCard, Briefcase, Video, Upload, FileText, X, ChevronLeft, ChevronRight, CalendarDays, Clock, Phone } from "lucide-react";
import { useCreateCaseFileAttachment, useSearchHospitalPatients, type BookingCallInfo } from "@workspace/api-client-react";
import {
  getListCallbackDeviceRemindersQueryKey,
  getListConsultationDevicesQueryKey,
  getGetConsultantBookableSlotsQueryKey,
  useGetConsultantBookableSlots,
  useListConsultationDevices,
} from "@workspace/api-client-react";
import { filterPastTimeWindows, getIstClock, IST_TIME_ZONE } from "@/lib/consultation-slot-visibility";
import { useAuth } from "@/hooks/use-auth";
import type { Consultant, ConsultantSlotOverride, SlotSeries } from "@shared/schema";
import { getGetPatientRegistryContextQueryKey, getSearchHospitalPatientsQueryKey, useGetPatientRegistryContext, type RegistryPatient } from "@workspace/api-client-react";
import { isValidPatientMobile, PatientRegistrySelector } from "@/components/patient-registry-selector";
import "./booking-details-scroll.css";
import "../clinical-consultations.css";

const bookingSchema = z.object({
  appointmentSlot: z.string().optional(),
  patientName: z.string().min(2, "Patient name is required"),
  patientAge: z.coerce.number().min(0, "Age must be at least 0").max(150, "Invalid age"),
  patientGender: z.enum(["male", "female", "other"], { required_error: "Gender is required" }),
  contactNumber: z.string().regex(/^\+91\d{10}$/, "Enter a valid 10-digit mobile number"),
  callbackDeviceId: z.string().optional(),
  patientWeight: z.string().optional(),
  allergyNotSpecified: z.boolean().default(true),
  patientAllergies: z.string().optional(),
  comorbidities: z.string().optional(),
  uhidIpNumber: z.string().optional(),
  presentingComplaint: z.string().min(10, "Please describe the presenting complaint"),
  provisionalDiagnosis: z.string().optional(),
  orderingPhysician: z.string().optional(),
  examination: z.string().optional(),
  investigations: z.string().optional(),
});

const followUpBookingSchema = z.object({
  appointmentSlot: z.string().optional(),
  patientName: z.string().optional(),
  patientAge: z.coerce.number().optional(),
  patientGender: z.enum(["male", "female", "other"]).optional(),
  contactNumber: z.string().refine(
    (val) => !val || val === "+91" || /^\+91\d{10}$/.test(val),
    "Enter a valid 10-digit mobile number"
  ).optional(),
  callbackDeviceId: z.string().optional(),
  patientWeight: z.string().optional(),
  allergyNotSpecified: z.boolean().default(true),
  patientAllergies: z.string().optional(),
  comorbidities: z.string().optional(),
  uhidIpNumber: z.string().optional(),
  presentingComplaint: z.string().min(10, "Please describe the presenting complaint or current follow-up status"),
  provisionalDiagnosis: z.string().optional(),
  orderingPhysician: z.string().optional(),
  examination: z.string().optional(),
  investigations: z.string().optional(),
});

const numericInputPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

type BookingFormData = z.infer<typeof bookingSchema>;
type BookingDocumentCategory = "general" | "treatment_chart";
type PreparedBookingImage = { file: File; capturedAt?: string };
type BookingDocumentUpload = { file: File; capturedAt?: string; category: BookingDocumentCategory };
type BookingDocumentQueue = { booking: any; documents: BookingDocumentUpload[]; index: number };
type BookingDraftStep = "details" | "clinical" | "payment";
type ConsultationBookingDraft = {
  version: 1;
  userId: string;
  consultantId: string;
  parentBookingId: string | null;
  values: Partial<BookingFormData>;
  step: BookingDraftStep;
  selectedDate: string | null;
  calendarYear: number;
  calendarMonth: number;
  paymentMethod: "pay_now" | "pay_later";
  selectedRegistryPatient: Pick<RegistryPatient, "id" | "perfusionPatientId" | "fullName" | "age" | "sex" | "mobileNumbers" | "createdAt"> | null;
};

// ── Slot helpers ──────────────────────────────────────────────────────────────
const IST_DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LEGACY_SLOT_UNAVAILABLE_MESSAGE =
  "This saved weekly schedule has no appointment date, so it cannot be booked. Please contact the consultant for date-specific availability.";

function getIstWeekday(dateString: string): string {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return IST_DAYS_SHORT[date.getUTCDay()];
}

export default function ConsultationBookingPage() {
  const { id } = useParams<{ id: string }>();
  const [location, navigate] = useLocation();
  const parentBookingId = new URLSearchParams(window.location.search).get("parentBookingId");
  const isFollowUpMode = !!parentBookingId;
  const { toast } = useToast();
  const { user } = useAuth();
  const draftKey = getConsultationBookingDraftKey(user?.id, id, parentBookingId);
  const [step, setStep] = useState<"details" | "clinical" | "payment" | "confirmation">("details");
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [perfusionPatientId, setPerfusionPatientId] = useState<string | null>(null);
  const [consultationCategory, setConsultationCategory] = useState<BookingCallInfo["consultationCategory"]>(null);
  const [bookedPatientCharge, setBookedPatientCharge] = useState<string | null>(null);
  const [reportFiles, setReportFiles] = useState<PreparedBookingImage[]>([]);
  const [chartFiles, setChartFiles] = useState<PreparedBookingImage[]>([]);
  const [preparingBookingImages, setPreparingBookingImages] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingBooking, setPendingBooking] = useState<any | null>(null);
  const [attachmentUploadError, setAttachmentUploadError] = useState<string | null>(null);
  const [bookingDocumentQueue, setBookingDocumentQueue] = useState<BookingDocumentQueue | null>(null);
  const [bookingDocumentConfirmation, setBookingDocumentConfirmation] = useState<BookingDocumentUpload | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"pay_now" | "pay_later">("pay_later");
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = getIstClock();
    return new Date(now.year, now.month - 1, 1);
  });
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const { openCheckout } = useRazorpay();
  const caseFileAttachmentMutation = useCreateCaseFileAttachment();
  const queryClient = useQueryClient();
  const [selectedRegistryPatient, setSelectedRegistryPatient] = useState<RegistryPatient | null>(null);
  const [draftPatientToRefresh, setDraftPatientToRefresh] = useState<{ id: string; perfusionPatientId: string } | null>(null);
  const draftHydratedKeyRef = useRef<string | null>(null);
  const previousDraftKeyRef = useRef<string | null>(null);
  const registryRequestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const registryScopeRef = useRef<{ accountId: string | null; enabled: boolean | null; ready: boolean | null } | null>(null);
  const registryHospitalAccountId = user?.id ? String(user.id) : undefined;
  const registryContextParams = registryHospitalAccountId ? { hospitalAccountId: registryHospitalAccountId } : undefined;
  const patientRegistryContext = useGetPatientRegistryContext(registryContextParams, {
    query: {
      queryKey: registryHospitalAccountId
        ? getGetPatientRegistryContextQueryKey(registryContextParams)
        : ["/api/patients/context", "missing-hospital-account"],
      enabled: !isFollowUpMode && !!registryHospitalAccountId,
      retry: false,
    },
  });
  const draftPatientSearchParams = draftPatientToRefresh && registryHospitalAccountId
    ? { q: draftPatientToRefresh.perfusionPatientId, hospitalAccountId: registryHospitalAccountId }
    : undefined;
  const draftPatientSearch = useSearchHospitalPatients(draftPatientSearchParams, {
    query: {
      queryKey: draftPatientSearchParams
        ? getSearchHospitalPatientsQueryKey(draftPatientSearchParams)
        : ["/api/patients", "consultation-draft-restore-disabled"],
      enabled: !!draftPatientSearchParams && !!patientRegistryContext.data?.enabled && !!patientRegistryContext.data?.ready,
      retry: false,
      staleTime: 0,
    },
  });
  const {
    data: callbackDevices,
    isLoading: callbackDevicesLoading,
    isFetching: callbackDevicesFetching,
    isSuccess: callbackDevicesSuccess,
    isError: callbackDevicesError,
    error: callbackDevicesErrorDetails,
    refetch: refetchCallbackDevices,
  } = useListConsultationDevices({
    query: {
      queryKey: [...getListConsultationDevicesQueryKey(), user?.id],
      refetchOnWindowFocus: true,
      refetchInterval: 60000,
      staleTime: 0,
    },
  });
  const eligibleCallbackDevices = useMemo(
    () => (callbackDevices ?? []).filter((device) => !!device.installationId?.trim() && !!device.staffName?.trim()),
    [callbackDevices],
  );

  const { data: consultant, isLoading } = useQuery<Consultant>({
    queryKey: ["/api/consultants", id],
    enabled: !!id,
  });

  const { data: emergencyTeam } = useQuery<any>({
    queryKey: ["/api/emergency-teams", id],
    enabled: !!id && !consultant && !isLoading,
  });

  // Derived slot mode helpers — all fields come directly from the Consultant type
  const consultantAvailableSlots: string[] = consultant?.availableSlots ?? [];
  const consultantSlotSeries: SlotSeries[] = (consultant?.slotSeries as SlotSeries[] | null | undefined) ?? [];
  const consultantAvailableDays: string[] = consultant?.availableDays ?? [];
  const consultantFrom: string = consultant?.availabilityFrom ?? "";
  const consultantTo: string = consultant?.availabilityTo ?? "";
  // Calendar mode: either new slotSeries array or legacy availableDays+from/to
  const isCalendarMode = !isLoading && !!consultant && consultantAvailableSlots.length === 0 &&
    (consultantSlotSeries.length > 0 || (consultantAvailableDays.length > 0 && !!consultantFrom));

  const isTodaySelected = selectedDate === getIstClock().date;
  const todaySlotParams = {
    start: selectedDate ?? getIstClock().date,
    end: selectedDate ?? getIstClock().date,
  };
  const {
    data: todaySlotData,
    isLoading: todaySlotsLoading,
    isError: todaySlotsError,
    dataUpdatedAt: todaySlotsUpdatedAt,
  } = useGetConsultantBookableSlots(id ?? "", todaySlotParams, {
    query: {
      queryKey: getGetConsultantBookableSlotsQueryKey(id ?? "", todaySlotParams),
      enabled: !!id && isCalendarMode && isTodaySelected,
      staleTime: 0,
      refetchInterval: 15000,
      refetchOnWindowFocus: true,
      notifyOnChangeProps: "all",
    },
  });
  const todayBookableSlots = todaySlotData?.dates.flatMap(date => date.slots) ?? [];

  const { data: slotOverrides = [], isLoading: slotOverridesLoading } = useQuery<ConsultantSlotOverride[]>({
    queryKey: ["/api/consultants", id, "public-slot-overrides"],
    queryFn: async () => {
      const res = await fetch(`/api/consultants/${id}/public-slot-overrides`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!id && isCalendarMode,
  });

  const { data: allUserBookings = [] } = useQuery<any[]>({
    queryKey: ["/api/bookings"],
    enabled: isFollowUpMode,
  });
  const parentBooking = isFollowUpMode
    ? allUserBookings.find((b: any) => String(b.id) === String(parentBookingId))
    : null;

  // If overrides finish loading and the already-selected date turns out to be paused, clear it
  useEffect(() => {
    if (slotOverridesLoading || !selectedDate) return;
    const isPaused = slotOverrides.some(o => o.date === selectedDate && o.isPaused);
    if (isPaused) {
      setSelectedDate(null);
      form.setValue("appointmentSlot", "");
    }
  }, [slotOverrides, slotOverridesLoading]);

  const service = consultant || (emergencyTeam ? {
    ...emergencyTeam,
    name: `${emergencyTeam.department} Team`,
    specialization: emergencyTeam.department,
    yearsExperience: 0,
    availabilityFrom: null as string | null,
    availabilityTo: null as string | null,
  } : null);

  const isEmergencyTeam = !consultant && !!emergencyTeam;

  const form = useForm<BookingFormData>({
    resolver: zodResolver(isFollowUpMode ? followUpBookingSchema : selectedRegistryPatient?.mobileNumbers[0]
      ? bookingSchema.extend({ contactNumber: z.string().refine(isValidPatientMobile, "Enter a valid mobile number") })
      : bookingSchema),
    defaultValues: {
      appointmentSlot: "",
      patientName: "",
      patientAge: "" as unknown as number,
      patientGender: undefined,
      contactNumber: "+91",
      callbackDeviceId: "",
      patientWeight: "",
      allergyNotSpecified: true,
      patientAllergies: "",
      comorbidities: "",
      uhidIpNumber: "",
      presentingComplaint: "",
      provisionalDiagnosis: "",
      orderingPhysician: "",
      examination: "",
      investigations: "",
    },
  });

  const draftUiStateRef = useRef({
    step,
    selectedDate,
    calendarMonth,
    paymentMethod,
    selectedRegistryPatient,
  });
  draftUiStateRef.current = {
    step,
    selectedDate,
    calendarMonth,
    paymentMethod,
    selectedRegistryPatient,
  };

  useEffect(() => {
    const previousKey = previousDraftKeyRef.current;
    if (previousKey && previousKey !== draftKey) removeConsultationBookingDraft(previousKey);
    previousDraftKeyRef.current = draftKey;
  }, [draftKey]);

  useEffect(() => {
    if (!draftKey || !user?.id || !id) {
      draftHydratedKeyRef.current = null;
      return;
    }

    draftHydratedKeyRef.current = null;
    const saved = readConsultationBookingDraft(draftKey) as ConsultationBookingDraft | null;
    if (
      saved &&
      saved.version === 1 &&
      saved.userId === user.id &&
      saved.consultantId === id &&
      saved.parentBookingId === parentBookingId &&
      saved.values &&
      typeof saved.values === "object" &&
      !Array.isArray(saved.values)
    ) {
      const restoredValues = { ...form.getValues(), ...saved.values } as BookingFormData;
      const patient = saved.selectedRegistryPatient;
      const validPatient = patient &&
        typeof patient.id === "string" &&
        typeof patient.perfusionPatientId === "string" &&
        typeof patient.fullName === "string" &&
        typeof patient.age === "number" &&
        typeof patient.sex === "string" &&
        Array.isArray(patient.mobileNumbers) &&
        typeof patient.createdAt === "string"
        ? { ...patient, mobileNumbers: patient.mobileNumbers.slice(0, 1) }
        : null;

      if (validPatient) {
        restoredValues.patientName = validPatient.fullName;
        restoredValues.patientAge = validPatient.age;
        restoredValues.patientGender = validPatient.sex as BookingFormData["patientGender"];
        if (validPatient.mobileNumbers[0]) restoredValues.contactNumber = validPatient.mobileNumbers[0];
        setSelectedRegistryPatient(validPatient);
        setDraftPatientToRefresh({ id: validPatient.id, perfusionPatientId: validPatient.perfusionPatientId });
      } else {
        setSelectedRegistryPatient(null);
        setDraftPatientToRefresh(null);
      }

      form.reset(restoredValues);
      if (saved.step === "details" || saved.step === "clinical" || saved.step === "payment") {
        setStep(saved.step);
      }
      setSelectedDate(typeof saved.selectedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(saved.selectedDate)
        ? saved.selectedDate
        : null);
      if (
        Number.isInteger(saved.calendarYear) &&
        Number.isInteger(saved.calendarMonth) &&
        saved.calendarMonth >= 0 &&
        saved.calendarMonth <= 11
      ) {
        setCalendarMonth(new Date(saved.calendarYear, saved.calendarMonth, 1));
      }
      if (saved.paymentMethod === "pay_now" || saved.paymentMethod === "pay_later") {
        setPaymentMethod(saved.paymentMethod);
      }
    } else if (saved) {
      removeConsultationBookingDraft(draftKey);
    }

    draftHydratedKeyRef.current = draftKey;
  }, [draftKey, form.getValues, form.reset, id, parentBookingId, user?.id]);

  useEffect(() => {
    if (!draftPatientToRefresh || draftPatientSearch.isFetching) return;
    if (draftPatientSearch.isError) {
      setDraftPatientToRefresh(null);
      return;
    }
    if (!draftPatientSearch.data) return;

    const currentPatient = draftPatientSearch.data.find((patient) => patient.id === draftPatientToRefresh.id);
    if (currentPatient && selectedRegistryPatient?.id === draftPatientToRefresh.id) {
      setSelectedRegistryPatient(currentPatient);
      form.setValue("patientName", currentPatient.fullName);
      form.setValue("patientAge", currentPatient.age);
      form.setValue("patientGender", currentPatient.sex as BookingFormData["patientGender"]);
      if (currentPatient.mobileNumbers[0]) form.setValue("contactNumber", currentPatient.mobileNumbers[0]);
    }
    setDraftPatientToRefresh(null);
  }, [draftPatientToRefresh, draftPatientSearch.data, draftPatientSearch.isError, draftPatientSearch.isFetching, form.setValue, selectedRegistryPatient?.id]);

  const persistBookingDraft = useCallback((values: Partial<BookingFormData>) => {
    if (!draftKey || !user?.id || !id || draftHydratedKeyRef.current !== draftKey) return;
    const patient = draftUiStateRef.current.selectedRegistryPatient;
    writeConsultationBookingDraft(draftKey, {
      version: 1,
      userId: user.id,
      consultantId: id,
      parentBookingId,
      values,
      step: draftUiStateRef.current.step === "confirmation" ? "payment" : draftUiStateRef.current.step,
      selectedDate: draftUiStateRef.current.selectedDate,
      calendarYear: draftUiStateRef.current.calendarMonth.getFullYear(),
      calendarMonth: draftUiStateRef.current.calendarMonth.getMonth(),
      paymentMethod: draftUiStateRef.current.paymentMethod,
      selectedRegistryPatient: patient ? {
        id: patient.id,
        perfusionPatientId: patient.perfusionPatientId,
        fullName: patient.fullName,
        age: patient.age,
        sex: patient.sex,
        mobileNumbers: patient.mobileNumbers.slice(0, 1),
        createdAt: patient.createdAt,
      } : null,
    } satisfies ConsultationBookingDraft);
  }, [draftKey, id, parentBookingId, user?.id]);

  useEffect(() => {
    if (!draftKey) return;
    const subscription = form.watch((values) => {
      if (draftHydratedKeyRef.current === draftKey && values) {
        persistBookingDraft(values as Partial<BookingFormData>);
      }
    });
    return () => subscription.unsubscribe();
  }, [draftKey, form.watch, persistBookingDraft]);

  useEffect(() => {
    if (draftKey && draftHydratedKeyRef.current === draftKey) {
      persistBookingDraft(form.getValues());
    }
  }, [draftKey, step, selectedDate, calendarMonth, paymentMethod, selectedRegistryPatient, form.getValues, persistBookingDraft]);

  const validateAgeInput = (value: unknown) => {
    const rawValue = String(value ?? "").trim();
    let message: string | undefined;

    if (!rawValue) {
      if (!isFollowUpMode) message = "Age is required.";
    } else if (!numericInputPattern.test(rawValue)) {
      message = "Please enter a valid numeric age.";
    } else {
      const age = Number(rawValue);
      if (!Number.isFinite(age)) {
        message = "Please enter a valid numeric age.";
      } else if (age < 0) {
        message = "Age cannot be negative.";
      } else if (!isFollowUpMode && age > 150) {
        message = "Invalid age";
      } else if (patientRegistryContext.data?.enabled && !Number.isInteger(age)) {
        message = "Age must be a whole number";
      } else if (!isFollowUpMode && !selectedRegistryPatient && age < 1) {
        message = "Age must be at least 1";
      }
    }

    if (message) {
      form.setError("patientAge", { type: "validate", message });
      return false;
    }
    form.clearErrors("patientAge");
    return true;
  };

  const validateWeightInput = (value: unknown) => {
    const rawValue = String(value ?? "").trim();
    let message: string | undefined;

    if (!rawValue) {
      message = undefined;
    } else if (!numericInputPattern.test(rawValue)) {
      message = "Please enter a valid numeric weight.";
    } else {
      const weight = Number(rawValue);
      if (!Number.isFinite(weight)) {
        message = "Please enter a valid numeric weight.";
      } else if (weight < 0) {
        message = "Weight cannot be negative.";
      } else if (weight === 0) {
        message = "Weight must be greater than 0.";
      }
    }

    if (message) {
      form.setError("patientWeight", { type: "validate", message });
      return false;
    }
    form.clearErrors("patientWeight");
    return true;
  };

  const patientAwareBooking = !isFollowUpMode && !!patientRegistryContext.data?.enabled && !!patientRegistryContext.data?.ready;
  const watchedAppointmentSlot = form.watch("appointmentSlot") || "";
  const pricingAppointmentSlot = watchedAppointmentSlot;

  useEffect(() => {
    const current = {
      accountId: registryHospitalAccountId || null,
      enabled: typeof patientRegistryContext.data?.enabled === "boolean" ? patientRegistryContext.data.enabled : null,
      ready: typeof patientRegistryContext.data?.ready === "boolean" ? patientRegistryContext.data.ready : null,
    };
    const previous = registryScopeRef.current;
    const accountChanged = !!previous?.accountId && previous.accountId !== current.accountId;
    const sameKnownAccount = !!previous?.accountId && previous.accountId === current.accountId;
    const featureChanged = sameKnownAccount && previous.enabled !== null && current.enabled !== null &&
      previous.enabled !== current.enabled;
    const readinessChanged = sameKnownAccount && (previous.enabled === true || current.enabled === true) &&
      previous.ready !== null && current.ready !== null &&
      previous.ready !== current.ready;
    if (accountChanged || featureChanged || readinessChanged) {
      setSelectedRegistryPatient(null);
      registryRequestRef.current = null;
      form.setValue("patientName", "");
      form.setValue("patientAge", "" as unknown as number);
      form.resetField("patientGender");
      form.setValue("contactNumber", "+91");
    }
    registryScopeRef.current = current;
  }, [registryHospitalAccountId, patientRegistryContext.data?.enabled, patientRegistryContext.data?.ready, form]);

  useEffect(() => {
    if (!isTodaySelected || todaySlotsLoading || todaySlotsError || !todaySlotData || !selectedDate) return;
    const selectedSlot = form.getValues("appointmentSlot");
    if (selectedSlot && !filterPastTimeWindows([], selectedDate, todayBookableSlots)
      .some(slot => slot.appointmentSlot === selectedSlot)) {
      form.setValue("appointmentSlot", "");
    }
  }, [selectedDate, isTodaySelected, todaySlotData, todaySlotsUpdatedAt, todaySlotsLoading, todaySlotsError, form]);

  useEffect(() => {
    // Only a completed, successful refresh can invalidate a saved selection.
    if (!callbackDevicesSuccess || callbackDevicesFetching) return;
    const selectedId = form.getValues("callbackDeviceId");
    if (selectedId && !eligibleCallbackDevices.some((device) => device.id === selectedId)) {
      form.setValue("callbackDeviceId", "", { shouldValidate: true });
    } else if (selectedId) {
      return;
    }
  }, [callbackDevicesSuccess, callbackDevicesFetching, eligibleCallbackDevices, form]);

  const callbackDevicePicker = (
    <FormField
      control={form.control}
      name="callbackDeviceId"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Consultation call-back device</FormLabel>
          <Select value={field.value || ""} onValueChange={field.onChange} disabled={callbackDevicesLoading}>
            <FormControl>
              <SelectTrigger data-testid="select-callback-device">
                <SelectValue placeholder={callbackDevicesLoading ? "Loading registered devices…" : callbackDevicesError ? "Unable to load devices" : "Choose a call-back device"}>
                  {eligibleCallbackDevices.find((device) => device.id === field.value)?.deviceName}
                </SelectValue>
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {eligibleCallbackDevices.map((device) => (
                <SelectItem key={device.id} value={device.id} textValue={device.deviceName} data-testid={`option-callback-device-${device.id}`}>
                  <span className="block text-left">
                    <span className="block font-medium">{device.deviceName}</span>
                    {device.phoneNumber?.trim() && (
                      <span className="block text-xs text-muted-foreground">{device.phoneNumber}</span>
                    )}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
          {callbackDevicesError && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-destructive">Could not load callback devices. {callbackDevicesErrorDetails?.message}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={callbackDevicesFetching}
                onClick={() => void refetchCallbackDevices()}
                data-testid="retry-callback-devices"
              >
                {callbackDevicesFetching ? "Retrying…" : "Retry"}
              </Button>
            </div>
          )}
          {eligibleCallbackDevices.length === 0 && callbackDevicesSuccess && <p role="alert" className="text-sm font-medium text-destructive">Register your phone or tablet in the Perfusion app to receive calls for this consultation.</p>}
          <p className="text-xs text-muted-foreground">Choose the registered phone or tablet assigned to this consultation. No device is preselected.</p>
        </FormItem>
      )}
    />
  );

  const handleReportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setPreparingBookingImages(true);
    try {
      const prepared = await Promise.all(files.map(prepareBookingImage));
      setReportFiles(prev => [
        ...prev,
        ...prepared.filter(({ file }) => !prev.some((existing) =>
          existing.file.name === file.name && existing.file.size === file.size && existing.file.lastModified === file.lastModified
        )),
      ]);
    } catch (error) {
      toast({ title: "Could not prepare image", description: error instanceof Error ? error.message : "Choose the file again and retry.", variant: "destructive" });
    } finally {
      setPreparingBookingImages(false);
    }
  };
  const removeReportFile = (index: number) => {
    setReportFiles(prev => prev.filter((_, i) => i !== index));
  };
  const handleChartFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setPreparingBookingImages(true);
    try {
      const prepared = await Promise.all(files.map(prepareBookingImage));
      setChartFiles(prev => [
        ...prev,
        ...prepared.filter(({ file }) => !prev.some((existing) =>
          existing.file.name === file.name && existing.file.size === file.size && existing.file.lastModified === file.lastModified
        )),
      ]);
    } catch (error) {
      toast({ title: "Could not prepare image", description: error instanceof Error ? error.message : "Choose the file again and retry.", variant: "destructive" });
    } finally {
      setPreparingBookingImages(false);
    }
  };
  const removeChartFile = (index: number) => {
    setChartFiles(prev => prev.filter((_, i) => i !== index));
  };

  const finishBooking = (data: any) => {
    setBookingId(data.bookingNumber || data.id);
    setPerfusionPatientId(data.perfusionPatientId || selectedRegistryPatient?.perfusionPatientId || null);
    setConsultationCategory(data.consultationCategory ?? null);
    if (patientAwareBooking) setBookedPatientCharge(data.amount == null ? "" : String(data.amount));
    queryClient.invalidateQueries({ queryKey: ["/api/bookings"] });
    if (patientRegistryContext.data?.enabled) {
      queryClient.invalidateQueries({ queryKey: getSearchHospitalPatientsQueryKey() });
    }
    queryClient.invalidateQueries({ queryKey: getListCallbackDeviceRemindersQueryKey() });
    if (!patientAwareBooking && paymentMethod === "pay_now") {
      const fee = parseFloat(data.amount || (service as any)?.computedCustomerPrice || service?.consultationFee || "0");
      openCheckout({
        amount: fee,
        bookingId: data.id,
        description: `Consultation: ${data.serviceName}`,
        prefill: { name: form.getValues("patientName"), contact: form.getValues("contactNumber") },
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: ["/api/bookings"] });
          queryClient.invalidateQueries({ queryKey: ["/api/user/dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["/api/billing/my-invoices"] });
          setStep("confirmation");
          toast({ title: "Payment Successful", description: "Your consultation has been booked and paid." });
        },
        onError: (msg) => {
          setStep("confirmation");
          toast({ title: "Payment Pending", description: msg || "You can pay later from the billing page.", variant: "destructive" });
        },
      });
    } else {
      setStep("confirmation");
      queryClient.invalidateQueries({ queryKey: ["/api/bookings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user/dashboard"] });
      toast({ title: "Appointment Confirmed", description: "Your consultation has been booked successfully." });
    }
  };

  const advanceBookingDocumentQueue = (queue: BookingDocumentQueue, nextIndex: number) => {
    if (nextIndex >= queue.documents.length) {
      setBookingDocumentQueue(null);
      setBookingDocumentConfirmation(null);
      setPendingBooking(null);
      setAttachmentUploadError(null);
      finishBooking(queue.booking);
      return;
    }
    const nextQueue = { ...queue, index: nextIndex };
    setBookingDocumentQueue(nextQueue);
    setBookingDocumentConfirmation(nextQueue.documents[nextIndex]);
  };

  const handleBookingDocumentDecision = async (confirmed: boolean) => {
    const queue = bookingDocumentQueue;
    if (!queue) return;
    const document = queue.documents[queue.index];
    setBookingDocumentConfirmation(null);

    if (confirmed) {
      setUploading(true);
      setAttachmentUploadError(null);
      try {
        await caseFileAttachmentMutation.mutateAsync({
          bookingId: queue.booking.id,
          data: {
            file: document.file,
            source: "document",
            category: document.category,
            ...(document.capturedAt ? { capturedAt: document.capturedAt } : {}),
          },
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Please try uploading the selected files again.";
        setAttachmentUploadError(reason);
        setBookingDocumentQueue(null);
        setUploading(false);
        toast({
          title: "Booking created, but document upload needs a retry",
          description: reason,
          variant: "destructive",
        });
        return;
      }
      setUploading(false);
    }

    advanceBookingDocumentQueue(queue, queue.index + 1);
  };

  const attachBookingDocuments = (booking: any) => {
    if (!booking?.id) {
      setAttachmentUploadError("The booking was created, but its Case File could not be identified. Contact support before retrying.");
      return;
    }
    const documents: BookingDocumentUpload[] = [
      ...reportFiles.map(({ file, capturedAt }) => ({ file, capturedAt, category: "general" as const })),
      ...chartFiles.map(({ file, capturedAt }) => ({ file, capturedAt, category: "treatment_chart" as const })),
    ];
    if (documents.length === 0) {
      setPendingBooking(null);
      finishBooking(booking);
      return;
    }
    const queue = { booking, documents, index: 0 };
    setPendingBooking(booking);
    setBookingDocumentQueue(queue);
    setBookingDocumentConfirmation(documents[0]);
    setAttachmentUploadError(null);
  };

  const bookingMutation = useMutation({
    mutationFn: async ({ data, registryRequestId }: { data: BookingFormData; registryRequestId?: string }) => {
      if (!service) throw new Error("Service not found");
      const response = await apiRequest("POST", "/api/bookings", {
        bookingType: "consultation",
        serviceId: service.id,
        serviceName: isEmergencyTeam ? `${emergencyTeam.department} Team` : service.name,
        providerName: isEmergencyTeam ? emergencyTeam.qualification : service.qualification,
        ...(isFollowUpMode && parentBookingId ? { isFollowUp: true, parentBookingId } : {}),
        // Patient fields only sent for new (non-follow-up) bookings; server copies them from parent for follow-ups
        ...(!isFollowUpMode ? {
          patientName: data.patientName,
          patientAge: data.patientAge,
          patientGender: data.patientGender,
          patientContact: data.contactNumber,
          ...(patientAwareBooking ? {
            patientRegistryVersion: 2,
            patientRegistryRequestId: registryRequestId!,
            selectedPatientId: selectedRegistryPatient?.id ?? null,
          } : {}),
          patientWeight: data.patientWeight || null,
          patientAllergies: data.allergyNotSpecified ? null : (data.patientAllergies || null),
          patientAllergyNotSpecified: data.allergyNotSpecified,
          uhidIpNumber: data.uhidIpNumber || null,
        } : {}),
        comorbidities: data.comorbidities || null,
        presentingComplaint: data.presentingComplaint || null,
        provisionalDiagnosis: data.provisionalDiagnosis || null,
        referringPhysician: data.orderingPhysician || null,
        examination: data.examination || null,
        investigations: data.investigations || null,
        appointmentSlot: isEmergencyTeam ? "Emergency - Immediate" : patientAwareBooking ? pricingAppointmentSlot : data.appointmentSlot,
        ...(!patientAwareBooking ? { amount: (service as any).computedCustomerPrice || service.consultationFee } : {}),
        urgency: isEmergencyTeam ? "emergency" : "routine",
        status: "booked",
        paymentStatus: "pending",
        paymentMethod: patientAwareBooking ? "pay_later" : paymentMethod,
        callbackDeviceId: data.callbackDeviceId,
      });
      return response.json();
    },
    onSuccess: (data) => {
      removeConsultationBookingDraft(draftKey);
      draftHydratedKeyRef.current = null;
      setDraftPatientToRefresh(null);
      registryRequestRef.current = null;
      queryClient.invalidateQueries({ queryKey: ["/api/bookings"] });
      if (patientRegistryContext.data?.enabled) {
        queryClient.invalidateQueries({ queryKey: getSearchHospitalPatientsQueryKey() });
      }
      setPendingBooking(data);
      if (reportFiles.length || chartFiles.length) void attachBookingDocuments(data);
      else {
        setPendingBooking(null);
        finishBooking(data);
      }
    },
    onError: (error: any) => {
      const message = error?.message || "Something went wrong. Please try again.";
      toast({
        title: "Booking Failed",
        description: message,
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: BookingFormData) => {
    if (step === "details") {
      setStep("clinical");
    } else if (step === "clinical") {
      setStep("payment");
    } else if (step === "payment") {
      if (patientAwareBooking && paymentMethod !== "pay_later") setPaymentMethod("pay_later");
      if (!isFollowUpMode && (!registryHospitalAccountId || patientRegistryContext.isLoading || patientRegistryContext.isError || !patientRegistryContext.data ||
        (patientRegistryContext.data.enabled && !patientRegistryContext.data.ready))) {
        toast({
          title: patientRegistryContext.data?.enabled && !patientRegistryContext.data.ready ? "Hospital registry setup required" : "Patient registry status is unavailable",
          description: patientRegistryContext.data?.enabled && !patientRegistryContext.data.ready
            ? "Add your hospital City in Profile. The hospital account must also be approved."
            : "Retry loading hospital settings before submitting this booking.",
          variant: "destructive",
        });
        return;
      }
      if (pendingBooking) void attachBookingDocuments(pendingBooking);
      else {
        let registryRequestId: string | undefined;
        if (patientAwareBooking && registryHospitalAccountId) {
          const fingerprint = JSON.stringify({
            data,
            selectedPatientId: selectedRegistryPatient?.id ?? null,
            serviceId: service?.id,
            appointmentSlot: pricingAppointmentSlot,
            paymentMethod: patientAwareBooking ? "pay_later" : paymentMethod,
          });
          if (!registryRequestRef.current || registryRequestRef.current.fingerprint !== fingerprint) {
            registryRequestRef.current = { fingerprint, id: crypto.randomUUID() };
          }
          registryRequestId = registryRequestRef.current.id;
        }
        bookingMutation.mutate({ data, registryRequestId });
      }
    }
  };

  const validateCurrentStep = async () => {
    if (step === "details") {
      if (!isFollowUpMode && (!registryHospitalAccountId || patientRegistryContext.isLoading || patientRegistryContext.isError || !patientRegistryContext.data)) {
        toast({ title: "Patient registry status is unavailable", description: "Retry loading hospital settings before continuing.", variant: "destructive" });
        return;
      }
      if (!isFollowUpMode && patientRegistryContext.data?.enabled && !patientRegistryContext.data.ready) {
        toast({ title: "Hospital City required", description: "Add your hospital City in Profile. The hospital account must also be approved.", variant: "destructive" });
        return;
      }
      if (!validateAgeInput(form.getValues("patientAge")) || !validateWeightInput(form.getValues("patientWeight"))) {
        return false;
      }
      if (patientRegistryContext.data?.enabled && !Number.isInteger(Number(form.getValues("patientAge")))) {
        form.setError("patientAge", { message: "Age must be a whole number" });
        return false;
      }
      const fields: (keyof BookingFormData)[] = ["patientName", "patientAge", "patientGender", "contactNumber", "callbackDeviceId"];
      const formValid = await form.trigger(fields);
      if (!isFollowUpMode && !selectedRegistryPatient && Number(form.getValues("patientAge")) < 1) {
        form.setError("patientAge", { message: "Age must be at least 1" });
        return false;
      }
      const selectedDeviceId = form.getValues("callbackDeviceId");
      if (!selectedDeviceId || !eligibleCallbackDevices.some((device) => device.id === selectedDeviceId)) {
        form.setError("callbackDeviceId", { message: "Register your phone or tablet in the Perfusion app to receive calls for this consultation." });
        return false;
      }

      // appointmentSlot is z.string().optional() in the schema so trigger() alone
      // never rejects it — enforce manually when the consultant has slots to pick from.
      if (!isEmergencyTeam) {
        const slotRequired = consultantAvailableSlots.length > 0 || isCalendarMode;
        const slot = form.getValues("appointmentSlot");
        if (slotRequired && (!slot || slot.trim() === "")) {
          form.setError("appointmentSlot", { message: "Please select an appointment slot" });
          return false;
        }
      }

      return formValid;
    } else if (step === "clinical") {
      return form.trigger(["presentingComplaint"]);
    }
    return Promise.resolve(true);
  };

  const handleNext = async () => {
    const isValid = await validateCurrentStep();
    if (isValid) {
      if (step === "details") {
        setStep("clinical");
      } else if (step === "clinical") {
        setStep("payment");
      }
    }
  };

  if (isLoading) {
    return (
      <div className="clinical-consultation-booking-page space-y-6">
        <Skeleton className="h-8 w-48" />
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-3/4" />
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!service) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <p className="text-muted-foreground">Service not found</p>
          <Link href="/user/consultation">
            <Button variant="outline" className="mt-4">
              Back to Consultations
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (consultant && consultant.status !== "active") {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <h2 className="text-xl font-semibold">Consultant unavailable</h2>
          <p className="mt-2 text-muted-foreground">
            This consultant is not accepting new consultations right now.
          </p>
          <Link href="/user/consultation">
            <Button variant="outline" className="mt-4">
              Back to Consultants
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (step === "confirmation") {
    return (
      <div className="clinical-consultation-booking-page mx-auto max-w-2xl space-y-6">
        <Card>
          <CardContent className="py-12 text-center">
            <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/30">
              <Check className="h-8 w-8 text-green-600 dark:text-green-400" />
            </div>
            <h2 className="mb-2 text-2xl font-semibold">Appointment Confirmed!</h2>
            <p className="mb-6 text-muted-foreground">
              Your video consultation has been scheduled successfully.
            </p>

            <div className="mb-8 rounded-lg border bg-muted/30 p-6 text-left">
              <h3 className="mb-4 font-semibold">Appointment Details</h3>
              <dl className="space-y-2 text-sm">
                {consultationCategory && (
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Consultation type</dt>
                    <dd>{consultationCategory === "follow_up" ? "Follow-up consultation" : "First consultation"}</dd>
                  </div>
                )}
                {patientAwareBooking && bookedPatientCharge !== null && (
                  <div className="flex justify-between border-t pt-2 font-medium">
                    <dt className="text-muted-foreground">Consultation charge</dt>
                    <dd>{bookedPatientCharge === "" ? "Billing pending" : `₹${Number(bookedPatientCharge).toFixed(2)}`}</dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Booking ID</dt>
                  <dd className="font-mono">{bookingId}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{isEmergencyTeam ? "Emergency Team" : "Consultant"}</dt>
                  <dd>{service.name}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{isEmergencyTeam ? "Department" : "Specialization"}</dt>
                  <dd>{service.specialization}</dd>
                </div>
                {!isEmergencyTeam && form.getValues("appointmentSlot") && (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Time Slot</dt>
                  <dd>{form.getValues("appointmentSlot")}</dd>
                </div>
                )}
                {isEmergencyTeam && (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Type</dt>
                  <dd className="text-red-600 font-medium">Emergency</dd>
                </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Patient</dt>
                  <dd>{form.getValues("patientName")}{perfusionPatientId || selectedRegistryPatient?.perfusionPatientId ? <span className="ml-1 font-mono text-muted-foreground">[{perfusionPatientId || selectedRegistryPatient?.perfusionPatientId}]</span> : null}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Status</dt>
                  <dd className="text-green-600 dark:text-green-400">Confirmed</dd>
                </div>
              </dl>
            </div>

            <p className="mb-6 text-center text-sm font-medium text-muted-foreground">Calls and video are made from the Perfusion mobile app.</p>

            <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Link href="/user/orders">
                <Button data-testid="button-view-appointment">View Appointment</Button>
              </Link>
              <Link href="/user/consultation">
                <Button variant="outline">Book Another Consultation</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── Follow-Up Mode: single-page simplified form ──────────────────────────
  if (isFollowUpMode) {
    const hasSlots = !isEmergencyTeam && (consultantAvailableSlots.length > 0 || isCalendarMode);

    const handleFollowUpSubmit = async () => {
      const isValid = await form.trigger(["presentingComplaint", ...(hasSlots ? ["appointmentSlot" as const] : [])]);
      if (!isValid) return;
      const selectedDeviceId = form.getValues("callbackDeviceId");
      if (!selectedDeviceId || !eligibleCallbackDevices.some((device) => device.id === selectedDeviceId)) {
        form.setError("callbackDeviceId", { message: "Register your phone or tablet in the Perfusion app to receive calls for this consultation." });
        return;
      }
      if (pendingBooking) void attachBookingDocuments(pendingBooking);
      else bookingMutation.mutate({ data: form.getValues() });
    };

    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate("/user/orders")}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="seeker-page-banner">
            <h1 className="text-2xl font-semibold tracking-tight">Book Follow-Up</h1>
            <p className="text-muted-foreground">{service.name}</p>
          </div>
        </div>

        {/* Consultant info */}
        <div className="mx-auto max-w-2xl space-y-4">
          <Card>
            <CardContent className="pt-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-semibold">{service.name}</h3>
                  <p className="text-sm text-muted-foreground">{service.qualification}</p>
                  {service.specialization && (
                    <Badge variant="secondary" className="mt-2">{service.specialization}</Badge>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Patient summary (read-only from parent booking) */}
          {parentBooking && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Patient</CardTitle>
                <CardDescription>Details carried from original booking</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                  <div>
                    <dt className="text-muted-foreground">Name</dt>
                    <dd className="font-medium">{parentBooking.patientName}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Age / Gender</dt>
                    <dd className="font-medium">{parentBooking.patientAge}y / {parentBooking.patientGender}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Contact</dt>
                    <dd className="font-medium">{parentBooking.patientContact}</dd>
                  </div>
                  {parentBooking.uhidIpNumber && (
                    <div>
                      <dt className="text-muted-foreground">UHID / IP</dt>
                      <dd className="font-medium">{parentBooking.uhidIpNumber}</dd>
                    </div>
                  )}
                </dl>
              </CardContent>
            </Card>
          )}

          <Form {...form}>
            <form className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Follow-Up Details</CardTitle>
                  <CardDescription>Provide the patient's current status and any updated documents</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  {callbackDevicePicker}

                  {/* Slot picker — reuse existing FormField logic */}
                  {hasSlots && (
                    <FormField
                      control={form.control}
                      name="appointmentSlot"
                      render={({ field }) => {
                        if (consultantAvailableSlots.length > 0) {
                          const visibleSlots: string[] = []; // Weekly legacy entries have no actual appointment date.
                          return (
                            <FormItem>
                              <FormLabel>Appointment Slot</FormLabel>
                              <Select value={field.value || ""} onValueChange={field.onChange}>
                                <FormControl>
                                  <SelectTrigger data-testid="select-appointment-slot">
                                    <SelectValue placeholder={visibleSlots.length === 0 ? "No slots available" : "Select a slot"} />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {visibleSlots.map((slot, i) => (
                                    <SelectItem key={i} value={slot} data-testid={`option-slot-${i}`}>
                                      {slot}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {visibleSlots.length === 0 && (
                                <p className="text-xs text-muted-foreground">{LEGACY_SLOT_UNAVAILABLE_MESSAGE}</p>
                              )}
                              <FormMessage />
                            </FormItem>
                          );
                        }
                        if (!isCalendarMode) return <FormItem />;

                        const calYear = calendarMonth.getFullYear();
                        const calMonthNum = calendarMonth.getMonth();
                        const firstDow = new Date(calYear, calMonthNum, 1).getDay();
                        const daysInMonth = new Date(calYear, calMonthNum + 1, 0).getDate();
                        const cells: (number | null)[] = Array(firstDow).fill(null);
                        for (let d = 1; d <= daysInMonth; d++) cells.push(d);
                        const istTodayDate = getIstClock().date;
                        const toDateStr = (day: number) => {
                          const m = String(calMonthNum + 1).padStart(2, "0");
                          return `${calYear}-${m}-${String(day).padStart(2, "0")}`;
                        };
                        const getOverride = (dateStr: string): ConsultantSlotOverride | undefined =>
                          slotOverrides.find(o => o.date === dateStr);
                        const isDaySelectable = (day: number) => {
                          if (slotOverridesLoading) return false;
                          const dateString = toDateStr(day);
                          if (dateString < istTodayDate) return false;
                          const dayName = getIstWeekday(dateString);
                          const coveredBySchedule = consultantSlotSeries.length > 0
                            ? consultantSlotSeries.some(s => s.days.includes(dayName))
                            : consultantAvailableDays.includes(dayName);
                          if (!coveredBySchedule) return false;
                          const override = getOverride(toDateStr(day));
                          if (override?.isPaused) return false;
                          return true;
                        };
                        const formatDateLabel = (dateStr: string) => {
                          const d = new Date(dateStr + "T12:00:00Z");
                          return new Intl.DateTimeFormat("en-IN", {
                            timeZone: IST_TIME_ZONE,
                            weekday: "short",
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          }).format(d);
                        };
                        const getTimeWindowsForDate = (dateStr: string): { from: string; to: string }[] => {
                          const ov = getOverride(dateStr);
                          if (ov && !ov.isPaused) return [{ from: ov.customFrom || consultantFrom, to: ov.customTo || consultantTo }];
                          if (consultantSlotSeries.length > 0) {
                            const dayName = getIstWeekday(dateStr);
                            return consultantSlotSeries.filter(s => s.days.includes(dayName)).map(s => ({ from: s.from, to: s.to }));
                          }
                          return [{ from: consultantFrom, to: consultantTo }];
                        };
                        return (
                          <FormItem>
                            <FormLabel className="flex items-center gap-2">
                              <CalendarDays className="h-4 w-4" />
                              Select Appointment Date
                            </FormLabel>
                            <div className="rounded-lg border bg-background p-3 space-y-2 mt-1">
                              <div className="flex items-center justify-between">
                                <button type="button" data-testid="btn-cal-prev-month" onClick={() => setCalendarMonth(prev => { const d = new Date(prev); d.setMonth(d.getMonth() - 1); return d; })} className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                                  <ChevronLeft className="h-4 w-4" />
                                </button>
                                <span className="text-sm font-medium">{calendarMonth.toLocaleString("default", { month: "long", year: "numeric" })}</span>
                                <button type="button" data-testid="btn-cal-next-month" onClick={() => setCalendarMonth(prev => { const d = new Date(prev); d.setMonth(d.getMonth() + 1); return d; })} className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                                  <ChevronRight className="h-4 w-4" />
                                </button>
                              </div>
                              <div className="grid grid-cols-7 gap-1 text-center">
                                {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(h => (
                                  <div key={h} className="text-xs font-medium text-muted-foreground py-1">{h}</div>
                                ))}
                                {cells.map((day, idx) => {
                                  if (!day) return <div key={`e-${idx}`} />;
                                  const dateStr = toDateStr(day);
                                  const selectable = isDaySelectable(day);
                                  const isSelected = selectedDate === dateStr;
                          const isToday = toDateStr(day) === istTodayDate;
                                  return (
                                    <button key={dateStr} type="button" data-testid={`cal-date-${dateStr}`} disabled={!selectable}
                                      onClick={() => { setSelectedDate(dateStr); field.onChange(""); }}
                                      className={["h-9 w-full rounded-md text-sm font-medium transition-colors select-none",
                                        !selectable ? "text-muted-foreground/40 cursor-not-allowed" : isSelected ? "bg-primary text-primary-foreground" : "hover:bg-primary/10 hover:text-primary cursor-pointer",
                                        isToday && !isSelected ? "border-2 border-primary" : "border border-transparent",
                                      ].join(" ")}
                                    >{day}</button>
                                  );
                                })}
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground pt-1 border-t">
                                <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded bg-primary" />Selected</span>
                                <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded border-2 border-primary" />Today</span>
                                <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded bg-muted" />Unavailable</span>
                              </div>
                            </div>
                            {selectedDate && !getOverride(selectedDate)?.isPaused && (
                              <div className="space-y-2 pt-1">
                                <p className="text-sm text-muted-foreground flex items-center gap-1.5">
                                  <Clock className="h-3.5 w-3.5" />
                                  Available slots on <span className="font-medium text-foreground">{formatDateLabel(selectedDate)}</span>
                                </p>
                                {(() => {
                                  if (isTodaySelected && todaySlotsLoading) {
                                    return <p className="text-sm text-muted-foreground">Loading available slots…</p>;
                                  }
                                  if (isTodaySelected && todaySlotsError) {
                                    return <p className="text-sm text-muted-foreground">Could not load available slots. Please try again.</p>;
                                  }
                                  const windows = filterPastTimeWindows(getTimeWindowsForDate(selectedDate), selectedDate, todayBookableSlots);
                                  if (windows.length === 0) {
                                    return <p className="text-sm text-muted-foreground">No slots available for today — all windows have passed.</p>;
                                  }
                                  return (
                                    <Select
                                      value={field.value || ""}
                                      onValueChange={field.onChange}
                                    >
                                      <SelectTrigger data-testid="select-time-slot">
                                        <SelectValue placeholder="Select a time slot" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {windows.map(({ from, to, appointmentSlot }, idx) => {
                                          const slotLabel = appointmentSlot ?? `${formatDateLabel(selectedDate)}, ${from}${to ? ` – ${to}` : ""}`;
                                          return (
                                            <SelectItem key={idx} value={slotLabel} data-testid={`option-time-slot-${idx}`}>
                                              {from}{to ? ` – ${to}` : ""}
                                            </SelectItem>
                                          );
                                        })}
                                      </SelectContent>
                                    </Select>
                                  );
                                })()}
                                {field.value && (
                                  <p className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
                                    <Check className="h-3 w-3" />
                                    Slot selected: {field.value}
                                  </p>
                                )}
                              </div>
                            )}
                            <FormMessage />
                          </FormItem>
                        );
                      }}
                    />
                  )}

                  {/* Current status — required */}
                  <FormField
                    control={form.control}
                    name="comorbidities"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Comorbidities / Past Illness (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Enter one condition per line"
                            className="min-h-[88px]"
                            {...field}
                            data-testid="input-comorbidities"
                          />
                        </FormControl>
                        <p className="text-xs text-muted-foreground">Duplicate entries are saved once, ignoring case.</p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="presentingComplaint"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Presenting Complaint / Current Status *</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Describe the current complaint or changes since the last consultation"
                            className="min-h-[88px]"
                            {...field}
                            data-testid="input-presenting-complaint"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <h3 className="pt-1 text-sm font-semibold">Clinical Details</h3>
                  <FormField
                    control={form.control}
                    name="examination"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Examination (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Physical examination findings, vitals, systemic examination..."
                            className="min-h-[80px]"
                            {...field}
                            data-testid="input-examination"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="investigations"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Investigations (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Lab results, imaging findings, ECG findings..."
                            className="min-h-[80px]"
                            {...field}
                            data-testid="input-investigations"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="provisionalDiagnosis"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Provisional Diagnosis (Optional)</FormLabel>
                        <FormControl>
                          <Input placeholder="E.g., Suspected CAD, R/O TB" {...field} data-testid="input-diagnosis" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Upload Reports */}
                  <div className="space-y-2">
                    <FormLabel>Upload Reports (Optional)</FormLabel>
                    <p className="text-xs text-muted-foreground">Upload patient reports, lab results, images</p>
                    <div className="rounded-lg border-2 border-dashed border-muted-foreground/25 p-4">
                      <div className="flex flex-col items-center gap-2">
                        <Upload className="h-6 w-6 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">Select one or more files</p>
                        <Input type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" onChange={handleReportFiles} multiple className="max-w-xs" data-testid="input-report-upload" disabled={!!bookingDocumentQueue || preparingBookingImages} />
                      </div>
                      {reportFiles.length > 0 && (
                        <div className="mt-3 space-y-1">
                          {reportFiles.map((file, i) => (
                            <div key={i} className="flex items-center justify-between rounded border p-2 text-sm">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <FileText className="h-3 w-3" />
                              <span className="min-w-0 truncate max-w-[200px]">{file.file.name}</span>
                              </div>
                              <Button type="button" variant="ghost" size="icon" onClick={() => removeReportFile(i)} data-testid={`button-remove-report-${i}`} disabled={!!bookingDocumentQueue || preparingBookingImages}>
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Upload Treatment Charts */}
                  <div className="space-y-2">
                    <FormLabel>Upload Treatment Charts (Optional)</FormLabel>
                    <p className="text-xs text-muted-foreground">Upload treatment records, nursing charts, medication charts</p>
                    <div className="rounded-lg border-2 border-dashed border-muted-foreground/25 p-4">
                      <div className="flex flex-col items-center gap-2">
                        <Upload className="h-6 w-6 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">Select one or more files</p>
                        <Input type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" onChange={handleChartFiles} multiple className="max-w-xs" data-testid="input-chart-upload" disabled={!!bookingDocumentQueue || preparingBookingImages} />
                      </div>
                      {chartFiles.length > 0 && (
                        <div className="mt-3 space-y-1">
                          {chartFiles.map((file, i) => (
                            <div key={i} className="flex items-center justify-between rounded border p-2 text-sm">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <FileText className="h-3 w-3" />
                              <span className="min-w-0 truncate max-w-[200px]">{file.file.name}</span>
                              </div>
                              <Button type="button" variant="ghost" size="icon" onClick={() => removeChartFile(i)} data-testid={`button-remove-chart-${i}`} disabled={!!bookingDocumentQueue || preparingBookingImages}>
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Payment option */}
                  <div className="rounded-lg border p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <CreditCard className="h-5 w-5 text-muted-foreground" />
                      <span className="font-medium">Payment Option</span>
                    </div>
                    <div className="space-y-3">
                      <label className="flex items-center gap-3 rounded-lg border p-3 cursor-pointer hover:bg-muted/50" data-testid="radio-pay-later">
                        <input type="radio" name="paymentMethod" value="pay_later" checked={paymentMethod === "pay_later"} onChange={() => setPaymentMethod("pay_later")} className="h-4 w-4" />
                        <div>
                          <div className="font-medium">Pay Later</div>
                          <div className="text-sm text-muted-foreground">Pay within 30 days. Invoice will be generated.</div>
                        </div>
                      </label>
                      <label className="flex items-center gap-3 rounded-lg border p-3 cursor-pointer hover:bg-muted/50" data-testid="radio-pay-now">
                        <input type="radio" name="paymentMethod" value="pay_now" checked={paymentMethod === "pay_now"} onChange={() => setPaymentMethod("pay_now")} className="h-4 w-4" />
                        <div>
                          <div className="font-medium">Pay Now</div>
                          <div className="text-sm text-muted-foreground">Mark as paid immediately.</div>
                        </div>
                      </label>
                    </div>
                  </div>

                  {preparingBookingImages && <p role="status" className="text-xs text-muted-foreground">Preparing selected images for upload…</p>}
                  {attachmentUploadError && pendingBooking && (
                    <p role="alert" className="text-sm text-destructive">
                      Your booking is saved, but some files did not upload. Retry to add them to this Case File. {attachmentUploadError}
                    </p>
                  )}
                  <Button
                    type="button"
                    className="w-full"
                    disabled={bookingMutation.isPending || uploading || preparingBookingImages}
                    onClick={handleFollowUpSubmit}
                    data-testid="button-confirm-followup"
                  >
                    {uploading ? "Uploading patient documents..." : pendingBooking && attachmentUploadError ? "Retry file uploads" : bookingMutation.isPending ? "Processing..." : paymentMethod === "pay_now" ? "Confirm & Pay" : "Confirm Follow-Up"}
                  </Button>
                </CardContent>
              </Card>
            </form>
          </Form>
        </div>
        <DocumentShareConfirmation
          open={!!bookingDocumentConfirmation}
          fileName={bookingDocumentConfirmation?.file.name ?? ""}
          category={bookingDocumentConfirmation?.category === "treatment_chart" ? "Treatment Chart" : "General"}
          onCancel={() => void handleBookingDocumentDecision(false)}
          onConfirm={() => void handleBookingDocumentDecision(true)}
        />
      </div>
    );
  }
  // ── End Follow-Up Mode ────────────────────────────────────────────────────

  const stepLabels = ["Patient Details", "Clinical Info", "Confirm"];
  const currentStepIndex = step === "details" ? 0 : step === "clinical" ? 1 : 2;

  return (
    <div
      className="clinical-consultation-booking-page space-y-6"
      data-booking-details-scroll={step === "details" ? "true" : undefined}
    >
      <div className="flex items-center gap-4">
        <Link href="/user/consultation">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="h-5 w-5" />
          </Button>
        </Link>
        <div className="seeker-page-banner">
          <h1 className="text-2xl font-semibold tracking-tight">Book Consultation</h1>
          <p className="text-muted-foreground">{service.name}</p>
        </div>
      </div>

      <div className="mb-8 flex items-center justify-center gap-2">
        {stepLabels.map((label, i) => (
          <div key={i} className="flex items-center gap-2">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium ${
                i === currentStepIndex
                  ? "bg-primary text-primary-foreground !text-white"
                  : i < currentStepIndex
                  ? "bg-green-500 text-white"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {i < currentStepIndex ? <Check className="h-4 w-4" /> : i + 1}
            </div>
            {i < stepLabels.length - 1 && <div className="h-0.5 w-8 bg-muted" />}
          </div>
        ))}
      </div>

      <div className="mx-auto max-w-2xl">
        <Card className="mb-6">
          <CardContent className="pt-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold">{service.name}</h3>
                <p className="text-sm text-muted-foreground">{service.qualification}</p>
                {service.specialization && (
                  <Badge variant="secondary" className="mt-2">
                    {service.specialization}
                  </Badge>
                )}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <Briefcase className="h-3.5 w-3.5" />
                {service.yearsExperience} years experience
              </span>
              <span className="flex items-center gap-1">
                <Video className="h-3.5 w-3.5" />
                Video Consultation
              </span>
            </div>
          </CardContent>
        </Card>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {step === "details" && (
              <Card>
                <CardHeader>
                  <CardTitle>Patient Details</CardTitle>
                  <CardDescription>
                    Enter patient information for the consultation
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* ── Slot selection (non-emergency only) ── */}
                  {!isEmergencyTeam && (
                    <FormField
                      control={form.control}
                      name="appointmentSlot"
                      render={({ field }) => {
                        // ── Legacy mode: pre-seeded slot strings ──
                        if (consultantAvailableSlots.length > 0) {
                          const visibleSlots: string[] = []; // Weekly legacy entries have no actual appointment date.
                          return (
                            <FormItem>
                              <FormLabel>Appointment Slot</FormLabel>
                              <Select value={field.value || ""} onValueChange={field.onChange}>
                                <FormControl>
                                  <SelectTrigger data-testid="select-appointment-slot">
                                    <SelectValue placeholder={visibleSlots.length === 0 ? "No slots available" : "Select a slot"} />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {visibleSlots.map((slot, i) => (
                                    <SelectItem key={i} value={slot} data-testid={`option-slot-${i}`}>
                                      {slot}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {visibleSlots.length === 0 && (
                                <p className="text-xs text-muted-foreground">{LEGACY_SLOT_UNAVAILABLE_MESSAGE}</p>
                              )}
                              <FormMessage />
                            </FormItem>
                          );
                        }

                        // ── Calendar mode: pick a date, then a time window ──
                        if (!isCalendarMode) return <FormItem />;

                        const calYear = calendarMonth.getFullYear();
                        const calMonthNum = calendarMonth.getMonth();
                        const firstDow = new Date(calYear, calMonthNum, 1).getDay();
                        const daysInMonth = new Date(calYear, calMonthNum + 1, 0).getDate();
                        const cells: (number | null)[] = Array(firstDow).fill(null);
                        for (let d = 1; d <= daysInMonth; d++) cells.push(d);

                        const istTodayDate = getIstClock().date;

                        const toDateStr = (day: number) => {
                          const m = String(calMonthNum + 1).padStart(2, "0");
                          return `${calYear}-${m}-${String(day).padStart(2, "0")}`;
                        };

                        const getOverride = (dateStr: string): ConsultantSlotOverride | undefined =>
                          slotOverrides.find(o => o.date === dateStr);

                        const isDaySelectable = (day: number) => {
                          if (slotOverridesLoading) return false; // block all until overrides are confirmed
                          const dateString = toDateStr(day);
                          if (dateString < istTodayDate) return false;
                          const dayName = getIstWeekday(dateString);
                          // Check against slotSeries first, then legacy availableDays
                          const coveredBySchedule = consultantSlotSeries.length > 0
                            ? consultantSlotSeries.some(s => s.days.includes(dayName))
                            : consultantAvailableDays.includes(dayName);
                          if (!coveredBySchedule) return false;
                          const override = getOverride(toDateStr(day));
                          if (override?.isPaused) return false;
                          return true;
                        };

                        const formatDateLabel = (dateStr: string) => {
                          const d = new Date(dateStr + "T12:00:00Z");
                          return new Intl.DateTimeFormat("en-IN", {
                            timeZone: IST_TIME_ZONE,
                            weekday: "short", day: "numeric", month: "short", year: "numeric",
                          }).format(d);
                        };

                        // Returns all available time windows for a given date
                        const getTimeWindowsForDate = (dateStr: string): { from: string; to: string }[] => {
                          const ov = getOverride(dateStr);
                          // A custom override for this specific date → one fixed window
                          if (ov && !ov.isPaused) {
                            return [{ from: ov.customFrom || consultantFrom, to: ov.customTo || consultantTo }];
                          }
                          // slotSeries → return all series that cover this weekday
                          if (consultantSlotSeries.length > 0) {
                            const dayName = getIstWeekday(dateStr);
                            return consultantSlotSeries
                              .filter(s => s.days.includes(dayName))
                              .map(s => ({ from: s.from, to: s.to }));
                          }
                          // Legacy fallback
                          return [{ from: consultantFrom, to: consultantTo }];
                        };

                        return (
                          <FormItem>
                            <FormLabel className="flex items-center gap-2">
                              <CalendarDays className="h-4 w-4" />
                              Select Appointment Date
                            </FormLabel>

                            <div className="rounded-lg border bg-background p-3 space-y-2 mt-1">
                              {/* Month navigation */}
                              <div className="flex items-center justify-between">
                                <button
                                  type="button"
                                  data-testid="btn-cal-prev-month"
                                  onClick={() => setCalendarMonth(prev => {
                                    const d = new Date(prev); d.setMonth(d.getMonth() - 1); return d;
                                  })}
                                  className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                                >
                                  <ChevronLeft className="h-4 w-4" />
                                </button>
                                <span className="text-sm font-medium">
                                  {calendarMonth.toLocaleString("default", { month: "long", year: "numeric" })}
                                </span>
                                <button
                                  type="button"
                                  data-testid="btn-cal-next-month"
                                  onClick={() => setCalendarMonth(prev => {
                                    const d = new Date(prev); d.setMonth(d.getMonth() + 1); return d;
                                  })}
                                  className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                                >
                                  <ChevronRight className="h-4 w-4" />
                                </button>
                              </div>

                              {/* Day headers + grid */}
                              <div className="grid grid-cols-7 gap-1 text-center">
                                {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(h => (
                                  <div key={h} className="text-xs font-medium text-muted-foreground py-1">{h}</div>
                                ))}
                                {cells.map((day, idx) => {
                                  if (!day) return <div key={`e-${idx}`} />;
                                  const dateStr = toDateStr(day);
                                  const selectable = isDaySelectable(day);
                                  const isSelected = selectedDate === dateStr;
                                  const isToday = toDateStr(day) === istTodayDate;
                                  return (
                                    <button
                                      key={dateStr}
                                      type="button"
                                      data-testid={`cal-date-${dateStr}`}
                                      disabled={!selectable}
                                      onClick={() => {
                                        setSelectedDate(dateStr);
                                        field.onChange("");
                                      }}
                                      className={[
                                        "h-9 w-full rounded-md text-sm font-medium transition-colors select-none",
                                        !selectable
                                          ? "text-muted-foreground/40 cursor-not-allowed"
                                          : isSelected
                                          ? "bg-primary text-primary-foreground"
                                          : "hover:bg-primary/10 hover:text-primary cursor-pointer",
                                        isToday && !isSelected
                                          ? "border-2 border-primary"
                                          : "border border-transparent",
                                      ].join(" ")}
                                    >
                                      {day}
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Legend */}
                              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground pt-1 border-t">
                                <span className="flex items-center gap-1">
                                  <span className="inline-block h-3 w-3 rounded bg-primary" />
                                  Selected
                                </span>
                                <span className="flex items-center gap-1">
                                  <span className="inline-block h-3 w-3 rounded border-2 border-primary" />
                                  Today
                                </span>
                                <span className="flex items-center gap-1">
                                  <span className="inline-block h-3 w-3 rounded bg-muted" />
                                  Unavailable
                                </span>
                              </div>
                            </div>

                            {/* Time slot — shown after date is picked, only if not paused */}
                            {selectedDate && !getOverride(selectedDate)?.isPaused && (
                              <div className="space-y-2 pt-1">
                                <p className="text-sm text-muted-foreground flex items-center gap-1.5">
                                  <Clock className="h-3.5 w-3.5" />
                                  Available slots on <span className="font-medium text-foreground">{formatDateLabel(selectedDate)}</span>
                                </p>
                                {(() => {
                                  if (isTodaySelected && todaySlotsLoading) {
                                    return <p className="text-sm text-muted-foreground">Loading available slots…</p>;
                                  }
                                  if (isTodaySelected && todaySlotsError) {
                                    return <p className="text-sm text-muted-foreground">Could not load available slots. Please try again.</p>;
                                  }
                                  const windows = filterPastTimeWindows(getTimeWindowsForDate(selectedDate), selectedDate, todayBookableSlots);
                                  if (windows.length === 0) {
                                    return <p className="text-sm text-muted-foreground">No slots available for today — all windows have passed.</p>;
                                  }
                                  return (
                                    <Select
                                      value={field.value || ""}
                                      onValueChange={field.onChange}
                                    >
                                      <SelectTrigger data-testid="select-time-slot">
                                        <SelectValue placeholder="Select a time slot" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {windows.map(({ from, to, appointmentSlot }, idx) => {
                                          const slotLabel = appointmentSlot ?? `${formatDateLabel(selectedDate)}, ${from}${to ? ` – ${to}` : ""}`;
                                          return (
                                            <SelectItem key={idx} value={slotLabel} data-testid={`option-time-slot-${idx}`}>
                                              {from}{to ? ` – ${to}` : ""}
                                            </SelectItem>
                                          );
                                        })}
                                      </SelectContent>
                                    </Select>
                                  );
                                })()}
                                {field.value && (
                                  <p className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
                                    <Check className="h-3 w-3" />
                                    Slot selected: {field.value}
                                  </p>
                                )}
                              </div>
                            )}

                            <FormMessage />
                          </FormItem>
                        );
                      }}
                    />
                  )}

                  {isEmergencyTeam && (
                    <div className="rounded-lg border border-red-500/30 bg-red-50 dark:bg-red-950/20 p-3">
                      <p className="text-sm font-medium text-red-800 dark:text-red-200">Emergency Consultation - Immediate Response</p>
                      <p className="text-xs text-red-600 dark:text-red-400 mt-1">No slot selection needed. The team will be contacted immediately upon booking.</p>
                    </div>
                  )}

                  {!isFollowUpMode && patientRegistryContext.isLoading && (
                    <div className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground" role="status">Checking hospital patient registry…</div>
                  )}
                  {!isFollowUpMode && (!registryHospitalAccountId || patientRegistryContext.isError) && (
                    <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/40 p-3 text-sm text-destructive" role="alert">
                      <span>{registryHospitalAccountId ? "Hospital registry status could not be confirmed. Booking is paused." : "Your hospital account could not be identified. Sign in again before booking."}</span>
                      {registryHospitalAccountId && <Button type="button" variant="outline" size="sm" onClick={() => void patientRegistryContext.refetch()}>Retry</Button>}
                    </div>
                  )}
                  {!isFollowUpMode && registryHospitalAccountId && patientRegistryContext.data?.enabled && !patientRegistryContext.data.ready && (
                    <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
                      Add your hospital City in Profile before booking. The hospital account must also be approved.
                    </div>
                  )}
                  <div className="grid gap-4 md:grid-cols-3">
                    <FormField
                      control={form.control}
                      name="patientName"
                      render={({ field }) => (
                        <FormItem className="md:col-span-2">
                          <FormLabel>Patient Name *</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="Full name"
                              {...field}
                              maxLength={255}
                              onChange={(event) => {
                                field.onChange(event);
                                if (selectedRegistryPatient && event.target.value.trim() !== selectedRegistryPatient.fullName.trim()) {
                                  setSelectedRegistryPatient(null);
                                  form.setValue("patientAge", "" as unknown as number, { shouldValidate: true });
                                  form.resetField("patientGender");
                                  form.setValue("contactNumber", "+91", { shouldValidate: true });
                                }
                              }}
                              data-testid="input-patient-name"
                              disabled={!!selectedRegistryPatient}
                            />
                          </FormControl>
                          {!isFollowUpMode && registryHospitalAccountId && patientRegistryContext.data?.enabled && patientRegistryContext.data.ready && (
                            <PatientRegistrySelector
                              search={field.value}
                              selected={selectedRegistryPatient}
                              hospitalAccountId={registryHospitalAccountId}
                              onSelect={(patient) => {
                                if (!patient) {
                                  setSelectedRegistryPatient(null);
                                  form.setValue("patientName", "");
                                  form.setValue("patientAge", "" as unknown as number);
                                  form.resetField("patientGender");
                                  form.setValue("contactNumber", "+91");
                                  return;
                                }
                                setSelectedRegistryPatient(patient);
                                form.setValue("patientName", patient.fullName, { shouldValidate: true });
                                form.setValue("patientAge", patient.age, { shouldValidate: true });
                                form.setValue("patientGender", patient.sex, { shouldValidate: true });
                                form.setValue("contactNumber", patient.mobileNumbers[0] || "+91", { shouldValidate: true });
                              }}
                            />
                          )}
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="patientAge"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Age *</FormLabel>
                          <FormControl>
                            <Input
                              type="text"
                              inputMode="decimal"
                              placeholder="Age"
                              {...field}
                              onChange={event => {
                                field.onChange(event);
                                validateAgeInput(event.currentTarget.value);
                              }}
                              disabled={!!selectedRegistryPatient}
                              data-testid="input-patient-age"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="patientGender"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Gender *</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value} disabled={!!selectedRegistryPatient}>
                            <FormControl>
                              <SelectTrigger data-testid="select-gender">
                                <SelectValue placeholder="Select gender" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="male">Male</SelectItem>
                              <SelectItem value="female">Female</SelectItem>
                              <SelectItem value="other">Other</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="contactNumber"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Contact Number *</FormLabel>
                          <FormControl>
                            {selectedRegistryPatient?.mobileNumbers[0] ? <Input {...field} disabled data-testid="input-contact" /> : <PhoneInput
                              {...field}
                              data-testid="input-contact"
                            />}
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  {callbackDevicePicker}

                  <div className="grid gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="patientWeight"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Weight (kg)</FormLabel>
                          <FormControl>
                            <Input
                              type="text"
                              inputMode="decimal"
                              placeholder="e.g., 72"
                              {...field}
                              onChange={event => {
                                field.onChange(event);
                                validateWeightInput(event.currentTarget.value);
                              }}
                              data-testid="input-patient-weight"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="uhidIpNumber"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>UHID / IP Number</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="Hospital IP/UHID number"
                              {...field}
                              data-testid="input-uhid"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="space-y-3">
                    <FormField
                      control={form.control}
                      name="allergyNotSpecified"
                      render={({ field }) => (
                        <FormItem className="flex items-center gap-2">
                          <FormControl>
                            <Checkbox
                              checked={field.value}
                              onCheckedChange={field.onChange}
                              className="border-primary bg-white data-[state=checked]:bg-primary data-[state=checked]:!text-white"
                              data-testid="checkbox-no-allergy"
                            />
                          </FormControl>
                          <FormLabel className="!mt-0 text-sm">No known allergies / Not specified</FormLabel>
                        </FormItem>
                      )}
                    />
                    {!form.watch("allergyNotSpecified") && (
                      <FormField
                        control={form.control}
                        name="patientAllergies"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Allergies</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="e.g., Penicillin, Sulfa drugs"
                                {...field}
                                data-testid="input-allergies"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}
                  </div>

                  <Button
                    type="button"
                    className="w-full"
                    onClick={handleNext}
                    data-testid="button-next-clinical"
                  >
                    Next: Clinical Information
                  </Button>
                </CardContent>
              </Card>
            )}

            {step === "clinical" && (
              <Card>
                <CardHeader>
                  <CardTitle>{isFollowUpMode ? "Current Status" : "Clinical Information"}</CardTitle>
                  <CardDescription>
                    {isFollowUpMode
                      ? "Describe the patient's current condition and any updates since the original consultation"
                      : "Provide clinical details for the specialist to review"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="comorbidities"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Comorbidities / Past Illness (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Enter one condition per line"
                            className="min-h-[88px]"
                            {...field}
                            data-testid="input-comorbidities"
                          />
                        </FormControl>
                        <p className="text-xs text-muted-foreground">Duplicate entries are saved once, ignoring case.</p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="presentingComplaint"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Presenting Complaint *</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="The patient's main complaint or reason for seeking medical attention"
                            className="min-h-[88px]"
                            {...field}
                            data-testid="input-presenting-complaint"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <h3 className="pt-1 text-sm font-semibold">Clinical Details</h3>
                  <FormField
                    control={form.control}
                    name="examination"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Examination (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Physical examination findings, vitals, systemic examination..."
                            className="min-h-[80px]"
                            {...field}
                            data-testid="input-examination"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="investigations"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Investigations (Optional)</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Lab results, imaging findings, ECG findings..."
                            className="min-h-[80px]"
                            {...field}
                            data-testid="input-investigations"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="provisionalDiagnosis"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Provisional Diagnosis (Optional)</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="E.g., Suspected CAD, R/O TB"
                            {...field}
                            data-testid="input-diagnosis"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="orderingPhysician"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Referring Physician (Optional)</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Dr. Name, Qualification"
                            {...field}
                            data-testid="input-physician"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="space-y-2">
                    <FormLabel>Upload Reports (Optional)</FormLabel>
                    <p className="text-xs text-muted-foreground">Upload patient reports, lab results, images</p>
                    <div className="rounded-lg border-2 border-dashed border-muted-foreground/25 p-4">
                      <div className="flex flex-col items-center gap-2">
                        <Upload className="h-6 w-6 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">Select one or more files</p>
                        <Input type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" onChange={handleReportFiles} multiple className="max-w-xs" data-testid="input-report-upload" disabled={!!bookingDocumentQueue || preparingBookingImages} />
                      </div>
                      {reportFiles.length > 0 && (
                        <div className="mt-3 space-y-1">
                          {reportFiles.map((file, i) => (
                            <div key={i} className="flex items-center justify-between rounded border p-2 text-sm">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <FileText className="h-3 w-3" />
                              <span className="min-w-0 truncate max-w-[200px]">{file.file.name}</span>
                              </div>
                              <Button type="button" variant="ghost" size="icon" onClick={() => removeReportFile(i)} data-testid={`button-remove-report-${i}`} disabled={!!bookingDocumentQueue || preparingBookingImages}>
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <FormLabel>Upload Treatment Charts (Optional)</FormLabel>
                    <p className="text-xs text-muted-foreground">Upload treatment records, nursing charts, medication charts</p>
                    <div className="rounded-lg border-2 border-dashed border-muted-foreground/25 p-4">
                      <div className="flex flex-col items-center gap-2">
                        <Upload className="h-6 w-6 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">Select one or more files</p>
                        <Input type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" onChange={handleChartFiles} multiple className="max-w-xs" data-testid="input-chart-upload" disabled={!!bookingDocumentQueue || preparingBookingImages} />
                      </div>
                      {chartFiles.length > 0 && (
                        <div className="mt-3 space-y-1">
                          {chartFiles.map((file, i) => (
                            <div key={i} className="flex items-center justify-between rounded border p-2 text-sm">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <FileText className="h-3 w-3" />
                              <span className="min-w-0 truncate max-w-[200px]">{file.file.name}</span>
                              </div>
                              <Button type="button" variant="ghost" size="icon" onClick={() => removeChartFile(i)} data-testid={`button-remove-chart-${i}`} disabled={!!bookingDocumentQueue || preparingBookingImages}>
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {preparingBookingImages && <p role="status" className="text-xs text-muted-foreground">Preparing selected images for upload…</p>}
                  {attachmentUploadError && pendingBooking && (
                    <p role="alert" className="text-sm text-destructive">
                      Your booking is saved, but some files did not upload. Retry to add them to this Case File. {attachmentUploadError}
                    </p>
                  )}
                  <div className="flex gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setStep("details")}
                      className="flex-1"
                    >
                      Back
                    </Button>
                    <Button
                      type="button"
                      className="flex-1"
                      onClick={handleNext}
                      data-testid="button-proceed-payment"
                    >
                      Proceed to Confirm
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {step === "payment" && (
              <Card>
                <CardHeader>
                  <CardTitle>Confirm Booking</CardTitle>
                  <CardDescription>
                    Review and confirm your consultation booking
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="rounded-lg border bg-muted/30 p-4">
                    <h3 className="mb-3 font-medium">Booking Summary</h3>
                    <dl className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">{isEmergencyTeam ? "Emergency Team" : "Consultant"}</dt>
                        <dd>{service.name}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">{isEmergencyTeam ? "Department" : "Specialization"}</dt>
                        <dd>{service.specialization}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Time Slot</dt>
                        <dd>{patientAwareBooking ? pricingAppointmentSlot : form.getValues("appointmentSlot")}</dd>
                      </div>
                    </dl>
                  </div>

                  <div className="rounded-lg border bg-muted/30 p-4">
                    <h3 className="mb-3 font-medium">Patient Information</h3>
                    <dl className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Name</dt>
                        <dd>{form.getValues("patientName")}{perfusionPatientId || selectedRegistryPatient?.perfusionPatientId ? <span className="ml-1 font-mono text-muted-foreground">[{perfusionPatientId || selectedRegistryPatient?.perfusionPatientId}]</span> : null}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Age / Gender</dt>
                        <dd>{form.getValues("patientAge")} years / {form.getValues("patientGender")}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Contact</dt>
                        <dd>{form.getValues("contactNumber")}</dd>
                      </div>
                      {form.getValues("provisionalDiagnosis") && (
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground">Diagnosis</dt>
                          <dd>{form.getValues("provisionalDiagnosis")}</dd>
                        </div>
                      )}
                    </dl>
                  </div>

                  <div className="rounded-lg border p-4">
                    <div className="mb-4 flex items-center gap-2">
                      <CreditCard className="h-5 w-5 text-muted-foreground" />
                      <span className="font-medium">Payment Option</span>
                    </div>
                    <div className="space-y-3">
                      <label className="flex items-center gap-3 rounded-lg border p-3 cursor-pointer hover:bg-muted/50" data-testid="radio-pay-later">
                        <input type="radio" name="paymentMethod" value="pay_later" checked={paymentMethod === "pay_later"} onChange={() => setPaymentMethod("pay_later")} className="h-4 w-4" />
                        <div>
                          <div className="font-medium">Pay Later</div>
                          <div className="text-sm text-muted-foreground">Pay within 30 days. Invoice will be generated.</div>
                        </div>
                      </label>
                      {!patientAwareBooking && <label className="flex items-center gap-3 rounded-lg border p-3 cursor-pointer hover:bg-muted/50" data-testid="radio-pay-now">
                        <input type="radio" name="paymentMethod" value="pay_now" checked={paymentMethod === "pay_now"} onChange={() => setPaymentMethod("pay_now")} className="h-4 w-4" />
                        <div>
                          <div className="font-medium">Pay Now</div>
                          <div className="text-sm text-muted-foreground">Mark as paid immediately.</div>
                        </div>
                      </label>}
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setStep("clinical")}
                      className="flex-1"
                      disabled={bookingMutation.isPending || uploading || !!pendingBooking}
                    >
                      Back
                    </Button>
                    <Button
                      type="submit"
                      className="flex-1"
                      disabled={bookingMutation.isPending || uploading || preparingBookingImages}
                      data-testid="button-confirm-booking"
                    >
                      {uploading ? "Uploading patient documents..." : pendingBooking && attachmentUploadError ? "Retry file uploads" : bookingMutation.isPending ? "Processing..." : paymentMethod === "pay_now" ? "Confirm & Pay" : "Confirm Booking"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </form>
        </Form>
      </div>
      <DocumentShareConfirmation
        open={!!bookingDocumentConfirmation}
        fileName={bookingDocumentConfirmation?.file.name ?? ""}
        category={bookingDocumentConfirmation?.category === "treatment_chart" ? "Treatment Chart" : "General"}
        onCancel={() => void handleBookingDocumentDecision(false)}
        onConfirm={() => void handleBookingDocumentDecision(true)}
      />
    </div>
  );
}
