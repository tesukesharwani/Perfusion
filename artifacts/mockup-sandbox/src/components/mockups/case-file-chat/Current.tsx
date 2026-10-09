import { type FormEvent, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardList,
  ChevronRight,
  LockKeyhole,
  Pencil,
  Search,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import "./_group.css";

type Patient = {
  id: string;
  name: string;
  age: string;
  sex: string;
  mobiles: string[];
  perfusionId: string;
};

const startingPatients: Patient[] = [
  { id: "sample-1", name: "Zoya Mehta", age: "38", sex: "Female", mobiles: ["+91 98765 04821"], perfusionId: "PHC-MUM-02841" },
  { id: "sample-2", name: "Zoya Mehta", age: "61", sex: "Female", mobiles: ["+91 98765 01934"], perfusionId: "PHC-MUM-03107" },
  { id: "sample-3", name: "Arjun Desai", age: "52", sex: "Male", mobiles: ["+91 98765 06228"], perfusionId: "PHC-MUM-02096" },
];

function LockedField({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0 rounded-xl border border-[#E6E9E5] bg-[#F7F8F6] px-3 py-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#78837F]">{label}</div>
      <div className="mt-1 flex min-h-5 items-center justify-between gap-2 text-[13px] font-semibold text-[#253A35]">
        <span className="truncate">{value || "—"}</span>
        <LockKeyhole size={13} className="shrink-0 text-[#89948F]" aria-label="Locked" />
      </div>
    </div>
  );
}

export function Current() {
  const [patients, setPatients] = useState(startingPatients);
  const [selected, setSelected] = useState<Patient | null>(startingPatients[0]);
  const [view, setView] = useState<"booking" | "profile">("booking");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [complaint, setComplaint] = useState("Breathlessness and reduced urine output since morning.");
  const [editing, setEditing] = useState<Patient | null>(null);
  const [directoryQuery, setDirectoryQuery] = useState("");
  const [review, setReview] = useState(false);

  const filteredPatients = patients.filter((patient) =>
    `${patient.name} ${patient.perfusionId} ${patient.mobiles.join(" ")}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const visibleDirectory = patients.filter((patient) =>
    `${patient.name} ${patient.perfusionId} ${patient.mobiles.join(" ")}`.toLowerCase().includes(directoryQuery.trim().toLowerCase()),
  );

  const choosePatient = (patient: Patient) => {
    setSelected(patient);
    setNewName("");
    setQuery(patient.name);
    setSearchOpen(false);
  };

  const startNewPatient = () => {
    setSelected(null);
    setNewName(query);
    setSearchOpen(false);
    setQuery("");
  };

  const beginDirectoryEdit = (patient: Patient) => {
    setEditing({ ...patient });
  };

  const saveDirectoryEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    setPatients((records) => records.map((patient) => patient.id === editing.id ? editing : patient));
    setSelected((patient) => patient?.id === editing.id ? editing : patient);
    setEditing(null);
  };

  return (
    <main className="case-file-mockup mx-auto flex h-[844px] min-h-[844px] w-full max-w-[430px] flex-col overflow-hidden bg-[#F5F7F4] text-[#243631]">
      <header className="flex h-[66px] shrink-0 items-center gap-3 border-b border-[#E8EBE7] bg-white px-4">
        {view === "profile" || review ? (
          <button
            type="button"
            aria-label={view === "profile" ? "Return to booking" : "Return to consultation details"}
            onClick={() => { setView("booking"); setReview(false); }}
            className="grid h-10 w-10 place-items-center rounded-xl text-[#4C635A] hover:bg-[#F3F5F2]"
          >
            <ArrowLeft size={19} />
          </button>
        ) : (
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#EFF4EF] text-[#39755E]">
            <ClipboardList size={19} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[#7D8984]">
            Care Seeker · {view === "profile" ? "Profile" : "Consultations"}
          </div>
          <h1 className="mt-0.5 truncate text-[17px] font-bold tracking-[-0.025em]">
            {view === "profile" ? "Patient directory" : review ? "Review consultation" : "New consultation"}
          </h1>
        </div>
        <span className="grid h-9 w-9 place-items-center rounded-full bg-[#E9F0EA] text-xs font-bold text-[#48745E]">CS</span>
      </header>

      {view === "profile" ? (
        <div className="relative flex-1 overflow-y-auto px-4 pb-5 pt-5">
          <div className="mb-4">
            <p className="text-[12px] leading-[18px] text-[#75827D]">
              Manage patient records for this hospital login.
            </p>
          </div>

          <label className="mb-4 flex h-11 items-center gap-2.5 rounded-xl border border-[#DFE5DF] bg-white px-3.5 shadow-sm shadow-[#31433908]">
            <Search size={16} className="shrink-0 text-[#75827D]" />
            <input
              value={directoryQuery}
              onChange={(event) => setDirectoryQuery(event.target.value)}
              placeholder="Find a patient"
              aria-label="Search patient directory"
              className="w-full border-0 bg-transparent text-[13px] outline-none placeholder:text-[#96A09A]"
            />
            {directoryQuery && (
              <button type="button" aria-label="Clear directory search" onClick={() => setDirectoryQuery("")}>
                <X size={15} className="text-[#77857E]" />
              </button>
            )}
          </label>

          <section className="overflow-hidden rounded-2xl border border-[#E2E7E1] bg-white shadow-sm shadow-[#25352E08]">
            <div className="flex items-center justify-between border-b border-[#EDF0EC] px-4 py-3">
              <div>
                <h2 className="text-[14px] font-bold">Patients</h2>
                <p className="mt-0.5 text-[11px] text-[#7C8882]">Patient ID stays with its record</p>
              </div>
              <span className="rounded-full bg-[#EEF4EE] px-2.5 py-1 text-[11px] font-semibold text-[#47755D]">{visibleDirectory.length} records</span>
            </div>
            <div className="divide-y divide-[#EEF1ED]">
              {visibleDirectory.map((patient) => (
                <div key={patient.id} className="flex items-center gap-3 px-4 py-3.5">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#EDF2ED] text-[#537560]">
                    <UserRound size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-bold">{patient.name}</p>
                    <p className="mt-0.5 truncate text-[11px] text-[#79857F]">
                      {[patient.age ? `${patient.age} years` : null, patient.sex || null, patient.perfusionId].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <button type="button" onClick={() => beginDirectoryEdit(patient)} aria-label={`Edit ${patient.name}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[#537560] hover:bg-[#F1F5F1]">
                    <Pencil size={15} />
                  </button>
                </div>
              ))}
              {visibleDirectory.length === 0 && (
                <div className="px-4 py-8 text-center text-[12px] text-[#79857F]">No matching records.</div>
              )}
            </div>
          </section>

          {editing && (
            <div className="fixed inset-0 z-20 flex items-end bg-[#17302A55] sm:items-center sm:justify-center sm:px-4">
              <form onSubmit={saveDirectoryEdit} className="w-full rounded-t-[24px] border border-[#E5E9E4] bg-white p-5 shadow-2xl sm:max-w-[390px] sm:rounded-[24px]">
                <div className="mb-5 flex items-start justify-between">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.13em] text-[#78857F]">Patient directory</div>
                    <h2 className="mt-1 text-[19px] font-bold tracking-[-0.03em]">Edit patient details</h2>
                  </div>
                  <button type="button" aria-label="Cancel edit" onClick={() => setEditing(null)} className="grid h-9 w-9 place-items-center rounded-lg text-[#718078] hover:bg-[#F3F5F2]">
                    <X size={18} />
                  </button>
                </div>
                <div className="space-y-3">
                  <label className="block text-[11px] font-semibold text-[#697771]">Patient name
                    <input required value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} className="mt-1.5 h-11 w-full rounded-xl border border-[#DEE4DE] bg-[#FBFCFA] px-3 text-[13px] font-medium text-[#263B35] outline-none focus:border-[#76A58B] focus:ring-2 focus:ring-[#76A58B25]" />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-[11px] font-semibold text-[#697771]">Age
                      <input required type="number" min="0" max="150" value={editing.age} onChange={(event) => setEditing({ ...editing, age: event.target.value })} className="mt-1.5 h-11 w-full rounded-xl border border-[#DEE4DE] bg-[#FBFCFA] px-3 text-[13px] font-medium text-[#263B35] outline-none focus:border-[#76A58B] focus:ring-2 focus:ring-[#76A58B25]" />
                    </label>
                    <label className="block text-[11px] font-semibold text-[#697771]">Sex
                      <select required value={editing.sex} onChange={(event) => setEditing({ ...editing, sex: event.target.value })} className="mt-1.5 h-11 w-full rounded-xl border border-[#DEE4DE] bg-[#FBFCFA] px-3 text-[13px] font-medium text-[#263B35] outline-none focus:border-[#76A58B] focus:ring-2 focus:ring-[#76A58B25]">
                        <option>Female</option><option>Male</option><option>Other</option>
                      </select>
                    </label>
                  </div>
                  <fieldset className="space-y-2">
                    <legend className="text-[11px] font-semibold text-[#697771]">Mobile numbers</legend>
                    {editing.mobiles.map((mobile, index) => (
                      <div key={`mobile-${index}`} className="flex items-center gap-2">
                        <input type="tel" aria-label={`Mobile number ${index + 1}`} value={mobile} onChange={(event) => setEditing({ ...editing, mobiles: editing.mobiles.map((number, numberIndex) => numberIndex === index ? event.target.value : number) })} className="h-11 min-w-0 flex-1 rounded-xl border border-[#DEE4DE] bg-[#FBFCFA] px-3 text-[13px] font-medium text-[#263B35] outline-none focus:border-[#76A58B] focus:ring-2 focus:ring-[#76A58B25]" />
                        <button type="button" aria-label={`Remove mobile number ${index + 1}`} onClick={() => setEditing({ ...editing, mobiles: editing.mobiles.filter((_, numberIndex) => numberIndex !== index) })} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[#718078] hover:bg-[#F3F5F2]"><X size={15} /></button>
                      </div>
                    ))}
                    <button type="button" onClick={() => setEditing({ ...editing, mobiles: [...editing.mobiles, ""] })} className="text-[11px] font-semibold text-[#477455]">+ Add mobile number</button>
                  </fieldset>
                  <div className="flex h-10 items-center justify-between rounded-xl bg-[#F3F5F2] px-3 text-[11px] text-[#728078]">
                    <span>Perfusion Patient ID</span><span className="font-mono font-semibold text-[#52675D]">{editing.perfusionId}</span>
                  </div>
                </div>
                <button type="submit" className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#274E3E] text-[13px] font-semibold text-white shadow-sm hover:bg-[#1F4334]">
                  <Check size={16} /> Save patient details
                </button>
              </form>
            </div>
          )}
        </div>
      ) : review ? (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="mb-4 rounded-2xl border border-[#E1E7E0] bg-white p-4">
            <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#78857F]">Patient identity</div>
            <div className="mt-2 text-[16px] font-bold">{selected?.name || newName || "—"}</div>
            {selected && <div className="mt-1 text-[11px] font-mono text-[#738078]">{selected.perfusionId}</div>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <LockedField label="Age" value={selected?.age || null} />
              <LockedField label="Sex" value={selected?.sex || null} />
            </div>
          </div>
          <div className="rounded-2xl border border-[#E1E7E0] bg-white p-4">
            <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#78857F]">Presenting complaint</div>
            <p className="mt-2 text-[13px] leading-5">{complaint || "—"}</p>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 pb-5 pt-4">
          <div className="mb-4 flex items-center gap-2">
            <div className="flex h-7 items-center gap-1.5 rounded-full bg-[#E9F0EA] px-2.5 text-[10px] font-semibold text-[#426C53]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4A8D69]" /> Step 1 of 2
            </div>
            <span className="text-[11px] text-[#7A8781]">Patient details</span>
          </div>

          <section className="mb-4 flex items-center gap-3 rounded-2xl border border-[#E2E8E1] bg-white px-3.5 py-3 shadow-sm shadow-[#24382C08]">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#EDF3ED] text-[#50755E]"><UsersRound size={18} /></div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12px] font-bold">Dr. Ayesha Patel</div>
              <div className="mt-0.5 text-[11px] text-[#738078]">Critical Care · Fri, 9 Oct · 10:30 PM</div>
            </div>
            <span className="rounded-full bg-[#F1F5F0] px-2 py-1 text-[10px] font-semibold text-[#56715F]">Consultation</span>
          </section>

          <section className="mb-4 rounded-[19px] border border-[#E0E6DF] bg-white p-3.5 shadow-sm shadow-[#24382C08]">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-bold tracking-[-0.01em]">Patient</h2>
                <p className="mt-0.5 text-[10px] text-[#7E8B84]">Identity stays with the selected record</p>
              </div>
              <span className="flex items-center gap-1 rounded-full bg-[#EFF5EF] px-2 py-1 text-[10px] font-semibold text-[#4E775C]">
                <ShieldCheck size={13} /> Existing record
              </span>
            </div>

            {selected ? (
              <>
                <div className="flex items-center gap-2 rounded-xl border border-[#E0E8E0] bg-[#F6F8F5] px-3 py-2.5">
                  <UserRound size={16} className="shrink-0 text-[#62816B]" />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{selected.name}</span>
                  <LockKeyhole size={14} className="shrink-0 text-[#809087]" />
                  <button type="button" onClick={() => { setQuery(selected.name); setSearchOpen(true); }} className="shrink-0 rounded-lg px-1.5 py-1 text-[11px] font-semibold text-[#427255] hover:bg-[#E7F0E7]">Switch</button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <LockedField label="Age" value={selected.age || null} />
                  <LockedField label="Sex" value={selected.sex || null} />
                </div>
                <div className="mt-2">
                  <LockedField label="Mobile numbers" value={selected.mobiles.filter(Boolean).join(" · ") || null} />
                </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF0EC] pt-2.5">
                  <span className="text-[10px] font-mono text-[#79877F]">ID · {selected.perfusionId}</span>
                  <button type="button" onClick={() => setView("profile")} className="flex items-center gap-1 rounded-lg py-1 pl-2 text-[11px] font-semibold text-[#396A4E] hover:bg-[#F1F5F0]">
                    Edit in Profile <ChevronRight size={14} />
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <label className="mb-1 block text-[11px] font-semibold text-[#68776F]">Patient name</label>
                <input autoFocus value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Enter patient name" aria-label="Patient name" className="h-11 w-full rounded-xl border border-[#DDE5DE] bg-[#FAFBF9] px-3 text-[13px] font-medium outline-none focus:border-[#76A58B] focus:ring-2 focus:ring-[#76A58B25]" />
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <input placeholder="Age" aria-label="Patient age" className="h-10 rounded-xl border border-[#DDE5DE] bg-[#FAFBF9] px-3 text-[12px] outline-none focus:border-[#76A58B]" />
                  <select aria-label="Patient sex" className="h-10 rounded-xl border border-[#DDE5DE] bg-[#FAFBF9] px-3 text-[12px] text-[#76837D]">
                    <option value="">Sex</option><option>Female</option><option>Male</option><option>Other</option>
                  </select>
                </div>
              </div>
            )}

            {searchOpen && (
              <div className="mt-3 border-t border-[#EBEFEB] pt-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-[#DDE5DE] bg-[#FAFBF9] px-3">
                    <Search size={15} className="shrink-0 text-[#85928B]" />
                    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search patient name" aria-label="Search existing patients" className="w-full min-w-0 bg-transparent text-[12px] outline-none placeholder:text-[#97A29B]" />
                  </label>
                  <button type="button" onClick={() => setSearchOpen(false)} aria-label="Close patient search" className="grid h-9 w-9 place-items-center rounded-xl text-[#718078] hover:bg-[#F1F4F0]"><X size={17} /></button>
                </div>
                <div role="listbox" aria-label="Matching patients" className="max-h-[168px] space-y-1 overflow-y-auto">
                  {filteredPatients.map((patient) => (
                    <button key={patient.id} type="button" role="option" aria-selected={selected?.id === patient.id} onClick={() => choosePatient(patient)} className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors ${selected?.id === patient.id ? "border-[#CFE0CF] bg-[#F2F7F1]" : "border-transparent hover:bg-[#F4F6F3]"}`}>
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#EAF0E9] text-[#587561]"><UserRound size={15} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-bold">{patient.name}</span>
                        <span className="mt-0.5 block truncate text-[10px] text-[#78857E]">
                          {patient.age ? `${patient.age} years` : ""}{patient.age && patient.sex ? " · " : ""}{patient.sex}{patient.sex ? " · " : ""}{patient.perfusionId}
                        </span>
                      </span>
                      {selected?.id === patient.id ? <Check size={15} className="shrink-0 text-[#477955]" /> : null}
                    </button>
                  ))}
                  {filteredPatients.length === 0 && query.trim() && (
                    <div className="px-2 py-2 text-[11px] text-[#7A8781]">No matching record.</div>
                  )}
                </div>
                <button type="button" onClick={startNewPatient} className="mt-2 flex min-h-9 w-full items-center justify-center rounded-lg border border-dashed border-[#D9E2D9] text-[11px] font-semibold text-[#4C7557] hover:bg-[#F5F8F3]">
                  Use a new patient record
                </button>
              </div>
            )}
          </section>

          <section className="rounded-[19px] border border-[#E2E8E1] bg-white p-3.5 shadow-sm shadow-[#24382C08]">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[13px] font-bold">Clinical details</h2>
              <span className="text-[10px] text-[#87928C]">This consultation</span>
            </div>
            <label className="block text-[10px] font-semibold text-[#748078]">Presenting complaint
              <textarea value={complaint} onChange={(event) => setComplaint(event.target.value)} rows={2} className="mt-1.5 block w-full resize-none rounded-xl border border-[#E2E8E1] bg-[#FAFBF9] px-3 py-2.5 text-[12px] font-medium leading-[18px] text-[#293D36] outline-none focus:border-[#78A58A] focus:ring-2 focus:ring-[#78A58A25]" />
            </label>
          </section>
          <button type="button" onClick={() => setReview(true)} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#284F3D] text-[12px] font-semibold text-white shadow-sm hover:bg-[#224432]">
            Review consultation <ArrowRight size={15} />
          </button>
        </div>
      )}
    </main>
  );
}