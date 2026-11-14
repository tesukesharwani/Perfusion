import { SiApple } from "react-icons/si";
import { getGetAppleAvailabilityQueryKey, useGetAppleAvailability } from "@workspace/api-client-react";

export function AppleSignIn({ disabled, onStart, role }: {
  disabled: boolean; onStart: () => boolean; role?: "care_seeker" | "provider";
}) {
  const { data } = useGetAppleAvailability({ query: {
    queryKey: getGetAppleAvailabilityQueryKey(), retry: false, staleTime: 60_000,
  } });
  if (!data?.web || !data.webStartUrl) return null;
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid="button-apple-login"
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-black bg-black px-4 py-2 text-base font-medium text-white disabled:opacity-50"
      style={{ background: "#000", color: "#fff", borderColor: "#000" }}
      onClick={() => {
        if (disabled) return;
        if (!onStart()) return;
        const url = new URL(data.webStartUrl!);
        if (role) url.searchParams.set("role", role);
        window.location.assign(url.toString());
      }}
    >
      <SiApple aria-hidden="true" className="h-5 w-5" />
      Sign in with Apple
    </button>
  );
}
