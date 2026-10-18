import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/contexts/AuthContext";
import {
  type AttachmentCategory,
  type AttachmentDraft,
  CaseFileAttachmentUploadError,
  uploadCaseFileAttachment,
} from "@/lib/case-file-attachments";
import type { CaseFileMessage } from "@/lib/mobile-models";

type BookingUploadCategory = "general" | "treatment_chart";
type BookingUploadInput = { file: AttachmentDraft; category: BookingUploadCategory };
export type BookingAttachmentUploadItem = BookingUploadInput & {
  id: string;
  bookingId: string;
  status: "pending" | "uploading" | "uploaded" | "failed";
  error?: string;
  retryable: boolean;
};

type ChatAttachmentUploadInput = {
  bookingId: string;
  file: AttachmentDraft;
  category: AttachmentCategory | "uncategorized";
};
export type ChatAttachmentUploadItem = Omit<ChatAttachmentUploadInput, "file"> & {
  origin: "chat";
  file?: AttachmentDraft;
  fileName: string;
  id: string;
  senderUserId: string;
  createdAt: string;
  status: "pending" | "uploading" | "uploaded" | "failed";
  knownMessageIds: string[];
  message?: CaseFileMessage;
  uncertain?: boolean;
};

type BookingAttachmentUploadContextValue = {
  items: BookingAttachmentUploadItem[];
  enqueueAndUpload: (bookingId: string, files: BookingUploadInput[]) => void;
  retry: (id: string) => void;
  dismiss: (id: string) => void;
  chatItems: ChatAttachmentUploadItem[];
  enqueueChat: (input: ChatAttachmentUploadInput, knownMessageIds: string[]) => boolean;
  retryChat: (id: string) => void;
  reconcileChatMessages: (bookingId: string, messages: CaseFileMessage[]) => CaseFileMessage[];
};

const BookingAttachmentUploadContext = createContext<BookingAttachmentUploadContextValue | null>(null);

export function BookingAttachmentUploadProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [items, setItems] = useState<BookingAttachmentUploadItem[]>([]);
  const itemsRef = useRef(items);
  const drainingRef = useRef(false);
  const previousUserId = useRef<string | null>(null);
  // Separate state and runner: chat never enters or changes the booking queue.
  const [chatItems, setChatItems] = useState<ChatAttachmentUploadItem[]>([]);
  const chatItemsRef = useRef(chatItems);
  const chatRunningRef = useRef(false);
  const chatSequenceRef = useRef(0);
  const chatOwnerRef = useRef(user?.id ?? null);
  chatOwnerRef.current = user?.id ?? null;
  const replaceChatItems = useCallback((next: ChatAttachmentUploadItem[]) => {
    chatItemsRef.current = next;
    setChatItems(next);
  }, []);

  useEffect(() => {
    replaceChatItems(chatItemsRef.current.filter((item) => item.senderUserId === user?.id));
  }, [user?.id, replaceChatItems]);

  const drainChatQueue = useCallback(async () => {
    if (chatRunningRef.current) return;
    chatRunningRef.current = true;
    const update = (id: string, patch: Partial<ChatAttachmentUploadItem>) => {
      replaceChatItems(chatItemsRef.current.map((item) => item.id === id ? { ...item, ...patch } : item));
    };
    try {
      while (true) {
        const item = chatItemsRef.current.find((entry) =>
          entry.status === "pending" && entry.senderUserId === chatOwnerRef.current);
        if (!item) break;
        if (!item.file) break;
        update(item.id, { status: "uploading", uncertain: true });
        try {
          const message = await uploadCaseFileAttachment(item.bookingId, item.file, item.category, true);
          if (!message || !message.id || message.senderUserId !== item.senderUserId || !message.attachment?.id
            || (message as CaseFileMessage & { bookingId?: string }).bookingId !== item.bookingId) {
            throw new Error("Invalid attachment response");
          }
          if (chatOwnerRef.current !== item.senderUserId
            || !chatItemsRef.current.some((entry) => entry.id === item.id)) continue;
          update(item.id, { status: "uploaded", message, uncertain: false, file: undefined });
          void queryClient.invalidateQueries({ queryKey: ["case-file-messages", item.bookingId] });
        } catch (error) {
          const permanent = error instanceof CaseFileAttachmentUploadError && error.status >= 400 && error.status < 500;
          update(item.id, { status: "failed", uncertain: !permanent });
        }
      }
    } finally {
      chatRunningRef.current = false;
    }
  }, [queryClient, replaceChatItems]);

  const enqueueChat = useCallback((input: ChatAttachmentUploadInput, knownMessageIds: string[]) => {
    const senderUserId = chatOwnerRef.current;
    if (!senderUserId) return false;
    if (chatItemsRef.current.some((item) => item.senderUserId === senderUserId
      && item.bookingId === input.bookingId && !item.message && item.file === input.file
      && item.category === input.category)) return false;
    replaceChatItems([...chatItemsRef.current, {
      ...input, fileName: input.file.name, origin: "chat", id: `chat-${Date.now()}-${++chatSequenceRef.current}`, senderUserId,
      createdAt: new Date().toISOString(), status: "pending", knownMessageIds: [...knownMessageIds],
    }]);
    void drainChatQueue();
    return true;
  }, [drainChatQueue, replaceChatItems]);

  const retryChat = useCallback((id: string) => {
    const item = chatItemsRef.current.find((entry) => entry.id === id);
    if (item?.status !== "failed" || item.senderUserId !== chatOwnerRef.current) return;
    replaceChatItems(chatItemsRef.current.map((entry) => entry.id === id ? { ...entry, status: "pending" as const } : entry));
    void drainChatQueue();
  }, [drainChatQueue, replaceChatItems]);

  const reconcileChatMessages = useCallback((bookingId: string, messages: CaseFileMessage[]) => {
    const scoped = chatItems.filter((item) => item.bookingId === bookingId && item.senderUserId === user?.id);
    const unresolved = scoped.filter((item) => !item.message
      && (item.status === "pending" || item.status === "uploading" || item.uncertain));
    const knownIds = new Set(scoped.flatMap((item) => item.knownMessageIds));
    const confirmed = scoped.flatMap((item) => item.message ? [item.message] : []);
    const confirmedIds = new Set(confirmed.map((message) => message.id));
    const visible = messages.filter((message) => !unresolved.length || !message.attachment
      || message.senderUserId !== user?.id || knownIds.has(message.id) || confirmedIds.has(message.id));
    return Array.from(new Map([...confirmed, ...visible].map((message) => [message.id, message])).values());
  }, [chatItems, user?.id]);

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

  const value = useMemo(() => ({
    items, enqueueAndUpload, retry, dismiss, chatItems, enqueueChat, retryChat, reconcileChatMessages,
  }), [items, enqueueAndUpload, retry, dismiss, chatItems, enqueueChat, retryChat, reconcileChatMessages]);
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
