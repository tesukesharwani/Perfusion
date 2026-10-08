import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useListPatientPricingTargets, getListPatientPricingTargetsQueryKey, useGetPatientRegistryContext, useListHospitalPatientDirectory, useGetHospitalPatient, useListHospitalPatientConsultations, getGetPatientRegistryContextQueryKey, getListHospitalPatientDirectoryQueryKey, getGetHospitalPatientQueryKey, getListHospitalPatientConsultationsQueryKey } from "@workspace/api-client-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertCircle, ArrowLeft, ArrowRight, Clock3, FileText, Hospital, RefreshCw, Search, ShieldCheck, Users } from "lucide-react";

const freshness = { staleTime: 20_000, refetchOnMount: "always" as const, refetchOnWindowFocus: true, gcTime: 60_000 };
const displaySex = (sex: string) => sex.charAt(0).toUpperCase() + sex.slice(1);
const dateLabel = (value: string | null) => {
  if (!value) return "Booking date not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

function StatusPanel({ title, detail, retry }: { title: string; detail: string; retry?: () => void }) {
  return <div className="rounded-xl border border-border bg-card px-6 py-10 text-center" data-testid="patient-status-panel">
    <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-primary/10 text-primary"><AlertCircle className="h-5 w-5" /></div>
    <h3 className="font-semibold">{title}</h3><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{detail}</p>
    {retry && <Button onClick={retry} variant="outline" className="mt-4 gap-2"><RefreshCw className="h-4 w-4" />Try again</Button>}
  </div>;
}

export function PatientsPage({ admin = false }: { admin?: boolean }) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const params = useParams<{ patientId?: string }>();
  const patientId = params.patientId;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [cursorStack, setCursorStack] = useState<Array<string | undefined>>([undefined]);
  const [cursorOwner, setCursorOwner] = useState("");
  const [selectedAdmin, setSelectedAdmin] = useState(() => new URLSearchParams(window.location.search).get("hospitalAccountId") || "");
  const scope = admin ? selectedAdmin : (user?.role === "care_seeker" ? user.id : "");
  const hospitalTargets = useListPatientPricingTargets({ query: { enabled: admin, queryKey: [...getListPatientPricingTargetsQueryKey(), user?.id], ...freshness } });
  const context = useGetPatientRegistryContext(admin ? { hospitalAccountId: scope || undefined } : undefined, {
    query: { enabled: !!scope, queryKey: getGetPatientRegistryContextQueryKey(admin ? { hospitalAccountId: scope } : { hospitalAccountId: user?.id }), ...freshness },
  });
  const active = !!scope && context.data?.enabled === true && context.data?.ready === true;
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setCursorStack([undefined]);
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [search]);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (admin && selectedAdmin) url.searchParams.set("hospitalAccountId", selectedAdmin);
    else if (admin) url.searchParams.delete("hospitalAccountId");
    window.history.replaceState({}, "", url.toString());
  }, [admin, selectedAdmin]);
  const pagingIdentity = `${scope}|${debouncedSearch}|${patientId || ""}`;
  const activeCursorStack = cursorOwner === pagingIdentity ? cursorStack : [undefined];
  const cursor = activeCursorStack[activeCursorStack.length - 1];
  const goPreviousPage = () => {
    setCursorOwner(pagingIdentity);
    setCursorStack(activeCursorStack.slice(0, -1));
  };
  const goNextPage = (nextCursor: string) => {
    setCursorOwner(pagingIdentity);
    setCursorStack([...activeCursorStack, nextCursor]);
  };
  const directoryParams = { hospitalAccountId: scope || undefined, q: debouncedSearch || undefined, cursor };
  const directory = useListHospitalPatientDirectory(directoryParams, {
    query: {
      enabled: active && !patientId,
      queryKey: getListHospitalPatientDirectoryQueryKey(directoryParams),
      ...freshness,
      placeholderData: (previous, previousQuery) => {
        const prior = previousQuery?.queryKey[1] as typeof directoryParams | undefined;
        return prior?.hospitalAccountId === directoryParams.hospitalAccountId && prior?.q === directoryParams.q ? previous : undefined;
      },
    },
  });
  const detailParams = { hospitalAccountId: scope || undefined };
  const patient = useGetHospitalPatient(patientId || "", detailParams, {
    query: { enabled: active && !!patientId, queryKey: getGetHospitalPatientQueryKey(patientId || "", detailParams), ...freshness },
  });
  const historyParams = { hospitalAccountId: scope || undefined };
  const history = useListHospitalPatientConsultations(patientId || "", historyParams, {
    query: {
      enabled: active && !!patientId,
      queryKey: getListHospitalPatientConsultationsQueryKey(patientId || "", historyParams),
      ...freshness,
      placeholderData: (previous, previousQuery) => {
        const prior = previousQuery?.queryKey[1] as typeof historyParams | undefined;
        return previousQuery?.queryKey[0] === `/api/patients/${patientId}/consultations` && prior?.hospitalAccountId === historyParams.hospitalAccountId ? previous : undefined;
      },
    },
  });
  const hospitalName = hospitalTargets.data?.hospitals.find((hospital) => hospital.id === selectedAdmin)?.name;
  const selectedHospital = admin ? selectedAdmin : scope;
  const setHospital = (id: string) => {
    setSelectedAdmin(id);
    setCursorStack([undefined]);
    navigate(patientId ? `/admin/patients/${patientId}?hospitalAccountId=${encodeURIComponent(id)}` : `/admin/patients?hospitalAccountId=${encodeURIComponent(id)}`);
  };
  const basePath = admin ? `/admin/patients` : `/patients`;
  const isLoadingContext = admin ? !!scope && context.isLoading : user?.role === "care_seeker" && context.isLoading;
  const inactive = !isLoadingContext && !!scope && (!context.data?.enabled || !context.data?.ready);
  const errorStatus = (error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    if (/403|denied|forbidden/i.test(message)) return ["Access not available", "This hospital’s patient directory is not available to your account."] as const;
    if (/404|not found/i.test(message)) return ["Patient not found", "This record may not belong to the selected hospital."] as const;
    return ["Could not load patient records", "Your existing rows are still shown where available. Refresh to try again."] as const;
  };
  const profile = patient.data;
  const rows = directory.data?.patients || [];
  const canGoBack = activeCursorStack.length > 1;
  const pageError = directory.isError && !directory.data;

  return <div className="mx-auto max-w-6xl space-y-6" data-testid="page-patients">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-primary"><Hospital className="h-4 w-4" />Hospital registry</div>
        <h1 className="text-3xl font-semibold tracking-tight">{patientId ? "Patient history" : "Patients"}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">A hospital-scoped record of patients linked to consultations booked through Perfusion.</p>
      </div>
      <div className="flex items-center gap-2">
        {patientId && <Link href={`${basePath}${admin && selectedHospital ? `?hospitalAccountId=${encodeURIComponent(selectedHospital)}` : ""}`} className="inline-flex"><Button variant="outline" className="gap-2"><ArrowLeft className="h-4 w-4" />Patient directory</Button></Link>}
        <Button variant="outline" size="icon" aria-label="Refresh patient records" onClick={() => { void context.refetch(); if (patientId) { void patient.refetch(); void history.refetch(); } else void directory.refetch(); }}><RefreshCw className="h-4 w-4" /></Button>
      </div>
    </div>

    {admin && <section className="rounded-xl border bg-card p-4">
      <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground" htmlFor="patient-hospital">Selected hospital</label>
      <select id="patient-hospital" data-testid="select-patient-hospital" value={selectedAdmin} onChange={(event) => setHospital(event.target.value)} className="h-10 w-full max-w-lg rounded-md border border-input bg-background px-3 text-sm">
        <option value="">Choose a hospital to view its records</option>
        {(hospitalTargets.data?.hospitals || []).map((hospital) => <option key={hospital.id} value={hospital.id}>{hospital.name}</option>)}
      </select>
    </section>}
    {admin && !selectedAdmin && !hospitalTargets.isLoading && <div className="rounded-xl border border-dashed bg-card px-5 py-8 text-sm text-muted-foreground">Choose a hospital above to check its registry status and view scoped patient records. There is no global patient directory.</div>}
    {!admin && user?.role !== "care_seeker" && <StatusPanel title="Seeker access required" detail="The patient registry is available to shared-login Seeker Hospital accounts only." />}

    {isLoadingContext && <div className="space-y-3"><Skeleton className="h-20 w-full" /><Skeleton className="h-48 w-full" /></div>}
    {context.isError && !context.isLoading && <StatusPanel title={errorStatus(context.error)[0]} detail="No patient records were requested. Retry to check this hospital’s registry status." retry={() => void context.refetch()} />}
    {inactive && <StatusPanel title="Hospital profile setup required" detail="The patient workflow is available to all Care Seeker hospitals. An approved account and a verified hospital name/city are required for permanent Patient IDs. Review the existing hospital profile in Admin → Users." />}
    {active && !patientId && <>
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary"><Users className="h-5 w-5" /></div><div><p className="font-semibold">{admin ? hospitalName || "Selected hospital" : "Your hospital directory"}</p><p className="text-xs text-muted-foreground">Search by patient name, Perfusion ID, or phone</p></div></div>
        <div className="relative w-full sm:max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input data-testid="input-patient-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search patients" className="pl-9" /></div>
      </div>
      {directory.isLoading && !directory.data ? <div className="space-y-2">{[0,1,2,3].map((key) => <Skeleton key={key} className="h-[82px] w-full rounded-xl" />)}</div> :
        pageError ? <StatusPanel title={errorStatus(directory.error)[0]} detail={errorStatus(directory.error)[1]} retry={() => void directory.refetch()} /> :
        !rows.length ? <div className="rounded-xl border border-dashed bg-card px-6 py-14 text-center"><Users className="mx-auto h-8 w-8 text-primary/70" /><h2 className="mt-3 font-semibold">{debouncedSearch ? "No matching patients" : "No patients recorded yet"}</h2><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">The registry begins with future patient-linked bookings. Historical patients are not automatically merged into this directory.</p></div> :
        <div className="overflow-hidden rounded-xl border bg-card">
          {directory.isError && <div role="alert" className="border-b bg-destructive/5 px-4 py-2 text-sm text-destructive">{errorStatus(directory.error)[1]} <button className="ml-2 underline" onClick={() => void directory.refetch()}>Retry</button></div>}
          <div className="divide-y">{rows.map((row) => <Link key={row.id} href={`${basePath}/${encodeURIComponent(row.id)}${admin && selectedHospital ? `?hospitalAccountId=${encodeURIComponent(selectedHospital)}` : ""}`} className="flex items-center justify-between gap-4 px-4 py-4 transition-colors hover:bg-muted/40" data-testid={`patient-row-${row.id}`}>
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{row.fullName}</span><Badge variant="outline" className="font-mono text-[10px]">{row.perfusionPatientId}</Badge></div><p className="mt-1 text-sm text-muted-foreground">{row.age} years · {displaySex(row.sex)} · {row.mobileNumbers.join(", ") || "No phone recorded"}</p></div><ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </Link>)}</div>
          <div className="flex items-center justify-between border-t px-4 py-3"><span className="text-xs text-muted-foreground">Page of up to 30 records</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={!canGoBack} onClick={goPreviousPage}><ArrowLeft className="mr-1 h-3.5 w-3.5" />Previous</Button><Button size="sm" variant="outline" disabled={!directory.data?.nextCursor || directory.isFetching} onClick={() => directory.data?.nextCursor && goNextPage(directory.data.nextCursor)}>Next<ArrowRight className="ml-1 h-3.5 w-3.5" /></Button></div></div>
        </div>}
    </>}
    {active && patientId && <>
      {patient.isLoading && !profile && <div className="space-y-3"><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>}
      {patient.isError && !profile && <StatusPanel title={errorStatus(patient.error)[0]} detail={errorStatus(patient.error)[1]} retry={() => void patient.refetch()} />}
      {profile && <>
        {patient.isError && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">The patient record could not be refreshed; the saved record remains visible. <button className="underline" onClick={() => void patient.refetch()}>Retry</button></div>}
        <section className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b bg-primary/[.045] p-5">
            <div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Patient record</p><h2 className="mt-1 text-2xl font-semibold">{profile.fullName}</h2><div className="mt-2 flex flex-wrap items-center gap-2"><Badge variant="outline" className="font-mono">{profile.perfusionPatientId}</Badge><span className="text-sm text-muted-foreground">{profile.age} years · {displaySex(profile.sex)}</span></div></div>
            <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 text-primary" />Read-only demographic record</div>
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-[1fr_2fr]"><div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Recorded age and sex</p><p className="mt-1 text-sm">{profile.age} years · {displaySex(profile.sex)}</p></div><div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Saved phone numbers</p><p className="mt-1 text-sm">{profile.mobileNumbers.length ? profile.mobileNumbers.join(" · ") : "No phone numbers recorded"}</p></div></div>
        </section>
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-3"><div><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary"><Clock3 className="h-4 w-4" />Consultation history</div><h2 className="mt-1 text-xl font-semibold">Bookings, newest first</h2></div><span className="text-xs text-muted-foreground">Appointment time shown as saved</span></div>
          {history.isLoading && !history.data ? <div className="space-y-2">{[0,1,2].map((key) => <Skeleton key={key} className="h-28 w-full rounded-xl" />)}</div> :
          history.isError && !history.data ? <StatusPanel title={errorStatus(history.error)[0]} detail={errorStatus(history.error)[1]} retry={() => void history.refetch()} /> :
          !history.data?.consultations.length ? <div className="rounded-xl border border-dashed bg-card px-6 py-12 text-center"><FileText className="mx-auto h-8 w-8 text-primary/70" /><h3 className="mt-3 font-semibold">No linked consultations yet</h3><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">This registry starts with future patient-linked bookings; historic records are not automatically merged.</p></div> :
          <div className="space-y-3">
            {history.isError && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">Could not refresh this page of history; saved rows remain visible. <button className="underline" onClick={() => void history.refetch()}>Retry</button></div>}
            {history.data.consultations.map((item) => <Link key={item.id} href={`/case-file/${encodeURIComponent(item.id)}?history=1&patientId=${encodeURIComponent(patientId)}&hospitalAccountId=${encodeURIComponent(scope)}`} className="block rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-primary/[.02]" data-testid={`consultation-history-${item.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex gap-3"><div className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><FileText className="h-4 w-4" /></div><div><h3 className="font-semibold">{item.serviceName}</h3><p className="mt-1 text-sm text-muted-foreground">{item.providerName || "Consultant not recorded"}</p></div></div><div className="text-right"><Badge variant="secondary">{item.status.replace(/_/g, " ")}</Badge><p className="mt-1 text-sm font-medium">₹{item.amount}</p></div></div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t pt-3 text-xs text-muted-foreground"><span>Booked {dateLabel(item.createdAt)}</span>{item.appointmentSlot && <span>Appointment: {item.appointmentSlot}</span>}<span>{item.category === "first" ? "First consultation" : item.category === "follow_up" ? "Follow-up" : "Category not recorded"}</span><span>View case file</span></div>
            </Link>)}
            <div className="flex justify-between"><Button variant="outline" disabled={!canGoBack} onClick={goPreviousPage}><ArrowLeft className="mr-2 h-4 w-4" />Previous</Button><Button variant="outline" disabled={!history.data.nextCursor || history.isFetching} onClick={() => history.data?.nextCursor && goNextPage(history.data.nextCursor)}>Next page<ArrowRight className="ml-2 h-4 w-4" /></Button></div>
          </div>}
        </section>
      </>}
    </>}
  </div>;
}

export default PatientsPage;
