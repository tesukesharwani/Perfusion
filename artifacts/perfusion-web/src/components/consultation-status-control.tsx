import { useMutation } from "@tanstack/react-query";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Booking } from "@shared/schema";

export function ConsultationStatusControl({ booking }: {
  booking: Booking & { consultationLifecycleAvailable?: boolean };
}) {
  const { toast } = useToast();
  const paused = booking.status === "paused";
  const canToggle = booking.consultationLifecycleAvailable !== false &&
    ["ongoing", "paused"].includes(booking.status);
  const mutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PATCH", `/api/bookings/${booking.id}/status`, {
        status: paused ? "ongoing" : "paused",
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/provider/bookings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/provider/dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bookings/room"] });
      queryClient.invalidateQueries({ queryKey: ["web-consultation-call-window"] });
    },
    onError: (error: Error) => {
      toast({ title: "Status not updated", description: error.message, variant: "destructive" });
    },
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {booking.consultationLifecycleAvailable === false
        ? <span className="text-xs text-muted-foreground">Schedule unavailable</span>
        : <StatusBadge status={booking.status} />}
      {canToggle && (
        <Button
          size="sm"
          variant="outline"
          disabled={mutation.isPending}
          onClick={(event) => { event.stopPropagation(); mutation.mutate(); }}
          aria-label={paused ? "Resume consultation" : "Pause consultation"}
          data-testid={`consultation-status-toggle-${booking.id}`}
        >
          {paused ? <Play className="mr-1 h-3 w-3" /> : <Pause className="mr-1 h-3 w-3" />}
          {paused ? "Resume" : "Pause"}
        </Button>
      )}
    </div>
  );
}
