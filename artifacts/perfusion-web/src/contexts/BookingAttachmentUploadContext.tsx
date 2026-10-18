import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createCaseFileAttachment, getGetCaseFileMessagesQueryKey, useCreateCaseFileAttachment, type CaseFileMessage } from "@workspace/api-client-react";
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

type ChatAttachmentUploadInput = {
  bookingId: string;
  file: File;
  category: "lab" | "radiology" | "general" | "treatment_chart";
  source: "camera" | "photo_gallery" | "document";
};

export type ChatAttachmentUploadItem = Omit<ChatAttachmentUploadInput, "file"> & {
  origin: "chat";
  file?: File;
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
  enqueue: (bookingId: string, files: BookingAttachmentUploadInput[]) => void;
  confirm: (id: string) => Promise<void>;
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
  const attachmentMutation = useCreateCaseFileAttachment();
  const [items, setItems] = useState<BookingAttachmentUploadItem[]>([]);
  const itemsRef = useRef(items);
  const drainingRef = useRef(false);
  const queueGenerationRef = useRef(0);
  const previousUserId = useRef<string | null>(null);
  // Chat transfers deliberately do not use the booking queue or its mutation.
  const [chatItems, setChatItems] = useState<ChatAttachmentUploadItem[]>([]);
  const chatItemsRef = useRef(chatItems);
  const chatRunningRef = useRef(false);
  const chatOwnerRef = useRef(user?.id ?? null);
  chatOwnerRef.current = user?.id ?? null;
  const replaceChatItems = useCallback((next: ChatAttachmentUploadItem[]) => {
    chatItemsRef.current = next;
    setChatItems(next);
  }, []);

  useEffect(() => {
    replaceChatItems(chatItemsRef.current.filter((item) => item.senderUserId === user?.id));
  }, [user?.id, replaceChatItems]);

  const drainChatQueue = useCallback(async (): Promise<void> => {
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
          const message = await createCaseFileAttachment(item.bookingId, {
            file: item.file, category: item.category, source: item.source,
          });
          if (!message?.id || message.bookingId !== decodeURIComponent(item.bookingId)
            || message.senderUserId !== item.senderUserId || !message.attachment?.id) {
            throw new Error("Invalid attachment response");
          }
          if (chatOwnerRef.current !== item.senderUserId
            || !chatItemsRef.current.some((entry) => entry.id === item.id)) continue;
          update(item.id, { status: "uploaded", message, uncertain: false, file: undefined });
          // Keep the confirmed response until query data catches up; never time out a pending bubble.
          void queryClient.invalidateQueries({ queryKey: getGetCaseFileMessagesQueryKey(item.bookingId) });
        } catch (error) {
          const status = (error as { status?: number } | null)?.status;
          update(item.id, { status: "failed", uncertain: !(status && status >= 400 && status < 500) });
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
      && item.category === input.category && item.source === input.source)) return false;
    replaceChatItems([...chatItemsRef.current, {
      ...input, fileName: input.file.name, origin: "chat", id: `chat-${crypto.randomUUID()}`, senderUserId,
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
    // Buffer only newly arriving own attachments; text and other senders stay live.
    const visible = messages.filter((message) => !unresolved.length || !message.attachment
      || message.senderUserId !== user?.id || knownIds.has(message.id) || confirmedIds.has(message.id));
    return Array.from(new Map([...confirmed, ...visible].map((message) => [message.id, message])).values());
  }, [chatItems, user?.id]);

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

  const value = useMemo(() => ({
    items, enqueue, confirm, dismiss, chatItems, enqueueChat, retryChat, reconcileChatMessages,
  }), [items, enqueue, confirm, dismiss, chatItems, enqueueChat, retryChat, reconcileChatMessages]);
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
