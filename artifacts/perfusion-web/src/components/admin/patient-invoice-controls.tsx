import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import {
  getGetPatientInvoiceQueryKey,
  useCreatePatientInvoiceEvent,
  useGetPatientInvoice,
  type PatientInvoiceEvent,
} from "@workspace/api-client-react";

type Kind = "invoice_adjustment" | "payout_adjustment" | "payment" | "payment_reversal";
const money = (value: string | number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function PatientInvoiceControls({ bookingId, open, onOpenChange }: { bookingId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const client = useQueryClient();
  const { toast } = useToast();
  const invoice = useGetPatientInvoice(bookingId, { query: { enabled: open && !!bookingId, queryKey: getGetPatientInvoiceQueryKey(bookingId), refetchOnWindowFocus: true } });
  const mutation = useCreatePatientInvoiceEvent();
  const [kind, setKind] = useState<Kind>("payment");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"manual" | "cash" | "bank_transfer">("manual");
  const [remarks, setRemarks] = useState("");
  const [reversalId, setReversalId] = useState("");
  const [error, setError] = useState("");
  const events = invoice.data?.events || [];
  const reversedIds = new Set(events.map((event) => event.reversesEventId).filter(Boolean));
  const eligiblePayments = events.filter((event) => event.kind === "payment" && !reversedIds.has(event.id));

  const submit = () => {
    if (!invoice.data) return;
    setError("");
    if (remarks.trim().length < 3) return setError("Add a meaningful note of at least 3 characters.");
    const reversal = kind === "payment_reversal";
    if (reversal && !eligiblePayments.some((event) => event.id === reversalId)) return setError("Choose a payment that has not already been reversed.");
    if (!reversal && (!/^\d{1,7}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0)) return setError("Enter a valid positive rupee amount.");
    if (kind === "invoice_adjustment" && Number(invoice.data.amount) + Number(amount) < Number(invoice.data.amountPaid)) return setError("Invoice adjustments cannot reduce the total below the amount already paid.");
    const data = {
      kind,
      ...(!reversal ? { amount, ...(kind === "payment" ? { method } : {}) } : { paymentEventId: reversalId }),
      remarks: remarks.trim(),
      requestId: crypto.randomUUID(),
    };
    mutation.mutate({ bookingId, data }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetPatientInvoiceQueryKey(bookingId) });
        void client.invalidateQueries({ queryKey: ["/api/admin/billing/invoices"] });
        void client.invalidateQueries({ queryKey: ["/api/admin/bookings"] });
        void client.invalidateQueries({ queryKey: ["/api/admin/dashboard"] });
        void client.invalidateQueries({ queryKey: ["/api/admin/stats"] });
        void client.invalidateQueries({ queryKey: ["/api/admin/analytics/revenue"] });
        setAmount(""); setRemarks(""); setReversalId("");
        toast({ title: "Financial event saved", description: "Invoice and booking summaries are refreshed." });
      },
      onError: (cause) => setError(cause instanceof Error ? cause.message : "The financial change was not saved. Please retry."),
    });
  };

  const options: [Kind, string][] = [
    ["payment", "Record payment"],
    ["invoice_adjustment", "Adjust invoice charge"],
    ["payout_adjustment", "Adjust consultant payout"],
    ["payment_reversal", "Reverse payment"],
  ];

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
      <DialogHeader><DialogTitle>Patient-aware invoice</DialogTitle><DialogDescription>Financial changes are recorded as an audit trail on this booking. Payout adjustments update the booking base price; they do not disburse funds.</DialogDescription></DialogHeader>
      {invoice.isLoading ? <div className="space-y-3 py-5"><div className="h-8 animate-pulse rounded bg-muted" /><div className="h-24 animate-pulse rounded bg-muted" /></div>
        : invoice.isError || !invoice.data ? <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-destructive/40 p-3 text-sm text-destructive"><span>Invoice details could not be loaded.</span><Button size="sm" variant="outline" onClick={() => void invoice.refetch()}>Retry</Button></div>
          : <>
            <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-4 sm:grid-cols-4">
              <div><p className="text-xs text-muted-foreground">Patient</p><p className="font-medium">{invoice.data.patientName}</p></div>
              <div><p className="text-xs text-muted-foreground">Category</p><Badge variant="outline" className="mt-1">{invoice.data.category === "first" ? "First" : "Follow-up"}</Badge></div>
              <div><p className="text-xs text-muted-foreground">Charge</p><p className="font-semibold">{money(invoice.data.amount)}</p></div>
              <div><p className="text-xs text-muted-foreground">Outstanding</p><p className="font-semibold text-amber-700">{money(invoice.data.outstanding)}</p></div>
              <div><p className="text-xs text-muted-foreground">Paid</p><p>{money(invoice.data.amountPaid)}</p></div>
              <div><p className="text-xs text-muted-foreground">Consultant payout</p><p>{money(invoice.data.consultantPayout)}</p></div>
              <div><p className="text-xs text-muted-foreground">Status</p><Badge>{invoice.data.paymentStatus}</Badge></div>
            </div>
            <div className="space-y-3 rounded-lg border p-4">
              <h3 className="font-medium">Record a financial event</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2"><Label>Change type</Label><Select value={kind} onValueChange={(v: Kind) => { setKind(v); setError(""); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{options.map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
                {kind === "payment_reversal" ? <div className="space-y-2"><Label>Unreversed payment</Label><Select value={reversalId} onValueChange={setReversalId}><SelectTrigger><SelectValue placeholder="Select payment event" /></SelectTrigger><SelectContent>{eligiblePayments.map((event) => <SelectItem key={event.id} value={event.id}>{money(event.amount)} · {new Date(event.createdAt).toLocaleDateString()}</SelectItem>)}</SelectContent></Select></div>
                  : <div className="space-y-2"><Label>Amount (₹)</Label><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></div>}
              </div>
              {kind === "payment" && <div className="space-y-2"><Label>Method</Label><Select value={method} onValueChange={(v: "manual" | "cash" | "bank_transfer") => setMethod(v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="manual">Manual</SelectItem><SelectItem value="cash">Cash</SelectItem><SelectItem value="bank_transfer">Bank transfer</SelectItem></SelectContent></Select></div>}
              <div className="space-y-2"><Label>Remarks</Label><Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} minLength={3} maxLength={1000} placeholder="Reason for this financial change" /></div>
              {error && <p role="alert" className="flex gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p>}
              <Button onClick={submit} disabled={mutation.isPending || remarks.trim().length < 3 || (kind === "payment_reversal" && !reversalId)}>{mutation.isPending ? "Saving…" : kind === "payment_reversal" ? <><RotateCcw className="mr-2 h-4 w-4" />Reverse payment</> : "Save financial event"}</Button>
            </div>
            <div><h3 className="mb-2 font-medium">Event history</h3>{events.length ? <div className="max-h-48 space-y-2 overflow-y-auto">{events.map((event) => <EventRow key={event.id} event={event} />)}</div> : <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No financial events recorded.</p>}</div>
          </>}
      <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function EventRow({ event }: { event: PatientInvoiceEvent }) {
  return <div className="flex items-start justify-between gap-3 rounded-md bg-muted/35 p-3 text-sm">
    <div><p className="font-medium capitalize">{event.kind.replaceAll("_", " ")}</p><p className="text-xs text-muted-foreground">{event.remarks}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(event.createdAt).toLocaleString()}{event.method ? ` · ${event.method.replaceAll("_", " ")}` : ""}{event.reversesEventId ? ` · reverses ${event.reversesEventId.slice(0, 8)}` : ""}</p></div>
    <span className="shrink-0 font-semibold">{event.kind === "payment_reversal" ? "—" : money(event.amount)}</span>
  </div>;
}
