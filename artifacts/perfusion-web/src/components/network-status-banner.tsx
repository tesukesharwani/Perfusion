import { CheckCircle2, Wifi, WifiOff } from "lucide-react";
import { useNetworkStatus } from "@/hooks/use-network-status";

export function NetworkStatusBanner() {
  const { isOffline, isWeak, justReconnected } = useNetworkStatus();

  if (!isOffline && !isWeak && !justReconnected) {
    return null;
  }

  const variant = isOffline
    ? {
        bg: "bg-[#7A2E4D]",
        Icon: WifiOff,
        text: "No internet connection — waiting to reconnect",
        testId: "web-network-banner-offline",
      }
    : isWeak
      ? {
          bg: "bg-[#9A5B13]",
          Icon: Wifi,
          text: "Weak internet connection — loading may be slower",
          testId: "web-network-banner-weak",
        }
      : {
          bg: "bg-[#1F6E4A]",
          Icon: CheckCircle2,
          text: "Back online — refreshing data",
          testId: "web-network-banner-reconnected",
        };

  const Icon = variant.Icon;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={variant.testId}
      className={`pointer-events-none fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-2 px-4 py-1.5 text-xs font-medium text-white shadow-sm ${variant.bg}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{variant.text}</span>
    </div>
  );
}
