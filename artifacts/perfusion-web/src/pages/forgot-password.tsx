import { useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import "./public-login.css";

type Step = "email" | "code" | "verified" | "password";
type RecoveryUser = {
  id: string;
  role: string;
  approvalStatus?: string;
  needsProfile?: boolean;
  needsVerification?: boolean;
  emailVerified?: boolean;
  googleId?: string | null;
  hospitalName?: string | null;
  requiresAgreement?: boolean;
};

const apiBase = import.meta.env.BASE_URL.replace(/\/$/, "");
const primaryAction = "min-h-[52px] w-full rounded-full border-0 bg-gradient-to-br from-[#F0654A] to-[#7A2E4D] font-semibold text-white";

async function recoveryRequest(action: string, body?: object): Promise<RecoveryUser> {
  const response = await fetch(`${apiBase}/api/auth/password-reset/${action}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data.message === "string" ? data.message : "Could not finish account recovery.");
  }
  return data;
}

export default function ForgotPasswordPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveredUser, setRecoveredUser] = useState<RecoveryUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestInProgress = useRef(false);
  // A successful change/continue consumes recovery permission. If the following
  // account refresh fails, retry only that refresh, not the consumed operation.
  const recoveryFinished = useRef(false);

  async function run(operation: () => Promise<void>) {
    if (requestInProgress.current) return;
    requestInProgress.current = true;
    setBusy(true);
    setError(null);
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not finish account recovery.");
    } finally {
      requestInProgress.current = false;
      setBusy(false);
    }
  }

  async function publishAccount(user: RecoveryUser) {
    // Verification can sign into a different account. Cancel old requests before
    // removing their cached data so late responses cannot restore that data.
    await queryClient.cancelQueries();
    queryClient.removeQueries({
      predicate: (query) => query.queryKey[0] !== "/api/auth/user",
    });
    queryClient.setQueryData(["/api/auth/user"], user);
  }

  async function currentRecoveredAccount(): Promise<RecoveryUser> {
    const response = await fetch(`${apiBase}/api/auth/user`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) {
      if (response.status === 401) queryClient.setQueryData(["/api/auth/user"], null);
      throw new Error("Your recovery session is no longer valid.");
    }
    const user: RecoveryUser = await response.json();
    if (!recoveredUser || user.id !== recoveredUser.id) {
      throw new Error("Your recovery session is no longer valid.");
    }
    return user;
  }

  function routeAfterRecovery(user: RecoveryUser) {
    if (user.needsVerification || (user.role !== "admin" && !user.emailVerified && !user.googleId)) {
      setLocation("/verify-email");
    } else if (user.needsProfile || (user.role !== "admin" && !user.hospitalName)) {
      setLocation("/complete-profile");
    } else if (user.role !== "admin" && (user.approvalStatus === "pending" || user.approvalStatus === "rejected")) {
      setLocation("/pending-approval");
    } else if (user.requiresAgreement) {
      setLocation("/agreement");
    } else {
      setLocation(user.role === "admin" ? "/admin" : user.role === "provider" ? "/provider" : "/user");
    }
  }

  function requestCode(event?: FormEvent) {
    event?.preventDefault();
    void run(async () => {
      const normalizedEmail = email.trim().toLowerCase();
      await recoveryRequest("request", { email: normalizedEmail });
      setEmail(normalizedEmail);
      setCode("");
      setStep("code");
    });
  }

  function verifyCode(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit code from your email.");
      const user = await recoveryRequest("verify", { email, code });
      if (!user.id || !["admin", "provider", "care_seeker"].includes(user.role)) {
        throw new Error("Could not verify the recovery code.");
      }
      setRecoveredUser(user);
      recoveryFinished.current = false;
      setCode("");
      setStep("verified");
      await publishAccount(user);
    });
  }

  function finishRecovery(changePassword: boolean) {
    void run(async () => {
      if (!recoveryFinished.current) {
        if (changePassword) {
          if (password.length < 6) {
            throw new Error("Use at least 6 characters for your password.");
          }
          if (password !== confirmPassword) throw new Error("The passwords do not match.");
        }
        // Do not change a different account if another tab changed the session.
        await currentRecoveredAccount();
        await recoveryRequest(changePassword ? "change" : "continue", changePassword ? { password } : undefined);
        recoveryFinished.current = true;
      }
      const user = await currentRecoveredAccount();
      await publishAccount(user);
      setPassword("");
      setConfirmPassword("");
      routeAfterRecovery(user);
    });
  }

  const title = step === "email" ? "Recover your account"
    : step === "code" ? "Check your email"
    : step === "password" ? "Choose a new password" : "Change Password";
  const description = step === "email" ? "Enter the email address linked to your Perfusion account."
    : step === "code" ? `Enter the 6-digit code sent to ${email}.`
    : "You can set a new password now or continue to your account.";

  return (
    <div className="perf-public-login min-h-screen">
      <section className="public-login-brand" aria-label="Perfusion">
        <div>
          <img src={`${import.meta.env.BASE_URL}brand/perfusion-logo-full-color.png`} alt="Perfusion" />
          <p>Log in to continue to your consultations.</p>
        </div>
      </section>
      <Card className="public-login-card w-full max-w-md">
        <CardHeader className="public-login-header">
          <img className="public-login-mobile-logo" src={`${import.meta.env.BASE_URL}brand/perfusion-logo-full-color.png`} alt="Perfusion" />
          <CardTitle>{title}</CardTitle>
          <CardDescription className="break-words">{description}</CardDescription>
        </CardHeader>
        <CardContent className="public-login-content">
          {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
          {step === "email" && (
            <form onSubmit={requestCode} aria-busy={busy}>
              <div className="space-y-2">
                <Label htmlFor="recovery-email">Email</Label>
                <Input id="recovery-email" type="email" autoComplete="email" required maxLength={320}
                  value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} />
              </div>
              <Button type="submit" className={primaryAction} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send recovery code
              </Button>
            </form>
          )}
          {step === "code" && (
            <form onSubmit={verifyCode} aria-busy={busy}>
              <div className="space-y-2">
                <Label htmlFor="recovery-code">6-digit code</Label>
                <Input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
                  required maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} disabled={busy} />
              </div>
              <Button type="submit" className={primaryAction} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Verify code
              </Button>
              <div className="flex flex-wrap justify-between gap-3">
                <Button type="button" variant="ghost" className="h-auto p-0 text-primary underline-offset-4 hover:underline" disabled={busy}
                  onClick={() => { setStep("email"); setCode(""); setError(null); }}>Change email</Button>
                <Button type="button" variant="ghost" className="h-auto p-0 text-primary underline-offset-4 hover:underline" disabled={busy}
                  onClick={() => requestCode()}>Resend code</Button>
              </div>
            </form>
          )}
          {step === "verified" && (
            <div className="space-y-4" aria-busy={busy}>
              <Button type="button" className={primaryAction} disabled={busy}
                onClick={() => { setStep("password"); setError(null); }}>Change Password</Button>
              <Button type="button" variant="outline" className="w-full rounded-full" disabled={busy}
                onClick={() => finishRecovery(false)}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Skip for Now
              </Button>
            </div>
          )}
          {step === "password" && (
            <form onSubmit={(event) => { event.preventDefault(); finishRecovery(true); }} aria-busy={busy}>
              <div className="space-y-2">
                <Label htmlFor="recovery-password">New password</Label>
                <Input id="recovery-password" type="password" autoComplete="new-password" required minLength={6} maxLength={128}
                  value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy || recoveryFinished.current} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="recovery-confirm-password">Confirm password</Label>
                <Input id="recovery-confirm-password" type="password" autoComplete="new-password" required minLength={6} maxLength={128}
                  value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} disabled={busy || recoveryFinished.current} />
              </div>
              <Button type="submit" className={primaryAction} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save password
              </Button>
              <Button type="button" variant="ghost" className="h-auto p-0 text-primary underline-offset-4 hover:underline" disabled={busy} onClick={() => finishRecovery(false)}>Skip for Now</Button>
            </form>
          )}
        </CardContent>
        {(step === "email" || step === "code") && (
          <CardFooter className="public-login-footer">
            {busy ? <span className="text-sm text-muted-foreground">Back to sign in</span>
              : <Link href="/login" className="text-sm text-primary hover:underline">Back to sign in</Link>}
          </CardFooter>
        )}
      </Card>
    </div>
  );
}
