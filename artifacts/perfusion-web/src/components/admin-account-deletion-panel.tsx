import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type DeletionRequest = {
  id: string;
  userId: string;
  name: string;
  role: string;
  hospitalName?: string | null;
  status: string;
  requestedAt: string;
  completedAt?: string | null;
  retentionBasis?: string | null;
  retentionReviewDate?: string | null;
  noticeSent?: boolean;
};

type RequestRow = { request: DeletionRequest };

async function responseError(response: Response) {
  const body = await response.json().catch(() => ({}));
  return typeof body.message === "string" ? body.message : `Request failed (${response.status}).`;
}

function CompletionForm({ request, onComplete }: RequestRow & { onComplete: () => void }) {
  const [basis, setBasis] = useState("");
  const [reviewDate, setReviewDate] = useState("");
  const [processorsConfirmed, setProcessorsConfirmed] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isFutureDate = reviewDate > new Date().toISOString().slice(0, 10);
  const canSubmit = basis.trim().length >= 20 && isFutureDate && processorsConfirmed && confirmed && !busy;

  const complete = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/account-deletion/${encodeURIComponent(request.id)}/complete`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true, retentionBasis: basis.trim(), retentionReviewDate: reviewDate, processorsConfirmed }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      onComplete();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not complete account deletion.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={complete} className="space-y-3 border-t pt-4">
      <Alert><AlertDescription>Completion permanently processes account deletion. It is not account deactivation. Clinical history and doctor identity remain intact; review retention before proceeding.</AlertDescription></Alert>
      <div className="space-y-2">
        <Label htmlFor={`retention-basis-${request.id}`}>Legal retention basis (at least 20 characters)</Label>
        <textarea id={`retention-basis-${request.id}`} className="flex min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" minLength={20} required value={basis} onChange={(event) => setBasis(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`retention-review-date-${request.id}`}>Retention review date</Label>
        <Input id={`retention-review-date-${request.id}`} type="date" min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} required value={reviewDate} onChange={(event) => setReviewDate(event.target.value)} />
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1" checked={processorsConfirmed} onChange={(event) => setProcessorsConfirmed(event.target.checked)} />
        <span>I have verified closure authority, completed required cleanup of non-retained files and third-party data, and revoked third-party access, preserving clinical records.</span>
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        <span>I explicitly confirm completion of this account deletion request, not deactivation.</span>
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" variant="destructive" disabled={!canSubmit}>{busy ? "Completing…" : "Complete account deletion"}</Button>
    </form>
  );
}

export function AdminAccountDeletionPanel() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useQuery<{ requests: DeletionRequest[] }>({
    queryKey: ["/api/admin/account-deletion"],
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
  const requests = data?.requests ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Account deletion requests</CardTitle>
        <CardDescription>Review pending requests separately from user activation controls.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading && <p className="text-sm text-muted-foreground">Loading deletion requests…</p>}
        {isError && <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : "Could not load deletion requests."}</p><Button variant="outline" size="sm" onClick={() => void refetch()}>Try again</Button></div>}
        {!isLoading && !isError && requests.length === 0 && <p className="text-sm text-muted-foreground">There are no account deletion requests awaiting review.</p>}
        {requests.map((request) => (
          <div key={request.id} className="rounded-md border p-4" data-testid={`deletion-request-${request.id}`}>
            <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="font-medium">{request.name}</p>
                <p className="text-sm text-muted-foreground">{request.role === "care_seeker" ? "Care seeker" : "Provider"}{request.hospitalName ? ` · ${request.hospitalName}` : ""}</p>
              </div>
              <span className="text-sm font-medium capitalize">{request.status}</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Requested {new Date(request.requestedAt).toLocaleString()}</p>
            {(request.status === "pending" || (request.status === "completed" && !request.noticeSent)) && <CompletionForm request={request} onComplete={() => {
              void queryClient.invalidateQueries({ queryKey: ["/api/admin/account-deletion"] });
              void queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
            }} />}
            {request.status === "completed" && !request.noticeSent && <p className="mt-2 text-sm text-destructive">Account closed. Completion email is pending; submit again to retry delivery. Account closure will not be repeated.</p>}
            {request.status === "completed" && request.completedAt && <p className="mt-2 text-sm text-muted-foreground">Completed {new Date(request.completedAt).toLocaleString()}</p>}
            {request.status === "completed" && request.retentionBasis && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">Retention basis: {request.retentionBasis}</p>}
            {request.status === "completed" && request.retentionReviewDate && <p className="mt-1 text-sm text-muted-foreground">Retention review: {request.retentionReviewDate.slice(0, 10)}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
