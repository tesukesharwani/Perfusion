import { useMemo, useState } from "react";
import {
  Activity, CalendarDays, Check, ChevronRight, FileText, Heart,
  LockKeyhole, Maximize2, Mic, MicOff, Paperclip, Phone,
  Send, ShieldCheck, Stethoscope, UserRound, Video, VideoOff, X,
} from "lucide-react";
import "../_group.css";
import "../_proposal.css";

type Role = "provider" | "seeker";
type Entry = { kind: "message" | "advisory"; id: number; author: string; initials: string; time: string; text: string; attachment?: string };
type Detail = "summary" | "profile" | "history" | "chart" | "advise" | "vitals" | null;

const seedEntries: Entry[] = [
  { kind: "message", id: 1, author: "Care team", initials: "CT", time: "10:42", text: "Sharing the latest observations from this morning. She has been comfortable at rest." },
  { kind: "message", id: 2, author: "Dr. Maya Chen", initials: "MC", time: "10:46", text: "Thank you. Please continue the current fluid plan and let me know if her breathing changes.", attachment: "Ward observations · 12 Jun.pdf" },
  { kind: "advisory", id: 3, author: "Clinical advisory · Dr. Maya Chen", initials: "MC", time: "10:51", text: "Continue current management. Review respiratory status during the next routine observation round." },
  { kind: "message", id: 4, author: "Care team", initials: "CT", time: "10:54", text: "Understood. We will update the case file after the round." },
];

