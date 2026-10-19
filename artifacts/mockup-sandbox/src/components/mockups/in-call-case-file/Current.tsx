import { useState } from "react";
import { ArrowLeft, FileText, Maximize2, PanelRightClose, PanelRightOpen, Phone, Video, VideoOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import "./_group.css";

/**
 * Extracted from video-room.tsx's connected desktop return and
 * InCallWorkspaceLinks. Media, routing, and API-backed documents are stubbed;
 * the call shell, navigation labels, classes and sizing are retained.
 * Nothing in this sandbox initiates a call or reads clinical records.
 */
export function Current() {
  const [panelOpen, setPanelOpen] = useState(true);
  const [workspace, setWorkspace] = useState("reports");
  return (
    <div className="pf-call-extraction provider-consultation-call flex h-screen flex-col bg-background">
      <header className="flex items-center justify-between border-b px-4 py-3 shrink-0">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon"><ArrowLeft className="h-5 w-5" /></Button>
          <div><h1 className="text-lg font-semibold">Video Consultation</h1>
            <p className="text-sm text-muted-foreground">Super Speciality Consultation</p></div>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="outline" className="gap-1.5 text-green-600 border-green-600/30 bg-green-600/10"><Video className="h-3.5 w-3.5" />Live</Badge>
          <Badge variant="secondary">Stream</Badge>
          <Button variant="ghost" size="icon" onClick={() => setPanelOpen((value) => !value)} title={panelOpen ? "Hide patient file" : "Show patient file"}>
            {panelOpen ? <PanelRightClose className="h-5 w-5" /> : <PanelRightOpen className="h-5 w-5" />}
          </Button>
        </div>
      </header>
      <div className="flex flex-1 overflow-hidden">
        <div className="relative flex-1 bg-black">
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/75">
            <VideoOff size={38} /><span>Video stream omitted in this design preview</span>
            <span className="text-xs text-white/45">Extracted call shell • no live connection</span>
          </div>
        </div>
        {panelOpen && (
          <div className="flex min-h-0 w-full flex-col lg:w-auto">
            <div className="flex min-h-0 flex-1 flex-col">
              <nav aria-label="Clinical workspace" className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
                {([["reports", "Reports"], ["chat", "Chat"], ["overview", "Case File"], ["advisories", "Advise"]] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={workspace === value} onClick={() => setWorkspace(value)}
                    className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted">{label}</button>
                ))}
              </nav>
              <div className="min-h-[420px] w-full flex-1 border-0 bg-background lg:w-96">
                <div className="flex h-full flex-col items-center justify-center gap-3 px-7 text-center text-sm text-muted-foreground">
                  <FileText size={28} />
                  <strong>{workspace === "reports" ? "Patient Reports & Documents" : workspace === "chat" ? "Case File · Chat" : workspace === "advisories" ? "Case File · Advise" : "Case File"}</strong>
                  <p>Live clinical data is deliberately disconnected. This baseline preserves the current call shell and outer workspace navigation.</p>
                  {workspace !== "reports" && <p className="text-xs">The live app loads its existing Case File here in an embedded frame.</p>}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      <footer className="flex items-center justify-center gap-4 border-t bg-muted/30 px-4 py-4 shrink-0">
        <Button variant="destructive" aria-label="End call" title="End call" className="h-14 gap-2 rounded-full px-6 font-bold shadow-md">
          <Phone className="h-6 w-6 rotate-[135deg]" />End Call
        </Button>
        <Button variant="secondary" size="icon" className="h-12 w-12 rounded-full"><Maximize2 className="h-5 w-5" /></Button>
      </footer>
    </div>
  );
}
