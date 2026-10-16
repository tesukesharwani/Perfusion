import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/contexts/AuthContext";
import {
  type AttachmentDraft,
  CaseFileAttachmentUploadError,
  uploadCaseFileAttachment,
} from "@/lib/case-file-attachments";

type BookingUploadCategory = "general" | "treatment_chart";
type BookingUploadInput = { file: AttachmentDraft; category: BookingUploadCategory };
export type BookingAttachmentUploadItem = BookingUploadInput & {
  id: string;
  bookingId: string;
  status: "pending" | "uploading" | "uploaded" | "failed";
  error?: string;
  retryable: boolean;
};

type BookingAttachmentUploadContextValue = {
  items: BookingAttachmentUploadItem[];
  enqueueAndUpload: (bookingId: string, files: BookingUploadInput[]) => void;
  retry: (id: string) => void;
  dismiss: (id: string) => void;
};

const BookingAttachmentUploadContext = createContext<BookingAttachmentUploadContextValue | null>(null);

export function BookingAttachmentUploadProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [items, setItems] = useState<BookingAttachmentUploadItem[]>([]);
  const itemsRef = useRef(items);
  const drainingRef = useRef(false);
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

  const replaceItems = useCallback((next: BookingAttachmentUploadItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const updateItem = useCallback((id: string, update: Partial<BookingAttachmentUploadItem>) => {
    replaceItems(itemsRef.current.map((item) => item.id === id ? { ...item, ...update } : item));
  }, [replaceItems]);

  const dismiss = useCallback((id: string) => {
    replaceItems(itemsRef.current.filter((item) => item.id !== id));
  }, [replaceItems]);

  const drainQueue = useCallback(async () => {
    if (drainingRef.current) return;
    drainingRef.current = true;
    try {
      while (true) {
        const item = itemsRef.current.find((queued) => queued.status === "pending");
        if (!item) break;
        updateItem(item.id, { status: "uploading", error: undefined });
        try {
          await uploadCaseFileAttachment(item.bookingId, item.file, item.category);
          await queryClient.invalidateQueries({ queryKey: ["case-file-messages", item.bookingId] });
          updateItem(item.id, { status: "uploaded", error: undefined, retryable: false });
          setTimeout(() => dismiss(item.id), 8000);
        } catch (error) {
          const permanentClientError = error instanceof CaseFileAttachmentUploadError
            && error.status >= 400 && error.status < 500;
          updateItem(item.id, {
            status: "failed",
            error: error instanceof Error ? error.message : "The file could not be uploaded.",
            retryable: !permanentClientError,
          });
        }
      }
    } finally {
      drainingRef.current = false;
      if (itemsRef.current.some((item) => item.status === "pending")) void drainQueue();
    }
  }, [dismiss, queryClient, updateItem]);

  const retry = useCallback((id: string) => {
    const item = itemsRef.current.find((queued) => queued.id === id);
    if (item?.status !== "failed" || !item.retryable) return;
    updateItem(id, { status: "pending", error: undefined });
    void drainQueue();
  }, [drainQueue, updateItem]);

  const enqueueAndUpload = useCallback((bookingId: string, files: BookingUploadInput[]) => {
    const queued = files.map((file, index) => ({
      ...file,
      id: `${bookingId}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      bookingId,
      status: "pending" as const,
      retryable: true,
    }));
    replaceItems([...itemsRef.current, ...queued]);
    void drainQueue();
  }, [drainQueue, replaceItems]);

  const value = useMemo(() => ({ items, enqueueAndUpload, retry, dismiss }), [items, enqueueAndUpload, retry, dismiss]);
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
