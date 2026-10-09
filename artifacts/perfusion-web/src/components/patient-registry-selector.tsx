import { useEffect, useState } from "react";
import { useSearchHospitalPatients, getSearchHospitalPatientsQueryKey, type RegistryPatient } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

export function isValidPatientMobile(value: string) {
  const normalized = value.trim().replace(/[()\s-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(normalized) || /^[6-9]\d{9}$/.test(normalized);
}

type Props = {
  search: string;
  selected: RegistryPatient | null;
  onSelect: (patient: RegistryPatient | null) => void;
  hospitalAccountId?: string;
};

export function PatientRegistrySelector({ search, selected, onSelect, hospitalAccountId }: Props) {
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
      enabled: !!query && query.length <= 255 && !!hospitalAccountId && !selected,
    },
  });

  return (
    <>
      {selected ? (
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-xs text-muted-foreground">[{selected.perfusionPatientId}]</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => onSelect(null)}>Change patient</Button>
        </div>
      ) : hospitalAccountId && query && query === search.trim() ? (
        <>
          {results.isLoading && query && <p className="text-xs text-muted-foreground" aria-live="polite">Searching patients…</p>}
          {hospitalAccountId && results.isError && <div role="alert" className="flex items-center gap-2 text-xs text-destructive"><span>Could not search patients.</span><Button type="button" variant="outline" size="sm" onClick={() => void results.refetch()}>Retry</Button></div>}
          {hospitalAccountId && !!results.data?.length && (
            <div className="max-h-48 space-y-1 overflow-auto rounded-md border bg-background p-1" role="listbox" aria-label="Matching patients">
              {results.data.map((patient: RegistryPatient) => (
                <button key={patient.id} type="button" role="option" aria-selected={false} onClick={() => onSelect(patient)} className="flex min-h-11 w-full flex-col items-start rounded-sm px-2 py-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="text-sm font-medium">{patient.fullName} <span className="font-mono text-xs text-muted-foreground">[{patient.perfusionPatientId}]</span></span>
                  <span className="text-xs text-muted-foreground">{patient.age != null ? `${patient.age} years` : ""}{patient.age != null && patient.sex ? " · " : ""}{patient.sex}</span>
                </button>
              ))}
            </div>
          )}
        </>
      ) : null}
    </>
  );
}