function DetailDialog({ detail, onClose, role, onAdvisoryPreview }: { detail: Detail; onClose: () => void; role: Role; onAdvisoryPreview: (text: string) => void }) {
  if (!detail) return null;
  const titles: Record<Exclude<Detail, null>, string> = {
    summary: "Clinical summary", profile: "Patient profile", history: "Consultation history",
    chart: "Observations chart", advise: "Clinical advisory", vitals: "Add vitals",
  };
  return (
    <div className="pcf-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="pcf-dialog" role="dialog" aria-modal="true" aria-labelledby="pcf-dialog-title">
        <header className="pcf-dialog-head"><div><span className="pcf-kicker">Case File · sample</span><h2 id="pcf-dialog-title">{titles[detail]}</h2></div><button className="pcf-icon-btn" onClick={onClose} aria-label="Close"><X size={17} /></button></header>
        <div className="pcf-dialog-body">
          {detail === "summary" && <><div className="pcf-note"><strong>Presenting complaint</strong><p>Increasing shortness of breath over three days, with reduced exercise tolerance.</p></div><div className="pcf-note"><strong>Clinical context</strong><p>Known heart failure with preserved ejection fraction. Admitted for review of symptoms and fluid status.</p></div><div className="pcf-note"><strong>Allergies</strong><p>Penicillin · rash</p></div><div className="pcf-note"><strong>Comorbidities</strong><p>Hypertension · Type 2 diabetes</p></div></>}
          {detail === "profile" && <div className="pcf-profile-grid">{[["Patient", "Eleanor Brooks"], ["Age / sex", "72 years · Female"], ["Hospital", "Northbridge General"], ["Ward", "Medical ward · Bay 4"], ["Consultation", "Cardiology review"], ["Case reference", "PF-2048 · sample"]].map(([label, value]) => <div className="pcf-profile-field" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>}
          {detail === "history" && <div className="pcf-history">{[["12 Jun 2025", "Cardiology review", "Dr. Maya Chen · Follow-up consultation"], ["03 Jun 2025", "Initial assessment", "Dr. Maya Chen · Case opened"], ["28 May 2025", "Care team update", "Northbridge General · Shared observations"]].map(([date, title, by]) => <article key={date}><span>{date}</span><strong>{title}</strong><small>{by}</small></article>)}</div>}
          {detail === "chart" && <div className="pcf-chart-wrap"><table><thead><tr><th>Observed</th><th>BP</th><th>HR</th><th>Resp.</th><th>SpO₂</th><th>Temp.</th></tr></thead><tbody><tr><td>12 Jun · 10:30</td><td>128/76</td><td>84 bpm</td><td>18/min</td><td>97%</td><td>36.8 °C</td></tr><tr><td>12 Jun · 08:15</td><td>132/78</td><td>88 bpm</td><td>19/min</td><td>96%</td><td>36.7 °C</td></tr><tr><td>11 Jun · 20:10</td><td>126/74</td><td>82 bpm</td><td>18/min</td><td>97%</td><td>36.6 °C</td></tr></tbody></table></div>}
          {detail === "advise" && <div className="pcf-form"><p>This advisory is a local design-preview entry only; it will not be saved or shared.</p><label htmlFor="advisory-text">Advisory</label><textarea id="advisory-text" defaultValue="Continue current management. Review respiratory status during the next routine observation round." /><button className="pcf-primary" onClick={(event) => onAdvisoryPreview((event.currentTarget.parentElement?.querySelector("textarea") as HTMLTextAreaElement)?.value || "")}><Check size={15} /> Add preview entry</button></div>}
          {detail === "vitals" && <div className="pcf-form"><p>Demo only — values are not saved to a patient record.</p><div className="pcf-vital-inputs">{[["Blood pressure", "128/76"], ["Heart rate", "84"], ["Respiratory rate", "18"], ["SpO₂", "97"]].map(([label, val]) => <label key={label}>{label}<input defaultValue={val} /></label>)}</div><button className="pcf-primary" onClick={onClose}><Check size={15} /> Close preview</button>{role === "provider" && <small>Vitals entry is not available in the provider view.</small>}</div>}
        </div>
        <footer className="pcf-dialog-foot"><span>Design preview · sample data</span><button className="pcf-secondary" onClick={onClose}>Close</button></footer>
      </section>
    </div>
  );
}

function CaseFile({ role }: { role: Role }) {
  const [entries, setEntries] = useState(seedEntries);
  const [draft, setDraft] = useState("");
  const [detail, setDetail] = useState<Detail>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const canAdvise = role === "provider";
  const canAddVitals = role === "seeker";
  const mine = role === "seeker" ? "Care team" : "Dr. Maya Chen";
  const myInitials = role === "seeker" ? "CT" : "MC";
  const send = () => {
    if (!draft.trim()) return;
    setEntries((old) => [...old, { kind: "message", id: Date.now(), author: "You", initials: myInitials, time: "Now", text: draft.trim() }]);
    setDraft("");
  };
  const attach = (name: string) => {
    setEntries((old) => [...old, { kind: "message", id: Date.now(), author: "You", initials: myInitials, time: "Now", text: "Shared a file in this design preview.", attachment: name }]);
    setAttachOpen(false);
  };
  const addAdvisoryPreview = (text: string) => {
    if (!text.trim()) return;
    setEntries((old) => [...old, { kind: "advisory", id: Date.now(), author: "Clinical advisory · Dr. Maya Chen", initials: "MC", time: "Now", text: text.trim() }]);
    setDetail(null);
  };
  const ordered = useMemo(() => entries, [entries]);
  return (
    <section className="pcf-casefile" aria-label="Clinical Case File">
      <div className="pcf-case-head cf-identity-inner">
        <div className="pcf-patient cf-patient-title">
          <span className="pcf-monogram cf-patient-monogram">EB</span><div className="pcf-patient-copy cf-patient-heading">
            <button className="pcf-name" onClick={() => setDetail("summary")}>Eleanor Brooks <ChevronRight size={14} /></button>
            <div className="pcf-meta cf-patient-meta"><span>72F</span><i />Northbridge General <i />Cardiology review</div>
          </div>
        </div>
        <div className="pcf-head-links">
          <button onClick={() => setDetail("profile")} title="Patient profile"><UserRound size={15} /><span>Profile</span></button>
          <button onClick={() => setDetail("history")} title="Consultation history"><CalendarDays size={15} /><span>History</span></button>
        </div>
      </div>
      <div className="pcf-clinical-strip">
        <button className="pcf-complaint cf-complaint" onClick={() => setDetail("summary")}><span className="pcf-kicker">Presenting complaint</span><strong>Increasing shortness of breath · 3 days</strong><span className="pcf-risk"><Heart size={13} /> Penicillin allergy</span></button>
        <button className="pcf-vitals cf-vitals-dock" onClick={() => setDetail("chart")} aria-label="Open observations chart">
          <span className="pcf-vitals-title"><Activity size={14} /> Latest observations <small>12 Jun · 10:30</small></span>
          <span className="pcf-vital-row"><span><small>BP</small><b>128/76 <em>mmHg</em></b></span><span><small>Heart rate</small><b>84 <em>bpm</em></b></span><span><small>Resp.</small><b>18 <em>/min</em></b></span><span><small>SpO₂</small><b>97<em>%</em></b></span><span><small>Temp.</small><b>36.8<em>°C</em></b></span></span>
          <span className="pcf-chart-link">Full chart <ChevronRight size={13} /></span>
          {canAddVitals && <span className="pcf-add-vitals" onClick={(event) => { event.stopPropagation(); setDetail("vitals"); }}>Add vitals</span>}
        </button>
      </div>
      <div className="pcf-chat-heading cf-panel-head"><div><h2>Case File</h2><span>Secure messages, shared documents and clinical advisories</span></div><span className="pcf-sample-pill"><span /> Design preview · sample data</span></div>
      <div className="pcf-feed cf-feed" aria-label="Case File timeline">
        <div className="pcf-day-divider"><span>Today · 12 June</span></div>
        {ordered.map((entry) => entry.kind === "advisory" ? <article className="pcf-advisory cf-advisory-card" key={entry.id}><div className="pcf-advisory-head"><span><ShieldCheck size={15} /> Clinical Advisory</span><time>{entry.time}</time></div><p>{entry.text}</p><small><LockKeyhole size={11} /> Immutable record · sample</small></article> :
          <div className={`pcf-entry cf-feed-row ${entry.author === "You" || entry.author === mine ? "is-own" : ""}`} key={entry.id}><span className="pcf-avatar cf-feed-avatar">{entry.initials}</span><article className="pcf-message cf-message"><div className="pcf-message-meta"><strong>{entry.author}</strong><time>{entry.time}</time></div><p>{entry.text}</p>{entry.attachment && <button className="pcf-attachment cf-attachment" onClick={() => setDetail("chart")} title={entry.attachment}><FileText size={16} /><span>{entry.attachment}</span><span className="pcf-file-type">PDF</span></button>}</article></div>
        )}
      </div>
      <form className="pcf-compose cf-compose" onSubmit={(event) => { event.preventDefault(); send(); }}>
        <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(); } }} placeholder="Write a secure message…" aria-label="Message" />
        <div className="pcf-compose-bottom">
          <div className="pcf-compose-actions cf-compose-actions">
            <div className="pcf-attach-wrap"><button type="button" className="pcf-tool-btn" onClick={() => setAttachOpen((open) => !open)} aria-expanded={attachOpen}><Paperclip size={15} /> Attach</button>
              {attachOpen && <div className="pcf-attach-menu"><strong>Share in Chat</strong><button type="button" onClick={() => attach("Ward observations · 12 Jun.pdf")}><FileText size={15} /><span><b>Report</b><small>Ward observations · 12 Jun.pdf</small></span></button><button type="button" onClick={() => attach("Treatment chart · 12 Jun.pdf")}><Activity size={15} /><span><b>Treatment chart</b><small>12 Jun · sample chart</small></span></button><small>Sample files only · no upload or persistence</small></div>}
            </div>
            {canAdvise && <button type="button" className="pcf-tool-btn" onClick={() => setDetail("advise")}><Stethoscope size={15} /> Advise</button>}
          </div>
          <button className="pcf-send" type="submit" disabled={!draft.trim()}><Send size={14} /> Send</button>
        </div>
        <div className="pcf-compose-note"><LockKeyhole size={11} /> Local preview only · messages are not sent</div>
      </form>
      <DetailDialog detail={detail} onClose={() => setDetail(null)} role={role} onAdvisoryPreview={addAdvisoryPreview} />
    </section>
  );
}

