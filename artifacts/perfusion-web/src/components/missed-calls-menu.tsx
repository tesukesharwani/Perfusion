import { useQueryClient } from "@tanstack/react-query";
import { getListMissedCallsQueryKey, useListMissedCalls, useMarkMissedCallRead } from "@workspace/api-client-react";
import { PhoneMissed } from "lucide-react";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { useAdaptivePollInterval } from "@/hooks/use-adaptive-poll-interval";
import { useToast } from "@/hooks/use-toast";
import { getCallbackInstallationId } from "@/lib/callback-device";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function formatMissedCallTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString();
}

export function MissedCallsMenu() {
  const { user, isAuthenticated } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const installationId = user?.role === "care_seeker" ? getCallbackInstallationId() : undefined;
  const params = installationId ? { installationId } : undefined;
  const pollInterval = useAdaptivePollInterval(15_000, isAuthenticated && !!user?.id);
  const missedCallsQueryKey = [...getListMissedCallsQueryKey(params), user?.id];
  const { data, isError } = useListMissedCalls(params, {
    query: {
      queryKey: missedCallsQueryKey,
      enabled: isAuthenticated && !!user?.id,
      refetchInterval: pollInterval,
      refetchOnWindowFocus: true,
      staleTime: 0,
    },
  });
  const markRead = useMarkMissedCallRead({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: missedCallsQueryKey }),
      onError: () => toast({
        title: "Could not mark missed call as read",
        description: "Please try again shortly.",
        variant: "destructive",
      }),
    },
  });

  if (!isAuthenticated || !user) return null;
  const calls = data?.items ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={`Missed calls${unreadCount ? `, ${unreadCount} unread` : ""}`}
          data-testid="button-missed-calls"
        >
          <PhoneMissed className="h-4 w-4" />
          {unreadCount > 0 && (
            <span
              className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground"
              data-testid="badge-missed-calls"
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="perf-shell-popup max-h-96 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <DropdownMenuLabel>Missed calls</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isError ? (
          <div role="alert" className="px-2 py-4 text-sm text-destructive">
            Could not load missed calls. Please try again shortly.
          </div>
        ) : calls.length ? calls.slice(0, 10).map((call) => (
          <DropdownMenuItem
            key={call.id}
            className="cursor-pointer items-start gap-3 py-3"
            onSelect={() => {
              markRead.mutate({
                id: call.id,
                data: installationId ? { installationId } : {},
              });
              navigate(`/case-file/${encodeURIComponent(call.bookingId)}`);
            }}
            data-testid={`missed-call-${call.id}`}
          >
            <PhoneMissed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="font-medium">
                {call.callerName} · {call.callType === "voice" ? "Voice call" : "Video call"}
              </span>
              <span className="text-xs text-muted-foreground">
                {formatMissedCallTime(call.createdAt)}
                {call.serviceName ? ` · ${call.serviceName}` : ""}
              </span>
              <span className="text-xs text-primary">Open consultation</span>
            </span>
          </DropdownMenuItem>
        )) : (
          <div className="px-2 py-4 text-sm text-muted-foreground">
            {data ? "No missed calls." : "Loading missed calls…"}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}