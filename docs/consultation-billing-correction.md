# Consultation billing correction

## Result and source of truth

| Consultation type | Standard Seeker charge | Standard Provider entitlement | Standard platform share |
|---|---:|---:|---:|
| First / Initial | ₹1,500 | ₹1,000 | ₹500 |
| Follow-up | ₹1,250 | ₹750 | ₹500 |

These are the existing patient-aware **defaults**, not replacement client constants.
Saved custom, historical, discounted and Admin-adjusted amounts remain authoritative.
An entitlement is not evidence that money reached a Provider's bank.

### Audited money journey

| Area | Source and meaning | Outcome |
|---|---|---|
| Patient-aware creation | `patient-pricing.ts` resolves category-specific defaults, applicable policy/discount and independent consultant override. `patient-booking.ts` saves current charge in `amount`, entitlement in `basePrice` and a historical pricing snapshot. | Unchanged. |
| Legacy creation, including legacy follow-up | `routes.ts` uses the saved consultant consultation/follow-up fee and existing customer-price/margin configuration. The resulting charge and payout are persisted separately. | Unchanged; legacy fees are not forced to patient-aware defaults. |
| Pending financial calculation | Creation can save unknown amounts as null and `billingCalculationStatus: "pending"` independently of saved clinical classification. | Consultation payouts stay pending and are excluded from display aggregates. No recovery, reclassification or calculation changes. |
| Audited Admin revisions | `patient-invoices.ts` updates current `amount`, `basePrice` and margin values; original snapshot remains history. Invoice response calls current `basePrice` `consultantPayout`. | Unchanged. Clients read current values, never snapshot money. |
| Billing and booking endpoints | Storage returns booking records with **both** financial fields, including saved category/snapshot; `/billing/provider-earnings` does not reinterpret `amount`. | Existing fields sufficient; endpoint's booking records unchanged. |
| Web Provider bookings | Consultation cards previously displayed customer `amount`. | Now show persisted entitlement, or pending/unavailable. Lab/teleradiology rate display preserved. |
| Web Provider Billing | Rows, totals and service breakdowns used `basePrice || amount`. Missing payouts could become customer charges. | Consultation fallback removed for all these surfaces. |
| Mobile Billing | A single row/aggregate mapping used `totalAmount || amount` for both roles. The same aggregate was repeated under “Paid”. | Seeker uses charge; Provider uses entitlement. Unknown amounts excluded and counted. No disbursement claim. |
| Mobile booking detail | Shared detail screen displayed customer `amount` regardless of role. | Consultation Provider sees entitlement; Seeker sees charge. Other service behavior preserved. |
| Provider dashboards | Mobile has no monetary dashboard aggregate; its shared cards do not show money. Web API already summed `basePrice`, not charges. | Web consultation sums additionally exclude pending/invalid payouts. Labels identify customer-paid entitlements rather than bank settlement. |
| Admin Billing / Analytics | Provider-cost totals and per-provider analytics used `basePrice || amount`. | Same consultation fallback removed. Analytics adds unavailable counts; per-provider margin is unavailable when payouts are incomplete, rather than inventing platform profit. |
| Seeker Billing, orders, confirmation and payment requests | Booking `amount`; paid balance is `amountPaid`. Patient-aware Web confirmation takes returned saved amount. Legacy payment request uses customer charge/due balance. Patient history is hospital/Admin scoped, not a Provider earnings screen. | Charges and payment flow preserved. Zero charge remains visible in order displays. |
| Admin patient invoice controls | Current invoice charge and `consultantPayout`; permissioned audit/event APIs. | Unchanged. A separate pre-existing client validation mismatch was identified for follow-up, not fixed here. |

### Exact fallback rules

- For a **consultation Provider**:
  1. If billing status is `pending`, monetary value is unknown.
  2. Otherwise, use finite, non-negative saved `basePrice`, including numeric or string zero.
  3. Missing, blank, malformed, negative or non-finite payout is unavailable.
  4. Never substitute `amount`, subtract ₹500, use default pricing, or reuse snapshot money.
  5. Exclude unknown entries from sums and say so; rows do not display an invented zero payout.
- For a **Seeker**, read saved `amount`, not Provider payout. Preserve the existing due/payment request calculation.
- For non-consultation earnings, retain the existing `basePrice || amount` convention. Non-consultation card rate display remains unchanged.
- Labels prefer saved `consultationCategory`, then saved snapshot category. Patient-linked unresolved classifications are not inferred from the legacy flag, price, current time or client-side history. Unlinked legacy follow-up flags remain compatible.

### Settlement wording

The inspected Web Billing logic called `paymentStatus === "paid"` “Settled” and the opposite “Pending Settlement”. Web dashboard called the same grouping “Cleared payments”. Mobile repeated its whole money aggregate under “Paid”, without checking a disbursement record.

Only presentation was corrected: Web now describes customer payment status; Mobile shows entitlement and unavailable count rather than pretending to know a bank-paid total. Existing payment status grouping, payout eligibility, gateway handlers, invoice events and state transitions are unchanged. Totals continue to represent the same booking set, not a newly defined eligibility policy.

## Verification

