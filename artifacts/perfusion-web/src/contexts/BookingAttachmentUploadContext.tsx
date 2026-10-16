import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetCaseFileMessagesQueryKey, useCreateCaseFileAttachment } from "@workspace/api-client-react";
import { useAuth } from "@/hooks/use-auth";

export type BookingAttachmentUploadInput = {
  file: File;
  category: "general" | "treatment_chart";
  capturedAt?: string;
};

export type BookingAttachmentUploadItem = BookingAttachmentUploadInput & {
  id: string;
  bookingId: string;
  status: "pending_confirmation" | "pending" | "uploading" | "uploaded" | "failed";
};

type BookingAttachmentUploadContextValue = {
  items: BookingAttachmentUploadItem[];
  enqueue: (bookingId: string, files: BookingAttachmentUploadInput[]) => void;
  confirm: (id: string) => Promise<void>;
  dismiss: (id: string) => void;
};

const BookingAttachmentUploadContext = createContext<BookingAttachmentUploadContextValue | null>(null);

export function BookingAttachmentUploadProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const attachmentMutation = useCreateCaseFileAttachment();
  const [items, setItems] = useState<BookingAttachmentUploadItem[]>([]);
  const itemsRef = useRef(items);
  const drainingRef = useRef(false);
  const queueGenerationRef = useRef(0);
  const previousUserId = useRef<string | null>(null);

  const replaceItems = useCallback((next: BookingAttachmentUploadItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  useEffect(() => {
    const nextUserId = user?.id ?? null;
    if (previousUserId.current && previousUserId.current !== nextUserId) {
      queueGenerationRef.current += 1;
      replaceItems([]);
    }
    previousUserId.current = nextUserId;
  }, [replaceItems, user?.id]);

  const updateItem = useCallback((id: string, update: Partial<BookingAttachmentUploadItem>) => {
    replaceItems(itemsRef.current.map((item) => item.id === id ? { ...item, ...update } : item));
  }, [replaceItems]);

  const dismiss = useCallback((id: string) => {
    replaceItems(itemsRef.current.filter((item) => item.id !== id));
  }, [replaceItems]);

  const drainQueue = useCallback(async (): Promise<void> => {
    if (drainingRef.current) return;
    drainingRef.current = true;
    const generation = queueGenerationRef.current;
    try {
      while (generation === queueGenerationRef.current) {
        const item = itemsRef.current.find((queued) => queued.status === "pending");
        if (!item) break;
        updateItem(item.id, { status: "uploading" });
        try {
          await attachmentMutation.mutateAsync({
            bookingId: item.bookingId,
            data: {
              file: item.file,
              source: "document",
              category: item.category,
              ...(item.capturedAt ? { capturedAt: item.capturedAt } : {}),
            },
          });
          if (generation !== queueGenerationRef.current) break;
          updateItem(item.id, { status: "uploaded" });
          void queryClient.invalidateQueries({ queryKey: getGetCaseFileMessagesQueryKey(item.bookingId) });
          setTimeout(() => dismiss(item.id), 8000);
        } catch {
          if (generation !== queueGenerationRef.current) break;
          updateItem(item.id, { status: "failed" });
        }
      }
    } finally {
      drainingRef.current = false;
      if (itemsRef.current.some((item) => item.status === "pending")) void drainQueue();
    }
  }, [attachmentMutation, dismiss, queryClient, updateItem]);

  // Booking files have already been individually confirmed before submission.
  const enqueue = useCallback((bookingId: string, files: BookingAttachmentUploadInput[]) => {
    const queued = files.map((file, index) => ({
      ...file,
      id: `${bookingId}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      bookingId,
      status: "pending" as const,
    }));
    replaceItems([...itemsRef.current, ...queued]);
    void drainQueue();
  }, [drainQueue, replaceItems]);

  const confirm = useCallback(async (id: string) => {
    const item = itemsRef.current.find((queued) => queued.id === id);
    if (!item || (item.status !== "failed" && item.status !== "pending_confirmation")) return;
    updateItem(id, { status: "pending" });
    void drainQueue();
  }, [drainQueue, updateItem]);

  const value = useMemo(() => ({ items, enqueue, confirm, dismiss }), [items, enqueue, confirm, dismiss]);
  return (
    <BookingAttachmentUploadContext.Provider value={value}>
      {children}
    </BookingAttachmentUploadContext.Provider>
  );
}

export function useBookingAttachmentUploads() {
  const context = useContext(BookingAttachmentUploadContext);
  if (!context) throw new Error("useBookingAttachmentUploads must be used inside BookingAttachmentUploadProvider");
  return context;
}
