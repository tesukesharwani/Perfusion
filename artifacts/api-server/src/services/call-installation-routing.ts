import { and, eq, isNull, ne, or } from "drizzle-orm";
import { callSessionsTable } from "@workspace/db";

export function incomingCallInstallationCondition(installationId?: string) {
  const legacyProviderRecipient = and(
    ne(callSessionsTable.callerRole, "provider"),
    isNull(callSessionsTable.recipientInstallationId),
  );
  return installationId
    ? or(legacyProviderRecipient, eq(callSessionsTable.recipientInstallationId, installationId))
    : legacyProviderRecipient;
}

export function canReceiveCallOnInstallation(
  session: { callerRole: string; recipientInstallationId: string | null },
  installationId?: unknown,
) {
  if (!session.recipientInstallationId) return session.callerRole !== "provider";
  return typeof installationId === "string" && installationId.trim() === session.recipientInstallationId;
}