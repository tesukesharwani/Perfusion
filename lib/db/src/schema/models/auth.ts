import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, timestamp, varchar, boolean, check, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// User role type - now includes admin
export type UserRole = "care_seeker" | "provider" | "admin";

// Provider verification status
export type ProviderStatus = "pending" | "verified" | "rejected" | "suspended";

// User approval status (for registration approval by admin)
export type UserApprovalStatus = "pending" | "approved" | "rejected";

// Session storage table for express-session with connect-pg-simple
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)]
);

// User storage table with password for standalone auth
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").unique().notNull(),
  password: varchar("password", { length: 255 }),
  googleId: varchar("google_id", { length: 255 }),
  appleSubject: varchar("apple_subject", { length: 255 }).unique(),
  appleRefreshToken: varchar("apple_refresh_token", { length: 2048 }),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  role: varchar("role", { length: 20 }).default("care_seeker").$type<UserRole>(),
  isActive: boolean("is_active").default(true),
  emailVerified: boolean("email_verified").default(false),
  verificationCode: varchar("verification_code", { length: 6 }),
  verificationCodeExpiresAt: timestamp("verification_code_expires_at"),
  phone: varchar("phone", { length: 20 }),
  callRingingInstallationId: varchar("call_ringing_installation_id", { length: 120 }),
  hospitalName: varchar("hospital_name", { length: 255 }),
  hospitalAddress: varchar("hospital_address", { length: 500 }),
  hospitalRegistrationNo: varchar("hospital_registration_no", { length: 100 }),
  hospitalRegisteredOrg: varchar("hospital_registered_org", { length: 255 }),
  // Unused nullable foundation metadata, not a staff-account feature.
  // Patient ownership uses the hospital's shared login ID directly.
  seekerHospitalAccountId: varchar("seeker_hospital_account_id").references((): AnyPgColumn => users.id, { onDelete: "restrict" }),
  hospitalCity: varchar("hospital_city", { length: 255 }),
  patientIdPrefix: varchar("patient_id_prefix", { length: 6 }),
  // Retained legacy rollout metadata; the workflow now applies universally to hospitals.
  patientRegistryEnabled: boolean("patient_registry_enabled").notNull().default(false),
  registrationDocumentUrl: varchar("registration_document_url", { length: 500 }),
  approvalStatus: varchar("approval_status", { length: 20 }).default("pending").$type<UserApprovalStatus>(),
  approvalNotes: varchar("approval_notes", { length: 500 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("users_seeker_hospital_account_idx").on(table.seekerHospitalAccountId),
  check("users_patient_id_prefix_format", sql`${table.patientIdPrefix} IS NULL OR ${table.patientIdPrefix} ~ '^[A-Z]{6}$'`),
  check("users_seeker_hospital_not_self", sql`${table.seekerHospitalAccountId} IS NULL OR ${table.seekerHospitalAccountId} <> ${table.id}`),
]);

// Insert schema for registration
export const insertUserSchema = createInsertSchema(users).omit({ 
  id: true, 
  createdAt: true, 
  updatedAt: true,
  isActive: true,
  callRingingInstallationId: true,
  appleSubject: true,
  appleRefreshToken: true,
  profileImageUrl: true,
  seekerHospitalAccountId: true,
  hospitalCity: true,
  patientIdPrefix: true,
  patientRegistryEnabled: true,
});

// Login schema
export const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

// Registration schema
export const hospitalCitySchema = z.string().trim().min(3, "City is required")
  .max(255, "City is too long")
  .refine(value => value.normalize("NFKD").replace(/[^a-zA-Z]/g, "").length >= 3,
    "Enter a city with at least three English letters");

export const registerSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  role: z.enum(["care_seeker", "provider"]).default("care_seeker"),
  hospitalName: z.string().min(2, "Hospital name is required"),
  hospitalAddress: z.string().min(5, "Hospital address is required"),
  hospitalCity: z.string().trim().max(255).optional(),
  hospitalRegistrationNo: z.string().min(1, "Registration number is required"),
  hospitalRegisteredOrg: z.string().min(2, "Registered organization is required"),
  registrationDocumentUrl: z.string().optional(),
  // Provider-specific fields (required when role = provider)
  phone: z.string().optional(),
  providerType: z.enum(["lab", "consultant", "hospital", "transport", "teleradiology"]).optional(),
  description: z.string().optional(),
  location: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.role === "care_seeker" && !hospitalCitySchema.safeParse(data.hospitalCity).success) {
    ctx.addIssue({ code: "custom", path: ["hospitalCity"], message: "City is required (at least three English letters)" });
  }
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;

// Safe user type without sensitive fields for client
export type SafeUser = Omit<User, "password" | "verificationCode" | "verificationCodeExpiresAt">;
