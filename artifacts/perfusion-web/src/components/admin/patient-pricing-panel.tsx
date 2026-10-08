import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, History, Loader2, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  getListPatientPricingActionsQueryKey,
  useCreatePatientPricingAction,
  useListPatientPricingActions,
  useListPatientPricingTargets,
  type PatientPricingActionInput,
} from "@workspace/api-client-react";

type Scope = "global" | "hospital" | "consultant";
type Category = "first" | "follow_up";

const defaults = {
  first: { charge: "1500", payout: "1000" },
  follow_up: { charge: "1250", payout: "750" },
};

export function PatientPricingPanel() {
  const queryClient = useQueryClient();
  const targets = useListPatientPricingTargets();
  const actions = useListPatientPricingActions();
  const createAction = useCreatePatientPricingAction();
  const [scope, setScope] = useState<Scope>("global");
  const [scopeId, setScopeId] = useState("");
  const [category, setCategory] = useState<Category>("first");
  const [customerCharge, setCustomerCharge] = useState(defaults.first.charge);
  const [consultantPayout, setConsultantPayout] = useState(defaults.first.payout);
  const [discountType, setDiscountType] = useState<"none" | "fixed" | "percentage">("none");
  const [discountValue, setDiscountValue] = useState("0");
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");
  const history = useMemo(() => [...(actions.data || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [actions.data]);
  const targetName = (action: (typeof history)[number]) => action.scope === "global"
    ? "All hospitals"
    : action.scope === "hospital"
      ? targets.data?.hospitals.find((item) => item.id === action.scopeId)?.name || "Hospital"
      : targets.data?.consultants.find((item) => item.id === action.scopeId)?.name || "Consultant";

  const changeCategory = (value: Category) => {
    setCategory(value);
    setCustomerCharge(defaults[value].charge);
    setConsultantPayout(defaults[value].payout);
    setDiscountType("none");
    setDiscountValue("0");
  };
  const save = () => {
    setError("");
    if (scope !== "global" && !scopeId) return setError("Choose the hospital or consultant this price applies to.");
    if (remarks.trim().length < 3) return setError("Add a meaningful note of at least 3 characters.");
    const amountPattern = /^\d{1,7}(\.\d{1,2})?$/;
    if (!amountPattern.test(consultantPayout) || (scope !== "consultant" && !amountPattern.test(customerCharge))) {
      return setError("Enter valid rupee amounts (up to two decimal places).");
    }
    if (scope !== "consultant" && discountType !== "none" &&
      (!amountPattern.test(discountValue) || (discountType === "percentage" && Number(discountValue) > 100))) {
      return setError(discountType === "percentage" ? "Enter a discount percentage from 0 to 100." : "Enter a valid rupee discount.");
    }
    const input: PatientPricingActionInput = {
      scope,
      scopeId: scope === "global" ? null : scopeId,
      category,
      customerCharge: scope === "consultant" ? null : customerCharge,
      consultantPayout,
      discountType: scope === "consultant" ? "none" : discountType,
      discountValue: scope === "consultant" ? "0" : discountType === "none" ? "0" : discountValue,
      remarks: remarks.trim(),
      requestId: crypto.randomUUID(),
    };
    createAction.mutate({ data: input }, {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getListPatientPricingActionsQueryKey() });
        setRemarks("");
      },
      onError: (cause) => setError(cause instanceof Error ? cause.message : "Pricing could not be saved. Please retry."),
    });
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(360px,.95fr)]" data-testid="panel-patient-pricing">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-primary/10 p-2 text-primary"><ShieldCheck className="h-5 w-5" /></div>
            <div><CardTitle className="text-lg">Patient-aware pricing</CardTitle><p className="mt-1 text-sm text-muted-foreground">Every save is an immutable pricing action. Newer hospital or global rules take precedence.</p></div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label>Applies to</Label><Select value={scope} onValueChange={(v: Scope) => { setScope(v); setScopeId(""); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="global">All hospitals</SelectItem><SelectItem value="hospital">One hospital</SelectItem><SelectItem value="consultant">One consultant</SelectItem></SelectContent></Select></div>
            <div className="space-y-2"><Label>Visit category</Label><Select value={category} onValueChange={changeCategory}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="first">First consultation</SelectItem><SelectItem value="follow_up">Follow-up</SelectItem></SelectContent></Select></div>
          </div>
          {scope !== "global" && (
            <div className="space-y-2"><Label>{scope === "hospital" ? "Hospital" : "Consultant"}</Label>
              {targets.isLoading ? <div className="h-10 animate-pulse rounded-md bg-muted" /> : targets.isError ? <div role="alert" className="flex items-center justify-between rounded-md border border-destructive/40 p-3 text-sm text-destructive"><span>Pricing targets could not be loaded.</span><Button size="sm" variant="outline" onClick={() => void targets.refetch()}>Retry</Button></div> : (
                <Select value={scopeId} onValueChange={setScopeId}><SelectTrigger><SelectValue placeholder={`Select ${scope}`} /></SelectTrigger><SelectContent>{(scope === "hospital" ? targets.data?.hospitals : targets.data?.consultants)?.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select>
              )}
            </div>
          )}
          <div className={`grid gap-4 ${scope === "consultant" ? "sm:grid-cols-1" : "sm:grid-cols-2"}`}>
            {scope !== "consultant" && <div className="space-y-2"><Label>Patient charge (₹)</Label><Input inputMode="decimal" value={customerCharge} onChange={(e) => setCustomerCharge(e.target.value)} /></div>}
            <div className="space-y-2"><Label>Consultant payout (₹)</Label><Input inputMode="decimal" value={consultantPayout} onChange={(e) => setConsultantPayout(e.target.value)} /></div>
          </div>
          {scope !== "consultant" && <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label>Discount</Label><Select value={discountType} onValueChange={(v: "none" | "fixed" | "percentage") => { setDiscountType(v); if (v === "none") setDiscountValue("0"); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No discount</SelectItem><SelectItem value="fixed">Fixed rupees</SelectItem><SelectItem value="percentage">Percentage</SelectItem></SelectContent></Select></div>
            <div className="space-y-2"><Label>Discount value</Label><Input inputMode="decimal" disabled={discountType === "none"} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} /></div>
          </div>}
          {scope === "consultant" && <p className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">Consultant rules override payout only. Patient charge and discount continue to follow hospital and global pricing.</p>}
          <div className="space-y-2"><Label>Reason for change</Label><Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} minLength={3} maxLength={1000} placeholder="For example: revised follow-up rates from April 2025" /></div>
          {error && <p role="alert" className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <p className="text-xs text-muted-foreground">This does not change existing booking snapshots.</p>
            <Button onClick={save} disabled={createAction.isPending || (scope !== "global" && !scopeId) || remarks.trim().length < 3} data-testid="button-save-patient-pricing">
              {createAction.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving action…</> : <><Check className="mr-2 h-4 w-4" />Save new pricing action</>}
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-lg"><History className="h-4 w-4" />Change history</CardTitle></CardHeader>
        <CardContent>
          {actions.isLoading ? <div className="space-y-3">{[0,1,2].map((i) => <div key={i} className="h-16 animate-pulse rounded-md bg-muted" />)}</div>
            : actions.isError ? <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/40 p-3 text-sm text-destructive"><span>Could not load pricing history.</span><Button size="sm" variant="outline" onClick={() => void actions.refetch()}>Retry</Button></div>
              : !history.length ? <p className="rounded-md border border-dashed p-5 text-center text-sm text-muted-foreground">No pricing actions yet. The system defaults remain in effect.</p>
                : <div className="max-h-[520px] space-y-1 overflow-y-auto pr-1">{history.map((action) => (
                  <div key={action.id} className="border-b py-3 last:border-0" data-testid={`pricing-action-${action.id}`}>
                    <div className="flex items-center justify-between gap-2"><p className="font-medium">{targetName(action)}</p><Badge variant="outline">{action.category === "first" ? "First" : "Follow-up"}</Badge></div>
                    <p className="mt-1 text-sm text-muted-foreground">{action.scope === "consultant" ? "Payout only" : `Charge ₹${action.customerCharge} · ${action.discountType === "none" ? "No discount" : `${action.discountValue}${action.discountType === "percentage" ? "%" : "₹"} discount`}`} · payout ₹{action.consultantPayout}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{action.remarks} · {new Date(action.createdAt).toLocaleString()}</p>
                  </div>
                ))}</div>}
        </CardContent>
      </Card>
    </div>
  );
}
