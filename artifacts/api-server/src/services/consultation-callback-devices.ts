import { getPool } from "../db";
import { resolveConsultationLifecycle } from "./consultation-lifecycle";
import type { Pool, PoolClient } from "pg";

export const callbackDeviceColumns = `id, staff_name AS "staffName", device_name AS "deviceName", phone_number AS "phoneNumber",
  installation_id AS "installationId", is_active AS "isActive", created_at AS "createdAt", updated_at AS "updatedAt"`;

type CallbackDeviceRecord = {
  id: string;
  staffName: string | null;
  deviceName: string;
  phoneNumber: string;
  installationId: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type RegistrationInput = {
  staffName?: string;
  deviceName: string;
  phoneNumber: string;
  installationId?: string;
};

// Serialize claims of the same installation across accounts. The existing
// per-account unique index alone does not prevent cross-account claims.
export async function installationBelongsToOtherAccount(
  client: PoolClient, userId: string, installationId: string,
): Promise<boolean> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1::text))", [installationId]);
  const { rows } = await client.query(
    `SELECT 1 FROM consultation_callback_devices
     WHERE installation_id = $1 AND user_id <> $2 AND archived_at IS NULL LIMIT 1`,
    [installationId, userId],
  );
  return rows.length > 0;
}

export async function registerCallbackDevice(
  userId: string, input: RegistrationInput, database: Pick<Pool, "connect"> = getPool(),
) {
  const client = await database.connect();
  const staffName = input.staffName?.trim() || null;
  const deviceName = input.deviceName.trim();
  const phoneNumber = input.phoneNumber.trim();
  const installationId = input.installationId?.trim() || null;
  try {
    await client.query("BEGIN");
    // Also serializes retries without an installation ID for this account.
    await client.query("SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE", [userId]);
    let existing: CallbackDeviceRecord | undefined;
    if (installationId) {
      // Archived records are not registrations; release a legacy stale link,
      // keeping the historical record (and any booking assignment) intact.
      await client.query(
        `UPDATE consultation_callback_devices SET installation_id = NULL, updated_at = now()
         WHERE user_id = $1 AND installation_id = $2 AND archived_at IS NOT NULL`,
        [userId, installationId],
      );
      const owned = await client.query<CallbackDeviceRecord>(
        `SELECT ${callbackDeviceColumns} FROM consultation_callback_devices
         WHERE user_id = $1 AND installation_id = $2 AND archived_at IS NULL`,
        [userId, installationId],
      );
      existing = owned.rows[0];
      if (!existing && await installationBelongsToOtherAccount(client, userId, installationId)) {
        await client.query("ROLLBACK");
        return { kind: "other_account" as const };
      }
    } else {
      const owned = await client.query<CallbackDeviceRecord>(
        `SELECT ${callbackDeviceColumns} FROM consultation_callback_devices
         WHERE user_id = $1 AND installation_id IS NULL AND archived_at IS NULL
           AND staff_name IS NOT DISTINCT FROM $2::varchar
           AND device_name = $3 AND phone_number = $4
         ORDER BY created_at ASC LIMIT 1`,
        [userId, staffName, deviceName, phoneNumber],
      );
      existing = owned.rows[0];
    }
    if (existing) {
      await client.query("COMMIT");
      return existing.staffName === staffName &&
        existing.deviceName === deviceName &&
        existing.phoneNumber === phoneNumber
        ? { kind: "existing" as const, device: existing }
        : { kind: "different_details" as const };
    }
    const { rows } = await client.query<CallbackDeviceRecord>(
      `INSERT INTO consultation_callback_devices (user_id, staff_name, device_name, phone_number, installation_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${callbackDeviceColumns}`,
      [userId, staffName, deviceName, phoneNumber, installationId],
    );
    await client.query("COMMIT");
    return { kind: "created" as const, device: rows[0] };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function ensureActiveCallbackDeviceSchema() {
  await getPool().query("ALTER TABLE consultation_callback_devices ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT false");
  await getPool().query(`CREATE UNIQUE INDEX IF NOT EXISTS consultation_callback_devices_active_idx
    ON consultation_callback_devices (user_id) WHERE is_active AND archived_at IS NULL`);
}

// Caller holds the account lock and a transaction. Active means the default
// for future bookings only. Never change consultation-owned assignments here.
export async function activateCallbackDevice(client: PoolClient, userId: string, deviceId: string) {
  await client.query(
    `UPDATE consultation_callback_devices SET is_active = false, updated_at = now()
     WHERE user_id = $1 AND is_active`, [userId],
  );
  await client.query(
    `UPDATE consultation_callback_devices SET is_active = true, updated_at = now()
     WHERE id = $1 AND user_id = $2 AND archived_at IS NULL`, [deviceId, userId],
  );
}

export const CALLBACK_RECONFIRM_MS = 4 * 60 * 60 * 1000;

type CallbackBooking = {
  status?: string | null;
  appointmentSlot?: string | null;
  callbackDeviceId?: string | null;
  callbackDeviceConfirmedAt?: Date | string | null;
};

export function callbackDeviceAssignment(
  booking: CallbackBooking,
  deviceName: string | null,
  staffName: string | null = null,
  now = new Date(),
) {
  const confirmed = booking.callbackDeviceConfirmedAt
    ? new Date(booking.callbackDeviceConfirmedAt)
    : null;
  const dueAt = confirmed && !Number.isNaN(confirmed.getTime())
    ? new Date(confirmed.getTime() + CALLBACK_RECONFIRM_MS)
    : null;
  const status = resolveConsultationLifecycle(booking, now).status;
  const active = status === "ongoing";
  return {
    deviceId: booking.callbackDeviceId ?? null,
    deviceName: booking.callbackDeviceId ? deviceName : null,
    staffName: booking.callbackDeviceId ? staffName : null,
    confirmedAt: confirmed?.toISOString() ?? null,
    dueAt: dueAt?.toISOString() ?? null,
    due: active && (!booking.callbackDeviceId || !deviceName || !dueAt || now >= dueAt),
  };
}

// Preserve the old single-device registration as the first directory entry.
// This is data-only, idempotent, and leaves the legacy table intact for older clients.
export async function migrateLegacyCallbackDevice(userId: string): Promise<void> {
  await getPool().query(
    `INSERT INTO consultation_callback_devices
       (user_id, device_name, phone_number, legacy_user_id)
     SELECT user_id, device_name, phone_number, user_id
       FROM mobile_callback_devices WHERE user_id = $1
     ON CONFLICT (legacy_user_id) DO NOTHING`,
    [userId],
  );
}

export async function listDueCallbackDeviceReminders(userId: string) {
  const { rows } = await getPool().query<{
    bookingId: string;
    patientName: string;
    status: string;
    appointmentSlot: string | null;
    callbackDeviceId: string | null;
    callbackDeviceConfirmedAt: Date | null;
    deviceName: string | null;
  }>(
    `SELECT b.id AS "bookingId", b.patient_name AS "patientName",
       b.status, b.appointment_slot AS "appointmentSlot",
       b.callback_device_id AS "callbackDeviceId",
       b.callback_device_confirmed_at AS "callbackDeviceConfirmedAt",
       d.device_name AS "deviceName"
     FROM bookings b
     LEFT JOIN consultation_callback_devices d ON d.id = b.callback_device_id AND d.user_id = b.user_id
     WHERE b.user_id = $1 AND b.booking_type = 'consultation'
       AND b.status NOT IN ('completed', 'cancelled', 'report_ready')
       AND (b.callback_device_id IS NULL OR b.callback_device_confirmed_at IS NULL
            OR b.callback_device_confirmed_at <= now() - interval '4 hours')
     ORDER BY b.created_at DESC`,
    [userId],
  );
  return rows.flatMap((row) => {
    const assignment = callbackDeviceAssignment(row, row.deviceName);
    return assignment.due
      ? [{ bookingId: row.bookingId, patientName: row.patientName,
           deviceName: assignment.deviceName, dueAt: assignment.dueAt }]
      : [];
  });
}

export async function hasActiveCallbackAssignments(userId: string, deviceId: string) {
  const { rows } = await getPool().query<{ status: string; appointmentSlot: string | null }>(
    `SELECT status, appointment_slot AS "appointmentSlot" FROM bookings
     WHERE user_id = $1 AND callback_device_id = $2
       AND booking_type = 'consultation' AND status NOT IN ('completed', 'cancelled', 'report_ready')`,
    [userId, deviceId],
  );
  return rows.some((booking) => {
    const status = resolveConsultationLifecycle(booking).status;
    return status === "scheduled" || status === "ongoing" || status === "paused";
  });
}