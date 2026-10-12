import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";

/** Public card data only; booking/detail queries keep their existing responses. */
export function useConsultantCardList<T>() {
  return useQuery<T[]>({
    // Retain the existing invalidation prefix, but isolate this representation.
    queryKey: ["/api/consultants", "web-card-list"],
    queryFn: (context) =>
      getQueryFn<T[]>({ on401: "throw" })({
        ...context,
        queryKey: ["/api/consultants?mobile=1"],
      }),
    staleTime: 30_000,
    refetchOnMount: "always",
  });
}
