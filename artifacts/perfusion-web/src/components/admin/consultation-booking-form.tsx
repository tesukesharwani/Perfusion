import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  getGetConsultantBookableSlotsQueryKey, getGetPatientRegistryContextQueryKey, getSearchHospitalPatientsQueryKey,
  useGetConsultantBookableSlots, useGetPatientRegistryContext,
  type AdminBookingCallbackDevice, type RegistryPatient,
} from "@workspace/api-client-react";
import type { Consultant } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { PatientRegistrySelector, isValidPatientMobile } from "@/components/patient-registry-selector";
import { DocumentShareConfirmation } from "@/components/document-share-confirmation";
import { AppointmentAttachments } from "./appointment-attachments";
import { useBookingAttachmentUploads, type BookingAttachmentUploadInput } from "@/contexts/BookingAttachmentUploadContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getIstClock } from "@/lib/consultation-slot-visibility";
import { useToast } from "@/hooks/use-toast";

type HospitalUser = { id: string; role: string; firstName?: string; lastName?: string; email?: string; hospitalName?: string };
type Submission = { payload: Record<string, unknown>; files: BookingAttachmentUploadInput[] };

function lastBookableDate(today: string) {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 29);
  return date.toISOString().slice(0, 10);
}

export function AdminConsultationBookingForm({
  users, consultants, onCreated, onBusyChange,
}: {
  users: HospitalUser[];
  consultants: Consultant[];
  onCreated: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [hospitalId, setHospitalId] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Care Seeker *</Label>
        <Select value={hospitalId} onValueChange={setHospitalId} disabled={busy}>
          <SelectTrigger><SelectValue placeholder="Select a Care Seeker" /></SelectTrigger>
          <SelectContent>
            {users.filter((user) => user.role === "care_seeker").map((user) => (
              <SelectItem key={user.id} value={user.id}>
                {user.hospitalName || `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {hospitalId && (
        <HospitalConsultationFields key={hospitalId} hospitalId={hospitalId}
          consultants={consultants} onCreated={onCreated}
          onBusyChange={(next) => { setBusy(next); onBusyChange(next); }} />
      )}
    </div>
  );
}

function HospitalConsultationFields({
  hospitalId, consultants, onCreated, onBusyChange,
}: {
  hospitalId: string;
  consultants: Consultant[];
  onCreated: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { toast } = useToast();
  const { enqueue } = useBookingAttachmentUploads();
  const [consultantId, setConsultantId] = useState("");
  const today = getIstClock().date;
  const [date, setDate] = useState(today);
  const [slotStart, setSlotStart] = useState("");
  const [appointmentMode, setAppointmentMode] = useState<"available" | "custom">("available");
  const [customStart, setCustomStart] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [patient, setPatient] = useState<RegistryPatient | null>(null);
  const [files, setFiles] = useState<BookingAttachmentUploadInput[]>([]);
  const [pendingSubmission, setPendingSubmission] = useState<Submission | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [allergyNotSpecified, setAllergyNotSpecified] = useState(true);
  const [fields, setFields] = useState({
    patientName: "", patientAge: "", patientGender: "", patientContact: "",
    patientWeight: "", uhidIpNumber: "", patientAllergies: "", comorbidities: "",
    presentingComplaint: "", examination: "", investigations: "", provisionalDiagnosis: "",
  });
  const requestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const submitting = useRef(false);
  const registry = useGetPatientRegistryContext({ hospitalAccountId: hospitalId }, {
    query: {
      queryKey: getGetPatientRegistryContextQueryKey({ hospitalAccountId: hospitalId }),
      retry: false, refetchOnWindowFocus: true,
    },
  });
  const registryReady = !!registry.data && !registry.isError
    && (!registry.data.enabled || registry.data.ready);
  const patientAware = !!registry.data?.enabled && registry.data.ready && registry.data.protocolVersion === 2;
  const {
    data: devices = [], isFetching: devicesLoading, isError: devicesError, refetch: refetchDevices,
  } = useQuery<AdminBookingCallbackDevice[]>({
    queryKey: ["/api/admin/users", hospitalId, "callback-devices"],
    queryFn: () => apiRequest("GET", `/api/admin/users/${encodeURIComponent(hospitalId)}/callback-devices`).then((res) => res.json()),
    staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000, retry: false,
  });
  const slotParams = { start: date, end: date };
  const slots = useGetConsultantBookableSlots(consultantId, slotParams, {
    query: {
      queryKey: getGetConsultantBookableSlotsQueryKey(consultantId, slotParams),
      enabled: appointmentMode === "available" && !!consultantId && !!date, staleTime: 0, refetchInterval: 30_000,
      refetchOnWindowFocus: true, retry: false,
    },
  });
  const availableSlots = slots.data?.dates.flatMap((day) => day.slots) ?? [];
  const selectedSlot = availableSlots.find((slot) => slot.start === slotStart);
  const customInstant = new Date(`${date}T${customStart}:00+05:30`);
  const customValid = !!consultantId && date >= today && date <= lastBookableDate(today)
    && /^\d{2}:\d{2}$/.test(customStart) && customStart <= "23:30"
    && Number.isFinite(customInstant.getTime()) && customInstant.getTime() >= Date.now();
  const selectedAppointment = appointmentMode === "custom"
    ? customValid ? {
        date, start: customStart,
        appointmentSlot: customInstant.toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
        }),
      } : null
    : selectedSlot;
  const previousReadiness = useRef<string | null>(null);
  useEffect(() => {
    if (!registry.data) return;
    const readiness = `${registry.data.enabled}:${registry.data.ready}`;
    if (previousReadiness.current !== null && previousReadiness.current !== readiness) {
      setPatient(null);
      setFields((current) => ({ ...current, patientName: "", patientAge: "", patientGender: "", patientContact: "" }));
      setFiles([]);
      requestRef.current = null;
    }
    previousReadiness.current = readiness;
  }, [registry.data]);

  function update(key: keyof typeof fields, value: string) {
    setFields((current) => ({ ...current, [key]: value }));
  }
  function selectPatient(selected: RegistryPatient | null) {
    setPatient(selected);
    setFields((current) => ({
      ...current, patientName: selected?.fullName ?? "", patientAge: selected ? String(selected.age) : "",
      patientGender: selected?.sex ?? "", patientContact: selected?.mobileNumbers[0] ?? "",
    }));
    // Never carry another patient's files or clinical notes into this selection.
    setFiles([]);
    setFields((current) => ({ ...current, patientWeight: "", uhidIpNumber: "", patientAllergies: "",
      comorbidities: "", presentingComplaint: "", examination: "", investigations: "", provisionalDiagnosis: "" }));
    setAllergyNotSpecified(true);
  }

  const create = useMutation({
    mutationFn: async (submission: Submission) => {
      const response = await apiRequest("POST", "/api/admin/bookings", submission.payload);
      const booking = await response.json();
      if (typeof booking?.id !== "string" || !booking.id) throw new Error("Check your bookings before submitting again.");
      return { booking, files: submission.files };
    },
    onSuccess: ({ booking, files: confirmedFiles }) => {
      if (confirmedFiles.length) enqueue(booking.id, confirmedFiles);
      requestRef.current = null;
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/bookings"] });
      void queryClient.invalidateQueries({ queryKey: getSearchHospitalPatientsQueryKey() });
      toast({ title: "Booking Created", description: "Booking has been created successfully." });
      onBusyChange(false);
      onCreated();
    },
    onError: (error) => {
      submitting.current = false;
      onBusyChange(false);
      if (appointmentMode === "available") void slots.refetch();
      toast({ title: "Booking could not be created",
        description: error instanceof Error ? error.message : "Please check the booking details and try again.",
        variant: "destructive" });
    },
  });
  const busy = create.isPending || pendingSubmission !== null;
  const valid = registryReady && !devicesLoading && !devicesError
    && (appointmentMode === "custom" || (!slots.isFetching && !slots.isError))
    && !!selectedAppointment && devices.some((device) => device.id === deviceId)
    && !!fields.patientName.trim() && fields.patientAge !== "" && Number.isInteger(Number(fields.patientAge))
    && Number(fields.patientAge) >= 0 && Number(fields.patientAge) <= 150 && !!fields.patientGender
    && isValidPatientMobile(fields.patientContact) && !!fields.presentingComplaint.trim()
    && (allergyNotSpecified || !!fields.patientAllergies.trim())
    && (!fields.patientWeight || (Number.isFinite(Number(fields.patientWeight)) && Number(fields.patientWeight) > 0));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !selectedAppointment || busy || submitting.current) return;
    const payload: Record<string, unknown> = {
      bookingType: "consultation", userId: hospitalId, serviceId: consultantId,
      appointmentSlot: selectedAppointment.appointmentSlot, bookableStart: selectedAppointment.date, start: selectedAppointment.start,
      ...(appointmentMode === "custom" ? { customAppointment: true } : {}),
      patientName: fields.patientName.trim(), patientAge: Number(fields.patientAge), patientGender: fields.patientGender,
      patientContact: fields.patientContact.trim(), callbackDeviceId: deviceId,
      patientWeight: fields.patientWeight ? Number(fields.patientWeight) : undefined,
      uhidIpNumber: fields.uhidIpNumber.trim() || undefined,
      patientAllergyNotSpecified: allergyNotSpecified,
      patientAllergies: allergyNotSpecified ? undefined : fields.patientAllergies.trim(),
      comorbidities: fields.comorbidities, presentingComplaint: fields.presentingComplaint.trim(),
      examination: fields.examination.trim() || undefined, investigations: fields.investigations.trim() || undefined,
      provisionalDiagnosis: fields.provisionalDiagnosis.trim() || undefined,
      paymentMethod: "pay_later", urgency: "routine",
      ...(patientAware ? { patientRegistryVersion: 2, selectedPatientId: patient?.id ?? null } : {}),
    };
    if (patientAware) {
      const fingerprint = JSON.stringify(payload);
      if (!requestRef.current || requestRef.current.fingerprint !== fingerprint) {
        requestRef.current = { fingerprint, id: crypto.randomUUID() };
      }
      payload.patientRegistryRequestId = requestRef.current.id;
    }
    const submission = { payload, files: [...files] };
    onBusyChange(true);
    setPendingSubmission(submission);
    setReviewing(true);
  }

  return (
    <>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <div className="space-y-2">
            <Label>Consultant *</Label>
            <Select value={consultantId} onValueChange={(value) => { setConsultantId(value); setSlotStart(""); setCustomStart(""); }}>
              <SelectTrigger><SelectValue placeholder="Select a consultant" /></SelectTrigger>
              <SelectContent>{consultants.map((consultant) => (
                <SelectItem key={consultant.id} value={consultant.id}>{consultant.name}</SelectItem>
              ))}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Appointment *</Label>
            <Select value={appointmentMode} onValueChange={(value) => {
              setAppointmentMode(value as "available" | "custom");
              setSlotStart("");
              setCustomStart("");
            }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="available">Existing availability</SelectItem>
                <SelectItem value="custom">Custom appointment</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="admin-consultation-date">Appointment Date *</Label>
            <Input id="admin-consultation-date" type="date" required value={date} min={today} max={lastBookableDate(today)}
              onChange={(event) => { setDate(event.target.value); setSlotStart(""); }} />
          </div>
          <div className="space-y-2">
            {appointmentMode === "custom" ? (
              <>
                <Label>Start Time (IST) — 30 minutes *</Label>
                <Input type="time" required value={customStart} max="23:30"
                  onChange={(event) => setCustomStart(event.target.value)} />
              </>
            ) : (
              <>
                <Label>Available Slot *</Label>
                <Select value={selectedSlot ? slotStart : ""} onValueChange={setSlotStart} disabled={busy || !consultantId || slots.isFetching || slots.isError}>
                  <SelectTrigger><SelectValue placeholder={slots.isFetching ? "Loading slots…" : "Select an available slot"} /></SelectTrigger>
                  <SelectContent>{availableSlots.map((slot) => (
                    <SelectItem key={`${slot.date}-${slot.start}`} value={slot.start}>{slot.appointmentSlot}</SelectItem>
                  ))}</SelectContent>
                </Select>
                {slots.isError && <Button type="button" variant="outline" size="sm" onClick={() => void slots.refetch()}>Retry</Button>}
              </>
            )}
          </div>
          {registry.isLoading && <p role="status" className="text-sm text-muted-foreground">Checking this Care Seeker’s hospital registry…</p>}
          {registry.isError && <Button type="button" variant="outline" onClick={() => void registry.refetch()}>Retry</Button>}
          {registry.data?.enabled && !registry.data.ready && <p role="alert" className="text-sm text-destructive">
            Add the hospital City in Admin → Users, or have the hospital update City in Profile. The account must also be approved.
          </p>}
          <div className="space-y-2">
            <Label htmlFor="admin-consultation-name">Patient Name *</Label>
            <Input id="admin-consultation-name" required maxLength={255} value={fields.patientName}
              disabled={!!patient} onChange={(event) => update("patientName", event.target.value)} />
            {patientAware && <PatientRegistrySelector search={fields.patientName} selected={patient}
              hospitalAccountId={hospitalId} onSelect={selectPatient} />}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="admin-consultation-age">Age *</Label>
              <Input id="admin-consultation-age" required type="number" min={0} max={150} step={1} value={fields.patientAge}
                disabled={!!patient} onChange={(event) => update("patientAge", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Sex *</Label>
              <Select value={fields.patientGender} onValueChange={(value) => update("patientGender", value)} disabled={busy || !!patient}>
                <SelectTrigger><SelectValue placeholder="Select sex" /></SelectTrigger>
                <SelectContent>{["male", "female", "other"].map((sex) => (
                  <SelectItem key={sex} value={sex}>{sex.charAt(0).toUpperCase() + sex.slice(1)}</SelectItem>
                ))}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="admin-consultation-contact">Patient’s Contact Number *</Label>
            <Input id="admin-consultation-contact" required type="tel" value={fields.patientContact}
              disabled={!!patient?.mobileNumbers[0]} onChange={(event) => update("patientContact", event.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="admin-consultation-weight">Weight (kg)</Label>
              <Input id="admin-consultation-weight" type="number" min="0.01" step="any" value={fields.patientWeight}
                onChange={(event) => update("patientWeight", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-consultation-uhid">UHID / IP Number</Label>
              <Input id="admin-consultation-uhid" value={fields.uhidIpNumber} onChange={(event) => update("uhidIpNumber", event.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Assign user and device *</Label>
            <Select value={devices.some((device) => device.id === deviceId) ? deviceId : ""} onValueChange={setDeviceId}
              disabled={busy || devicesLoading || devicesError || !devices.length}>
              <SelectTrigger><SelectValue placeholder={devicesLoading ? "Loading devices…" : "Select a user / device"} /></SelectTrigger>
              <SelectContent>{devices.map((device) => (
                <SelectItem key={device.id} value={device.id}>{device.staffName} — {device.deviceName}</SelectItem>
              ))}</SelectContent>
            </Select>
            {devicesError && <Button type="button" variant="outline" onClick={() => void refetchDevices()}>Retry loading devices</Button>}
            {!devicesLoading && !devicesError && !devices.length && <p className="text-sm text-muted-foreground">
              No valid linked callback device is available. The Care Seeker must register and link a named device before this consultation can be booked.
            </p>}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allergyNotSpecified} onChange={(event) => setAllergyNotSpecified(event.target.checked)} />
            No known allergies / Not specified
          </label>
          {!allergyNotSpecified && <div className="space-y-2">
            <Label htmlFor="admin-consultation-allergies">Allergies *</Label>
            <Input id="admin-consultation-allergies" required value={fields.patientAllergies}
              onChange={(event) => update("patientAllergies", event.target.value)} />
          </div>}
          {(["comorbidities", "presentingComplaint"] as const).map((key) => (
            <div className="space-y-2" key={key}>
              <Label htmlFor={`admin-consultation-${key}`}>{key === "comorbidities" ? "Comorbidities / Past Illness" : "Presenting Complaint *"}</Label>
              <Textarea id={`admin-consultation-${key}`} required={key === "presentingComplaint"}
                value={fields[key]} onChange={(event) => update(key, event.target.value)} />
            </div>
          ))}
          <p className="font-semibold text-sm">Clinical Details</p>
          {(["examination", "investigations", "provisionalDiagnosis"] as const).map((key) => (
            <div className="space-y-2" key={key}>
              <Label htmlFor={`admin-consultation-${key}`}>{key === "examination" ? "Examination" : key === "investigations" ? "Investigations" : "Provisional Diagnosis"}</Label>
              <Textarea id={`admin-consultation-${key}`} value={fields[key]} onChange={(event) => update(key, event.target.value)} />
            </div>
          ))}
          <AppointmentAttachments files={files} onChange={setFiles} disabled={busy} />
          <p className="text-sm">Pay Later</p>
          <div className="flex justify-end">
            <Button type="submit" disabled={!valid || busy}>{create.isPending ? "Creating..." : "Create Booking"}</Button>
          </div>
        </fieldset>
      </form>
      <Dialog open={reviewing} onOpenChange={(open) => {
        if (!open) { setReviewing(false); setPendingSubmission(null); onBusyChange(false); }
      }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm consultation</DialogTitle>
            <DialogDescription>{String(pendingSubmission?.payload.patientName ?? "")}</DialogDescription>
          </DialogHeader>
          <p className="text-sm">{consultants.find((consultant) => consultant.id === consultantId)?.name}</p>
          <p className="text-sm">{String(pendingSubmission?.payload.appointmentSlot ?? "")}</p>
          <p className="text-sm">Pay Later</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => {
              setReviewing(false); setPendingSubmission(null); onBusyChange(false);
            }}>Back</Button>
            <Button type="button" onClick={() => {
              if (!pendingSubmission || submitting.current) return;
              setReviewing(false);
              if (!pendingSubmission.files.length) {
                submitting.current = true;
                create.mutate(pendingSubmission);
                setPendingSubmission(null);
              }
            }}>Confirm Booking</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DocumentShareConfirmation open={pendingSubmission !== null && !reviewing && pendingSubmission.files.length > 0}
        documents={(pendingSubmission?.files ?? []).map((item) => ({
          fileName: item.file.name, category: item.category === "general" ? "General" : "Treatment Chart",
        }))}
        onCancel={() => { setPendingSubmission(null); onBusyChange(false); }}
        onConfirm={() => {
          if (!pendingSubmission || submitting.current) return;
          submitting.current = true;
          create.mutate(pendingSubmission);
          setPendingSubmission(null);
        }} />
    </>
  );
}

export function AdminBookingUploadStatuses() {
  const { items, confirm } = useBookingAttachmentUploads();
  return <div className="space-y-2">{items.map((item) => (
    <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
      <span className="min-w-0 flex-1 break-all">{item.bookingId} — {item.file.name} — {item.category === "general" ? "Upload Reports" : "Treatment Chart"}</span>
      <span role="status">{item.status === "uploaded" ? "Uploaded" : item.status === "failed" ? "Failed" : item.status === "uploading" ? "Uploading…" : "Pending"}</span>
      {item.status === "failed" && <Button type="button" variant="outline" size="sm" onClick={() => void confirm(item.id)}>Retry</Button>}
    </div>
  ))}</div>;
}
