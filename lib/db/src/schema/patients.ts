import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "./models/auth";

// One hospital's directory, not an account-scoped or globally searchable registry.
export const patients = pgTable("patients", {
  id: uuid("id").primaryKey().defaultRandom(),
  hospitalAccountId: varchar("hospital_account_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  perfusionPatientId: varchar("perfusion_patient_id", { length: 11 }).notNull(),
  fullName: varchar("full_name", { length: 255 }).notNull(),
  age: integer("age").notNull(),
  sex: varchar("sex", { length: 10 }).notNull().$type<"male" | "female" | "other">(),
  createdByUserId: varchar("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("patients_perfusion_id_unique").on(table.perfusionPatientId),
  index("patients_hospital_created_idx").on(table.hospitalAccountId, table.createdAt),
  check("patients_id_format", sql`${table.perfusionPatientId} ~ '^[A-Z]{6}[0-9]{5}$'`),
  check("patients_name_not_blank", sql`length(btrim(${table.fullName})) > 0`),
  check("patients_age_nonnegative", sql`${table.age} >= 0`),
  check("patients_sex_valid", sql`${table.sex} IN ('male', 'female', 'other')`),
]);

export const patientPhoneNumbers = pgTable("patient_phone_numbers", {
  id: uuid("id").primaryKey().defaultRandom(),
  patientId: uuid("patient_id").notNull().references(() => patients.id, { onDelete: "restrict" }),
  phoneNumber: varchar("phone_number", { length: 16 }).notNull(),
  addedByUserId: varchar("added_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("patient_phone_numbers_patient_number_unique").on(table.patientId, table.phoneNumber),
  check("patient_phone_numbers_format", sql`${table.phoneNumber} ~ '^[+][1-9][0-9]{6,14}$'`),
]);

// Identical hospital/city prefixes share an allocator, not patient visibility.
export const patientIdSequences = pgTable("patient_id_sequences", {
  prefix: varchar("prefix", { length: 6 }).primaryKey(),
  lastValue: integer("last_value").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("patient_id_sequences_prefix_format", sql`${table.prefix} ~ '^[A-Z]{6}$'`),
  check("patient_id_sequences_range", sql`${table.lastValue} BETWEEN 0 AND 99999`),
]);

export type Patient = typeof patients.$inferSelect;
export type PatientPhoneNumber = typeof patientPhoneNumbers.$inferSelect;
