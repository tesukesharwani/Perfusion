import type { Pool } from "pg";

/**
 * Read-only evidence from retained notification registrations.
 * Deliberately independent of access tracking, callback assignments and push delivery.
 */
export async function withAdminInstallationEvidence<T extends { id: string }>(
  database: Pick<Pool, "query">,
  users: T[],
  onUnavailable: () => void,
) {
  let available = true;
  const evidence = new Map<string, { android: string | null; ios: string | null }>();
  try {
    if (users.length) {
      const { rows } = await database.query(
        `SELECT user_id, platform, max(updated_at) AS latest_registration_update
         FROM mobile_push_tokens
         WHERE user_id = ANY($1::varchar[])
           AND platform IN ('android', 'ios')
           AND token_type IN ('EXPO', 'FCM', 'APNS_VOIP')
           AND NULLIF(btrim(device_id), '') IS NOT NULL
         GROUP BY user_id, platform`,
        [users.map(user => user.id)],
      );
      for (const row of rows) {
        if (row.platform !== "android" && row.platform !== "ios") continue;
        const at = new Date(row.latest_registration_update).toISOString();
        const record = evidence.get(row.user_id) ?? { android: null, ios: null };
        record[row.platform as "android" | "ios"] = at;
        evidence.set(row.user_id, record);
      }
    }
  } catch {
    available = false;
    onUnavailable();
  }
  return users.map(user => ({
    ...user,
    installationIdEvidence: available ? {
      status: "available" as const,
      androidRegistrationUpdatedAt: evidence.get(user.id)?.android ?? null,
      iosRegistrationUpdatedAt: evidence.get(user.id)?.ios ?? null,
    } : {
      status: "unavailable" as const,
      androidRegistrationUpdatedAt: null,
      iosRegistrationUpdatedAt: null,
    },
  }));
}
