import { useEffect, useRef, useState } from "react";
import type { CaseFileAttachment, GetCaseFileAttachmentSignedUrl200 } from "@workspace/api-client-react";
import { Download, ImageIcon } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getWebCaseFileAttachmentAccess } from "@/lib/case-file-attachment-access";

function mediaKind(mimeType?: string | null, filename?: string | null) {
  if (/^image\/(jpeg|png|gif|webp|avif|bmp)$/i.test(mimeType || "") || /\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(filename || "")) return "image";
  if (/^video\/(mp4|webm|quicktime)$/i.test(mimeType || "") || /\.(mp4|webm|mov)$/i.test(filename || "")) return "video";
  if (/^audio\/(mpeg|mp3|wav|x-wav|mp4|ogg)$/i.test(mimeType || "") || /\.(mp3|wav|m4a|ogg)$/i.test(filename || "")) return "audio";
  return null;
}

export function CaseFileChatMedia({ bookingId, attachment }: {
  bookingId: string;
  attachment: CaseFileAttachment;
}) {
  const [access, setAccess] = useState<GetCaseFileAttachmentSignedUrl200 | null>(null);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failedPreview, setFailedPreview] = useState(false);
  const refreshAttempted = useRef(false);
  const viewerRefreshAttempted = useRef(false);
  const filename = access?.originalFilename || attachment.originalFilename || "Open secure attachment";
  const kind = mediaKind(access?.mimeType || attachment.mimeType, filename);
  const initialKind = mediaKind(attachment.mimeType, attachment.originalFilename);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setAccess(null);
    setViewerUrl(null);
    setError("");
    setFailedPreview(false);
    refreshAttempted.current = false;
    if (!initialKind && attachment.originalFilename) return;
    const load = async () => {
      try {
        const result = await getWebCaseFileAttachmentAccess(bookingId, attachment.id, "inline", controller.signal);
        if (controller.signal.aborted) return;
        setAccess(result);
        if (mediaKind(result.mimeType || attachment.mimeType, result.originalFilename || attachment.originalFilename)) {
          timer = setTimeout(() => void load(), Math.max(30, (result.expiresIn || 300) - 20) * 1000);
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not open this file.");
      }
    };
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [bookingId, attachment.id, attachment.originalFilename, attachment.mimeType, initialKind]);

  // An expired preview gets one fresh link, not an endless failed-request loop.
  const recoverPreview = async () => {
    if (refreshAttempted.current) { setFailedPreview(true); return; }
    refreshAttempted.current = true;
    try {
      setAccess(await getWebCaseFileAttachmentAccess(bookingId, attachment.id, "inline"));
    } catch { setFailedPreview(true); }
  };
  const recoverViewer = async () => {
    if (viewerRefreshAttempted.current) return;
    viewerRefreshAttempted.current = true;
    try {
      const result = await getWebCaseFileAttachmentAccess(bookingId, attachment.id, "inline");
      setViewerUrl((current) => current ? result.url : null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open this file.");
    }
  };
  const open = async (disposition: "inline" | "attachment") => {
    if (busy) return;
    const download = disposition === "attachment" || !kind || failedPreview;
    const tab = download ? window.open("", "_blank") : null;
    if (download && !tab) {
      setError("Your browser blocked the secure download window. Allow pop-ups and try again.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await getWebCaseFileAttachmentAccess(bookingId, attachment.id, download ? "attachment" : "inline");
      if (tab) tab.location.replace(result.url);
      else {
        viewerRefreshAttempted.current = false;
        setViewerUrl(result.url);
      }
    } catch (cause) {
      tab?.close();
      setError(cause instanceof Error ? cause.message : "Could not open this file.");
    } finally { setBusy(false); }
  };

  return (
    <div className="mt-2 flex max-w-full flex-col items-start gap-2">
      {kind && !failedPreview && (
        <div className="w-[min(60vw,320px)] max-w-full overflow-hidden rounded-xl border border-border/50">
          {kind === "image" ? (
            <button type="button" onClick={() => void open("inline")} disabled={busy} aria-label={`Open ${filename}`} className="block w-full">
              {access?.url ? <img src={access.url} alt={filename} loading="lazy" onError={() => void recoverPreview()} className="block max-h-80 w-full object-contain" />
                : <div className="flex h-44 items-center justify-center"><ImageIcon size={28} /></div>}
            </button>
          ) : kind === "video" ? (
            <video src={access?.url} controls playsInline preload="metadata" onError={() => void recoverPreview()} className="block max-h-80 w-full bg-black" />
          ) : (
            <audio src={access?.url} controls preload="metadata" onError={() => void recoverPreview()} className="block w-full" />
          )}
        </div>
      )}
      {kind && kind !== "image" && !failedPreview && <button type="button" className="text-xs underline" disabled={busy} onClick={() => void open("inline")}>Open</button>}
      <button type="button" className="cf-attachment" onClick={() => void open("attachment")} disabled={busy}>
        <Download size={14} aria-hidden="true" /><span>{busy ? "Preparing secure download…" : filename}</span>
      </button>
      {error && <small className="text-xs text-destructive" role="alert">{error}</small>}
      <Dialog open={!!viewerUrl} onOpenChange={(open) => { if (!open) setViewerUrl(null); }}>
        <DialogContent className="max-h-[95dvh] max-w-5xl overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader><DialogTitle className="break-all pr-6">{filename}</DialogTitle></DialogHeader>
          {viewerUrl && (kind === "image" ? (
            <img src={viewerUrl} alt={filename} onError={() => void recoverViewer()} className="mx-auto max-h-[75dvh] max-w-full object-contain" />
          ) : kind === "video" ? (
            <video src={viewerUrl} controls playsInline onError={() => void recoverViewer()} className="max-h-[75dvh] w-full bg-black" />
          ) : (
            <audio src={viewerUrl} controls onError={() => void recoverViewer()} className="w-full" />
          ))}
          <button type="button" onClick={() => void open("attachment")} disabled={busy} className="inline-flex items-center gap-2 text-sm underline"><Download size={16} />Download original</button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