- **14/14 focused shared/screen tests passed**:
  `pnpm --filter @workspace/billing-presentation test`.
  Includes real screen JSX rendered with isolated API/native adapters: Web Provider/Seeker Billing, Mobile Billing/detail and Admin Analytics. Covers both standard types/roles, saved follow-up with legacy `isFollowUp=false`, revisions, original snapshots, custom values, missing/invalid/pending/zero payouts, totals and payment-request source guards.
- **3/3 new server-source tests passed**:
  `pnpm exec tsx --test artifacts/api-server/src/services/consultation-billing-presentation.test.ts`.
  Run with a synthetic non-routable database URL and a mocked pricing query adapter. Tests verify actual server default charge/payout/platform pairs and independent discounted-policy/consultant payout overrides, including zero.
- OpenAPI YAML/local references validated before generation; codegen and shared-library type check passed.
- iOS **and** Android Expo JavaScript/Hermes exports passed on the existing Expo 54 / React Native 0.81.5 stack. Outputs stay in the existing ignored Mobile `generated-artifacts` directory. These are bundling checks, not native builds, releases or device tests.
- API, Web and Mobile development workflows started. API health returned HTTP 200.
- Browser screenshot of `/provider/billing` correctly reached sign-in. **Signed-in UI was not visually verified in a browser**; billing content was checked by synthetic screen rendering instead. No authentication bypass was added.
- `git diff --check` passed.

### Existing failures, not included in the billing correction

- Full type checks remain red: **14 Web**, **1 Mobile**, **208 API** diagnostics. An in-memory compiler comparison against original tracked source found the same baseline diagnostics; no new billing diagnostics remain. Examples: Web profile slot/calendar/referral types, Mobile image attachment typing, API Express return/parameter and storage types. The existing type-cleanup task remains separate.
- Existing `patient-billing-calculation.test.ts`: **4 passed / 1 failed**. “ambiguous historical schedule preserves original completed identities for billing review” expects `fixture-prior` but receives an empty list. This test, classification implementation and financial calculation source were not changed.
- Existing Mobile suite: **32 passed / 1 file failed**. `test/mobile-reliability.test.mjs` fails while Node loads React Native's Flow `import typeof` syntax. This existing test/runtime setup was not changed.

No real payment or call was made by verification. No production database queries, production financial writes, migrations, record backfills, price configuration changes or deployment were performed for this correction. The usual existing development startup initialization still runs on workflow restart.

## Changed files

### Shared presentation and tests

- `lib/billing-presentation/package.json`
- `lib/billing-presentation/index.js`
- `lib/billing-presentation/index.d.ts`
- `lib/billing-presentation/test/amounts.test.mjs`
- `lib/billing-presentation/test/screens.test.mjs`

### API

- `artifacts/api-server/src/routes/routes.ts`
- `artifacts/api-server/src/services/consultation-billing-presentation.test.ts`
- `artifacts/api-server/package.json`

### Mobile

- `artifacts/perfusion-mobile/app/(tabs)/billing.tsx`
- `artifacts/perfusion-mobile/app/booking/[id].tsx`
- `artifacts/perfusion-mobile/components/BookingCard.tsx`
- `artifacts/perfusion-mobile/lib/mobile-models.ts`
- `artifacts/perfusion-mobile/package.json`

### Web

- `artifacts/perfusion-web/src/pages/provider/billing.tsx`
- `artifacts/perfusion-web/src/pages/provider/bookings.tsx`
- `artifacts/perfusion-web/src/pages/provider/dashboard.tsx`
- `artifacts/perfusion-web/src/pages/admin/billing.tsx`
- `artifacts/perfusion-web/src/pages/admin/analytics.tsx`
- `artifacts/perfusion-web/src/pages/user/billing.tsx`
- `artifacts/perfusion-web/src/pages/user/orders.tsx`
- `artifacts/perfusion-web/src/pages/user/dashboard.tsx`
- `artifacts/perfusion-web/src/shared/schema.ts` (read-only API response type fields, not a DB schema migration)
- `artifacts/perfusion-web/package.json`

### Contract and generated outputs

The Admin Analytics endpoint contract documents its existing shape plus additive unknown-payout counts; no booking amount field changed meaning.

- `lib/api-spec/openapi.yaml`
- `lib/api-client-react/src/generated/api.ts`
- `lib/api-client-react/src/generated/api.schemas.ts`
- `lib/api-zod/src/generated/api.ts`
- `lib/api-zod/src/generated/types/index.ts`
- `lib/api-zod/src/generated/types/getAdminRevenueAnalytics200.ts`
- `lib/api-zod/src/generated/types/getAdminRevenueAnalytics200Summary.ts`
- `lib/api-zod/src/generated/types/getAdminRevenueAnalytics200ByProviderItem.ts`
- `lib/api-zod/src/generated/types/getAdminRevenueAnalytics200BySeekerItem.ts`
- `lib/api-zod/src/generated/types/getAdminRevenueAnalytics200ByServiceType.ts`
- `lib/api-zod/src/generated/types/getAdminRevenueAnalyticsParams.ts`
- `pnpm-lock.yaml` (local shared package/test dependencies only)

This report is `docs/consultation-billing-correction.md`.
