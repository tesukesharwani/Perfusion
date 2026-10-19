import { useEffect, useRef, useState } from "react";
import { Camera, FileUp, Image, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { BookingAttachmentUploadInput } from "@/contexts/BookingAttachmentUploadContext";

type Category = BookingAttachmentUploadInput["category"];

export function AppointmentAttachments({
  files, onChange, disabled,
}: {
  files: BookingAttachmentUploadInput[];
  onChange: (files: BookingAttachmentUploadInput[]) => void;
  disabled: boolean;
}) {
  const [category, setCategory] = useState<Category>("general");
  const [camera, setCamera] = useState<Category | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const galleryInput = useRef<HTMLInputElement>(null);
  const documentInput = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const capturePending = useRef(false);
  const filesRef = useRef(files);
  filesRef.current = files;

  useEffect(() => {
    if (!camera || disabled) return;
    let cancelled = false;
    let openedStream: MediaStream | null = null;
    setCameraReady(false);
    setCameraError(false);
    void (async () => {
      try {
        openedStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } }, audio: false,
        });
        if (cancelled) {
          openedStream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = openedStream;
        if (video.current) {
          video.current.srcObject = openedStream;
          await video.current.play();
          if (!cancelled) setCameraReady(true);
        }
      } catch {
        if (!cancelled) {
          setCamera(null);
          setCameraError(true);
        }
      }
    })();
    return () => {
      cancelled = true;
      openedStream?.getTracks().forEach((track) => track.stop());
      stream.current = null;
    };
  }, [camera, disabled]);

  function addFiles(selected: FileList | null) {
    if (!selected || disabled) return;
    onChange([...files, ...Array.from(selected).map((file) => ({ file, category }))]);
  }

  function takePhoto() {
    const preview = video.current;
    if (!preview || !camera || !cameraReady || capturePending.current || disabled) return;
    if (!preview.videoWidth || !preview.videoHeight) return;
    const targetCategory = camera;
    const activeStream = stream.current;
    const canvas = document.createElement("canvas");
    canvas.width = preview.videoWidth;
    canvas.height = preview.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(preview, 0, 0);
    capturePending.current = true;
    canvas.toBlob((blob) => {
      capturePending.current = false;
      // A closed/replaced camera must not attach a late capture to another form.
      if (!blob || stream.current !== activeStream || !activeStream?.active) return;
      onChange([...filesRef.current, {
        file: new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }),
        category: targetCategory,
        capturedAt: new Date().toISOString(),
      }]);
      setCamera(null);
    }, "image/jpeg", 0.95);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {(["general", "treatment_chart"] as const).map((kind) => (
          <DropdownMenu key={kind}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" disabled={disabled || camera !== null}>
                <Paperclip className="mr-2 h-4 w-4" />
                {kind === "general" ? "Upload Reports" : "Treatment Chart"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => { setCategory(kind); setCamera(kind); }}>
                <Camera className="mr-2 h-4 w-4" />Camera / Take Photo
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { setCategory(kind); galleryInput.current?.click(); }}>
                <Image className="mr-2 h-4 w-4" />Photo Gallery
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { setCategory(kind); documentInput.current?.click(); }}>
                <FileUp className="mr-2 h-4 w-4" />Choose File
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
      </div>
      <input ref={galleryInput} type="file" className="hidden" accept="image/*" multiple
        disabled={disabled} onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
      <input ref={documentInput} type="file" className="hidden"
        accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt" multiple
        disabled={disabled} onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
      {camera && (
        <div className="space-y-2 rounded-lg border p-3">
          <video ref={video} muted playsInline autoPlay className="max-h-64 w-full rounded-lg object-contain"
            onLoadedData={() => setCameraReady(true)} />
          <div className="flex gap-2">
            <Button type="button" onClick={takePhoto} disabled={!cameraReady || disabled}>Take Photo</Button>
            <Button type="button" variant="outline" onClick={() => setCamera(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {cameraError && <p className="text-sm text-destructive" role="alert">
        Camera could not be opened. Choose Photo Gallery or Choose File.
      </p>}
      {(["general", "treatment_chart"] as const).map((kind) => {
        const selected = files.map((item, index) => ({ ...item, index })).filter((item) => item.category === kind);
        return selected.length > 0 && (
          <div key={kind} className="space-y-1 text-sm">
            <p className="font-medium">{kind === "general" ? "Upload Reports" : "Treatment Chart"}</p>
            {selected.map((item) => (
              <div key={item.index} className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-all">{item.file.name}</span>
                <Button type="button" variant="ghost" size="sm" disabled={disabled}
                  onClick={() => onChange(files.filter((_, index) => index !== item.index))}>Remove</Button>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
