import { useEffect, useState } from "react";
import { useSearchHospitalPatients, getSearchHospitalPatientsQueryKey, type RegistryPatient } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function isValidPatientMobile(value: string) {
  const normalized = value.trim().replace(/[()\s-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(normalized) || /^[6-9]\d{9}$/.test(normalized);
}

type Props = {
  selected: RegistryPatient | null;
  onSelect: (patient: RegistryPatient | null) => void;
  hospitalAccountId?: string;
};

export function PatientRegistrySelector({ selected, onSelect, hospitalAccountId }: Props) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const params = query ? { q: query, ...(hospitalAccountId ? { hospitalAccountId } : {}) } : undefined;
  const results = useSearchHospitalPatients(params, {
    query: {
      queryKey: hospitalAccountId
        ? getSearchHospitalPatientsQueryKey(params)
        : ["/api/patients", "missing-hospital-account", query],
      enabled: !!query && !!hospitalAccountId,
    },
  });

  return (
    <section className="space-y-2 rounded-md border bg-muted/20 p-3" aria-label="Hospital patient registry">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">Hospital patient</p>
        {selected && <Button type="button" variant="ghost" size="sm" onClick={() => { onSelect(null); setSearch(""); }}>New patient</Button>}
      </div>
      {selected ? (
        <div className="text-sm" aria-live="polite">
          <p className="font-medium">{selected.fullName} <span className="font-mono text-muted-foreground">[{selected.perfusionPatientId}]</span></p>
          <p className="text-muted-foreground">{selected.age} years · {selected.sex} · {selected.mobileNumbers.join(", ") || "No saved phone"}</p>
        </div>
      ) : (
        <>
          <Input value={search} maxLength={255} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, Patient ID or phone" aria-label="Search hospital patients" />
          {results.isLoading && query && <p className="text-xs text-muted-foreground" aria-live="polite">Searching patients…</p>}
          {hospitalAccountId && results.isError && <div role="alert" className="flex items-center gap-2 text-xs text-destructive"><span>Could not search patients.</span><Button type="button" variant="outline" size="sm" onClick={() => void results.refetch()}>Retry</Button></div>}
          {hospitalAccountId && !!query && !results.isLoading && !results.isError && !results.data?.length && <p className="text-xs text-muted-foreground">No matching patients. Continue as a new patient.</p>}
          {hospitalAccountId && !!results.data?.length && (
            <div className="max-h-48 space-y-1 overflow-auto" role="listbox" aria-label="Matching patients">
              {results.data.map((patient: RegistryPatient) => (
                <button key={patient.id} type="button" role="option" aria-selected={false} onClick={() => onSelect(patient)} className="flex min-h-11 w-full flex-col items-start rounded-sm px-2 py-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="text-sm font-medium">{patient.fullName} <span className="font-mono text-xs text-muted-foreground">[{patient.perfusionPatientId}]</span></span>
                  <span className="text-xs text-muted-foreground">{patient.age} years · {patient.sex} · {patient.mobileNumbers.join(", ")}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
