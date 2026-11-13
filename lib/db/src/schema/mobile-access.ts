import { pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { users } from "./models/auth";

// Private evidence, deliberately not a users column or auth/profile property.
export const seekerMobileAccess = pgTable("seeker_mobile_access", {
  userId: varchar("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  firstObservedAt: timestamp("first_observed_at", { withTimezone: true }).notNull().defaultNow(),
});
