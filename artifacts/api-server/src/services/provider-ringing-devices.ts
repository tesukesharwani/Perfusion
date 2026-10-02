import type pg from "pg";
import { getPool } from "../db";

type Database = Pick<pg.Pool, "query">;

export class ProviderRingingDeviceUnavailableError extends Error {}

export async function listProviderRingingDevices(userId: string, database: Database = getPool()) {
  const choice = await database.query(
    `SELECT call_ringing_installation_id AS "selectedInstallationId"
     FROM users WHERE id = $1 AND role = 'provider'`,
    [userId],
  );
  const devices = await database.query(
    `SELECT device_id AS "installationId", MAX(platform) AS platform
     FROM mobile_push_tokens
     WHERE user_id = $1 AND platform IN ('android', 'ios')
       AND NULLIF(btrim(device_id), '') IS NOT NULL
     GROUP BY device_id ORDER BY device_id`,
    [userId],
  );
  return {
    selectedInstallationId: choice.rows[0]?.selectedInstallationId ?? null,
    devices: devices.rows,
  };
}

export async function selectProviderRingingDevice(
  userId: string,
  installationId: string,
  database: Database = getPool(),
): Promise<boolean> {
  // One atomic account preference, not a second device directory. Token removal
  // and token refresh do not erase or silently change the saved installation.
  const result = await database.query(
    `UPDATE users SET call_ringing_installation_id = $2
     WHERE id = $1 AND role = 'provider'
       AND EXISTS (
         SELECT 1 FROM mobile_push_tokens WHERE user_id = $1 AND device_id = $2
           AND platform IN ('android', 'ios')
       )
       AND (call_ringing_installation_id = $2 OR NOT EXISTS (
         SELECT 1 FROM call_sessions WHERE recipient_user_id = $1
           AND status IN ('ringing', 'accepted') AND expires_at > now()
       ))
     RETURNING id`,
    [userId, installationId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function resolveProviderRingingDevice(userId: string, database: Database = getPool()) {
  const { selectedInstallationId, devices } = await listProviderRingingDevices(userId, database);
  if (selectedInstallationId && !devices.some(device => device.installationId === selectedInstallationId)) {
    throw new ProviderRingingDeviceUnavailableError("The provider's selected callback device is unavailable. Ask them to select a registered device.");
  }
  return selectedInstallationId as string | null;
}