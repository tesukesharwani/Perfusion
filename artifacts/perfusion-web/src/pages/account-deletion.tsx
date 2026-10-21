import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { AccountDeletionRequestForm } from "@/components/account-deletion-request-form";

export default function AccountDeletionPage() {
  return (
    <main className="min-h-[100dvh] bg-background px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="space-y-3">
          <Link href="/" className="text-sm font-medium text-primary">Perfusion</Link>
          <h1 className="text-3xl font-semibold tracking-tight">Account deletion</h1>
          <p className="max-w-2xl text-muted-foreground">Submit a verified request for your care seeker or provider account. Admin accounts are not eligible for self-service deletion.</p>
        </header>
        <AccountDeletionRequestForm />
        <Button variant="ghost" asChild><Link href="/">Return to Perfusion</Link></Button>
      </div>
    </main>
  );
}
