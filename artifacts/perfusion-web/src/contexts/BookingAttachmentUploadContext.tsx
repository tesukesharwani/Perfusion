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
  status: "pending_confirmation" | "uploading" | "uploaded" | "failed";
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
  const activeUploadRef = useRef<string | null>(null);
  const previousUserId = useRef<string | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    const nextUserId = user?.id ?? null;
    if (previousUserId.current && previousUserId.current !== nextUserId) {
      setItems([]);
      itemsRef.current = [];
    }
    previousUserId.current = nextUserId;
  }, [user?.id]);

  const enqueue = useCallback((bookingId: string, files: BookingAttachmentUploadInput[]) => {
    const queued = files.map((file, index) => ({
      ...file,
      id: `${bookingId}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      bookingId,
      status: "pending_confirmation" as const,
    }));
    setItems((current) => {
      const next = [...current, ...queued];
      itemsRef.current = next;
      return next;
    });
  }, []);

  const updateItem = useCallback((id: string, update: Partial<BookingAttachmentUploadItem>) => {
    setItems((current) => {
      const next = current.map((item) => item.id === id ? { ...item, ...update } : item);
      itemsRef.current = next;
      return next;
    });
  }, []);

  const dismiss = useCallback((id: string) => {
    setItems((current) => {
      const next = current.filter((item) => item.id !== id);
      itemsRef.current = next;
      return next;
    });
  }, []);

  const confirm = useCallback(async (id: string) => {
    const item = itemsRef.current.find((queued) => queued.id === id);
    if (!item || activeUploadRef.current) return;
    activeUploadRef.current = id;
    updateItem(id, { status: "uploading" });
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
      await queryClient.invalidateQueries({ queryKey: getGetCaseFileMessagesQueryKey(item.bookingId) });
      updateItem(id, { status: "uploaded" });
      setTimeout(() => dismiss(id), 8000);
    } catch {
      updateItem(id, { status: "failed" });
    } finally {
      activeUploadRef.current = null;
    }
  }, [attachmentMutation, dismiss, queryClient, updateItem]);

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