export function CallWorkspace({ role, compact = false }: { role: Role; compact?: boolean }) {
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const title = role === "seeker" ? "Dr. Maya Chen" : "Care team · Northbridge General";
  return (
    <main className={`pf-call-extraction provider-consultation-call pcf-app ${compact ? "pcf-app--compact" : ""}`}>
      <header className="pcf-topbar">
        <div className="pcf-brand"><span className="pcf-brand-mark">P</span><div><strong>Perfusion</strong><small>Video consultation</small></div></div>
        <div className="pcf-call-meta"><span className="pcf-live-dot" /> Consultation <span className="pcf-call-time">18:42</span></div>
        <span className="pcf-preview-tag">Design preview · sample data</span>
      </header>
      <div className="pcf-workspace">
        <section className="pcf-stage" aria-label="Call participant stage">
          <div className="pcf-stage-top"><span className="pcf-stream-status"><span /> Video preview · no live stream</span><button aria-label="Expand stage" onClick={() => setExpanded((v) => !v)}><Maximize2 size={15} /></button></div>
          <div className={`pcf-participant ${expanded ? "is-expanded" : ""}`}><div className="pcf-person-avatar">{role === "provider" ? "CT" : "MC"}</div><div className="pcf-video-off"><VideoOff size={16} /> Camera off</div><div className="pcf-person-caption"><strong>{title}</strong><span>Sample participant · video not connected</span></div></div>
          <div className="pcf-self-tile"><span className="pcf-self-initials">{role === "provider" ? "MC" : "CT"}</span><div><strong>You</strong><small>Camera off</small></div></div>
          <div className="pcf-stage-footer"><span>Call controls</span><div className="pcf-control-row"><button className={`pcf-round-control ${!micOn ? "is-off" : ""}`} onClick={() => setMicOn((v) => !v)} aria-label={micOn ? "Mute microphone preview" : "Unmute microphone preview"}>{micOn ? <Mic size={17} /> : <MicOff size={17} />}</button><button className={`pcf-round-control ${cameraOn ? "is-on" : "is-off"}`} onClick={() => setCameraOn((v) => !v)} aria-label={cameraOn ? "Turn camera off in preview" : "Turn camera on in preview"}>{cameraOn ? <Video size={17} /> : <VideoOff size={17} />}</button><button className="pcf-end-call" disabled aria-label="End call unavailable in preview" title="Unavailable in design preview"><Phone size={17} /></button></div></div>
        </section>
        <CaseFile role={role} />
      </div>
      <div className="pcf-mobile-callbar"><span><span className="pcf-live-dot" /> Call preview · offline</span><button onClick={() => setMicOn((v) => !v)} aria-label={micOn ? "Mute microphone" : "Unmute microphone"}>{micOn ? <Mic size={16} /> : <MicOff size={16} />}</button><button className="pcf-end-call" disabled aria-label="End call unavailable in preview"><Phone size={16} /></button></div>
    </main>
  );
}
