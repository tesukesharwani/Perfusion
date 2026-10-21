import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";

const retentionSummary = "Submitting a request does not immediately close your account. At completion, eligible login and contact information is removed. Clinical Case Files, documents, chat, and doctor identity remain intact; justified financial and audit records are retained privately. Timing and retention are confirmed during review.";

export function AccountDeletionRequestForm({ initialEmail = "" }: { initialEmail?: string }) {
  const { user } = useAuth();
  const statusQuery = useQuery<{ request: { status: string } | null }>({
    queryKey: ["/api/account-deletion", user?.id],
    enabled: !!user && (user.role === "care_seeker" || user.role === "provider"),
    queryFn: async () => {
      const response = await fetch("/api/account-deletion", { credentials: "include" });
      if (!response.ok) throw new Error("Could not load the deletion request.");
      return response.json();
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    setEmail(user?.email || initialEmail);
    setCode("");
    setCodeSent(false);
    setConfirmed(false);
    setPending(false);
    setNotice("");
    setError("");
  }, [user?.id, user?.email, initialEmail]);

  const sendCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await apiRequest("POST", "/api/account-deletion/request-code", { email: email.trim() });
      setCodeSent(true);
      setNotice("If this address is eligible, a verification code has been sent to its verified contact.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "We could not process this request. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const submitRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await apiRequest("POST", "/api/account-deletion", { email: email.trim(), code, confirmed: true });
      setPending(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "We could not submit this request. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mx-auto w-full max-w-xl">
      <CardHeader>
        <CardTitle>Request account deletion</CardTitle>
        <CardDescription>Verify the email address on your Perfusion account to submit a request.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-sm leading-6 text-muted-foreground">{retentionSummary}</p>
        {statusQuery.isError && <p role="alert" className="text-sm text-destructive">Could not load your request status. You can still submit a verified request; existing requests will not be duplicated.</p>}
        {pending || statusQuery.data?.request?.status === "pending" ? (
          <Alert role="status"><AlertDescription>Your account deletion request is pending review. Your account remains available until completion.</AlertDescription></Alert>
        ) : (
          <>
            <form onSubmit={sendCode} className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="deletion-email">Account email</Label>
                <Input id="deletion-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} data-testid="input-deletion-email" />
              </div>
              <Button type="submit" variant="outline" disabled={busy || !email.trim()} data-testid="button-deletion-send-code">
                {busy && !codeSent ? "Sending…" : codeSent ? "Send a new code" : "Send verification code"}
              </Button>
            </form>
            {codeSent && (
              <form onSubmit={submitRequest} className="space-y-4 border-t pt-4">
                <div className="space-y-2">
                  <Label htmlFor="deletion-code">Six-digit verification code</Label>
                  <Input id="deletion-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} data-testid="input-deletion-code" />
                </div>
                <label className="flex items-start gap-3 text-sm leading-5">
                  <input type="checkbox" className="mt-1" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} data-testid="checkbox-deletion-confirm" />
                  <span>I confirm that I am requesting deletion of eligible account access and contact information, subject to review and required record retention.</span>
                </label>
                <Button type="submit" disabled={busy || code.length !== 6 || !confirmed} data-testid="button-submit-deletion-request">
                  {busy ? "Submitting…" : "Submit deletion request"}
                </Button>
              </form>
            )}
          </>
        )}
        {notice && <p role="status" className="text-sm text-muted-foreground" data-testid="status-deletion-code">{notice}</p>}
        {error && <p role="alert" className="text-sm text-destructive" data-testid="error-deletion-request">{error}</p>}
      </CardContent>
    </Card>
  );
}
