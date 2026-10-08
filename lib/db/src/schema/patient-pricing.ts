import { sql } from "drizzle-orm";
import { pgTable, uuid, varchar, decimal, text, timestamp, bigint, jsonb, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import { users } from "./models/auth";
import { bookings } from "./schema";

export interface PatientPricingSnapshot {
  category: "first" | "follow_up";
  customerCharge: string;
  consultantPayout: string;
  undiscountedCharge: string;
  discountType: "none" | "fixed" | "percentage";
  discountValue: string;
  pricingActionId: string | null;
  consultantActionId: string | null;
}

// Append-only configuration actions; bookings, not these actions, remain the invoice authority.
export const patientPricingActions = pgTable("patient_pricing_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  version: bigint("version", { mode: "number" }).generatedAlwaysAsIdentity(),
  scope: varchar("scope", { length: 16 }).notNull().$type<"global" | "hospital" | "consultant">(),
  scopeId: varchar("scope_id"),
  category: varchar("category", { length: 16 }).notNull().$type<"first" | "follow_up">(),
  customerCharge: decimal("customer_charge", { precision: 10, scale: 2 }),
  consultantPayout: decimal("consultant_payout", { precision: 10, scale: 2 }).notNull(),
  discountType: varchar("discount_type", { length: 16 }).notNull().$type<"none" | "fixed" | "percentage">(),
  discountValue: decimal("discount_value", { precision: 10, scale: 2 }).notNull(),
  remarks: text("remarks").notNull(),
  actorId: varchar("actor_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  requestId: uuid("request_id").notNull(),
  requestFingerprint: varchar("request_fingerprint", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
}, table => [uniqueIndex("patient_pricing_actions_request_unique").on(table.actorId, table.requestId)]);

export const patientInvoiceEvents = pgTable("patient_invoice_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: varchar("booking_id").notNull().references(() => bookings.id, { onDelete: "restrict" }),
  kind: varchar("kind", { length: 24 }).notNull().$type<"invoice_adjustment" | "payout_adjustment" | "payment" | "payment_reversal">(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  method: varchar("method", { length: 30 }),
  reversesEventId: uuid("reverses_event_id").references((): AnyPgColumn => patientInvoiceEvents.id, { onDelete: "restrict" }),
  details: jsonb("details").notNull().$type<Record<string, unknown>>(),
  remarks: text("remarks").notNull(),
  actorId: varchar("actor_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  requestId: uuid("request_id").notNull(),
  requestFingerprint: varchar("request_fingerprint", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
}, table => [
  uniqueIndex("patient_invoice_events_request_unique").on(table.bookingId, table.requestId),
  uniqueIndex("patient_invoice_events_reversal_unique").on(table.reversesEventId),
]);
