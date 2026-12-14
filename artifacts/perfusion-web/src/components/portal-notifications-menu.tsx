import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  getGetPortalNotificationsQueryKey,
  getListMissedCallsQueryKey,
  useGetPortalNotifications,
  useMarkPortalNotificationRead,
} from "@workspace/api-client-react";
import type { PortalNotification } from "@workspace/api-client-react";
import { Bell, BellRing, PhoneMissed, RefreshCw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useAdaptivePollInterval } from "@/hooks/use-adaptive-poll-interval";
import { useToast } from "@/hooks/use-toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import "./portal-notifications-menu.css";

type PortalNotificationsMenuProps = {
  bookingId?: string;
  compact?: boolean;
};

function notificationTime(value: string | null) {
  if (!value) return "Time not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Time not recorded"
    : date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function PortalNotificationsMenu({ bookingId, compact = false }: PortalNotificationsMenuProps) {
  const { user, isAuthenticated } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const params = useMemo(() => bookingId ? { bookingId } : undefined, [bookingId]);
  const notificationsKey = useMemo(
    () => [...getGetPortalNotificationsQueryKey(params), user?.id],
    [params, user?.id],
  );
  const pollInterval = useAdaptivePollInterval(30_000, isAuthenticated && !!user?.id);
  const notificationsQuery = useGetPortalNotifications(params, {
    query: {
      queryKey: notificationsKey,
      enabled: isAuthenticated && !!user?.id,
      refetchInterval: pollInterval,
      refetchOnWindowFocus: true,
      staleTime: 10_000,
    },
  });
  const markRead = useMarkPortalNotificationRead({
    mutation: {
      onSuccess: async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: getGetPortalNotificationsQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getListMissedCallsQueryKey() }),
        ]);
      },
      onError: () => toast({
        title: "Could not update notification",
        description: "Action-required reminders remain available in their Case File.",
        variant: "destructive",
      }),
    },
  });

  if (!isAuthenticated || !user) return null;
  const notifications = notificationsQuery.data?.items ?? [];
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;

  const openNotification = (notification: PortalNotification) => {
    const actionRequired = notification.requiresAction || notification.kind === "callback_device_reminder";
    if (!actionRequired && notification.canMarkRead && !notification.readAt) {
      markRead.mutate({ id: notification.id });
    }
    navigate(`/case-file/${encodeURIComponent(notification.bookingId)}`);
  };

  return (
    <div className="portal-notifications-menu">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="pnotif-trigger"
            data-compact={compact ? "true" : undefined}
            aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
            data-testid="button-portal-notifications"
          >
            <Bell size={17} aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="pnotif-count" aria-hidden="true" data-testid="badge-portal-notifications">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="pnotif-content" aria-label="Portal notifications">
          <DropdownMenuLabel className="pnotif-label">Notifications</DropdownMenuLabel>
          <DropdownMenuSeparator className="pnotif-separator" />
          {notificationsQuery.isError ? (
            <div className="pnotif-error" role="alert">
              Could not load portal notifications.
              <br />
              <button className="pnotif-retry" type="button" onClick={() => void notificationsQuery.refetch()}>
                <RefreshCw size={12} /> Retry
              </button>
            </div>
          ) : notificationsQuery.isLoading ? (
            <div aria-label="Loading notifications" aria-busy="true">
              <div className="pnotif-skeleton" />
              <div className="pnotif-skeleton" />
            </div>
          ) : notifications.length ? (
            notifications.map((notification) => {
              const unread = !notification.readAt;
              const actionRequired = notification.requiresAction || notification.kind === "callback_device_reminder";
              const Icon = notification.kind === "missed_call" ? PhoneMissed : BellRing;
              const rowPending = markRead.isPending && markRead.variables?.id === notification.id;
              return (
                <DropdownMenuItem
                  key={notification.id}
                  className="pnotif-item"
                  data-unread={unread ? "true" : "false"}
                  disabled={rowPending}
                  onSelect={() => openNotification(notification)}
                  data-testid={`portal-notification-${notification.id}`}
                >
                  <span className="pnotif-icon" data-kind={notification.kind}>
                    <Icon size={15} aria-hidden="true" />
                  </span>
                  <span className="pnotif-copy">
                    <span className="pnotif-title">{notification.title}</span>
                    <span className="pnotif-body">{notification.body}</span>
                    <span className="pnotif-meta">
                      <span>{notificationTime(notification.createdAt)}</span>
                      <span className={actionRequired ? "pnotif-action" : "pnotif-state"}>
                        {actionRequired ? "Open Case File" : unread ? "Unread · open" : "Read · open"}
                      </span>
                    </span>
                  </span>
                </DropdownMenuItem>
              );
            })
          ) : (
            <div className="pnotif-empty">
              <strong>You’re all caught up</strong>
              No portal notifications to show.
            </div>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
