import { createHmac, randomInt } from "node:crypto";
import { Resend } from "resend";
import { getPool } from "../db";
import { resolveConsultationLifecycle } from "./consultation-lifecycle";
import { revokeAppleToken } from "../auth/apple-security";

// Additive tables only. Clinical records and their identity references are never deleted.
export async function ensureAccountDeletionSchema() {
  await getPool().query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_refresh_token text;
    CREATE TABLE IF NOT EXISTS account_deletion_challenges (
      user_id varchar PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
      digest varchar NOT NULL, expires_at timestamptz NOT NULL,
      attempts integer NOT NULL DEFAULT 0, sent_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS account_deletion_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id varchar NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
      status varchar NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed')),
      requested_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
      completed_by varchar REFERENCES users(id) ON DELETE RESTRICT,
      retention_basis text, retention_review_date date,
      retained_identity jsonb, processors_confirmed boolean NOT NULL DEFAULT false,
      notification_email text, notice_sent_at timestamptz
    );
    ALTER TABLE account_deletion_requests ADD COLUMN IF NOT EXISTS notification_email text;
    ALTER TABLE account_deletion_requests ADD COLUMN IF NOT EXISTS notice_sent_at timestamptz;
    -- Serialize only the booking/closure race. No availability, price or lifecycle rules change.
    CREATE OR REPLACE FUNCTION guard_closed_account_booking() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE account_ids varchar[];
    BEGIN
      IF TG_OP='UPDATE' THEN
        IF ROW(OLD.user_id,OLD.provider_id,OLD.service_id) IS NOT DISTINCT FROM
           ROW(NEW.user_id,NEW.provider_id,NEW.service_id) THEN RETURN NEW; END IF;
      END IF;
      SELECT array_agg(id ORDER BY id) INTO account_ids FROM users WHERE id=NEW.user_id
        OR id IN (SELECT user_id FROM providers WHERE id=NEW.provider_id)
        OR id IN (SELECT p.user_id FROM providers p JOIN consultants c ON c.provider_id=p.id WHERE c.id=NEW.service_id);
      PERFORM id FROM users WHERE id=ANY(account_ids) ORDER BY id FOR KEY SHARE;
      IF EXISTS (SELECT 1 FROM account_deletion_requests WHERE user_id=ANY(account_ids) AND status='completed') THEN
        RAISE EXCEPTION 'Closed accounts cannot receive new bookings';
      END IF;
      RETURN NEW;
    END $$;
    CREATE OR REPLACE FUNCTION protect_closed_account_identity() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE owner_id varchar;
    BEGIN
      IF TG_TABLE_NAME='users' THEN owner_id:=OLD.id;
      ELSIF TG_TABLE_NAME='providers' THEN owner_id:=OLD.user_id;
      ELSE SELECT user_id INTO owner_id FROM providers WHERE id=OLD.provider_id;
      END IF;
      IF EXISTS (SELECT 1 FROM account_deletion_requests WHERE user_id=owner_id AND status='completed') THEN
        RAISE EXCEPTION 'Closed account identity is retained for historical records and cannot be reactivated or edited';
      END IF;
      IF TG_OP='DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END $$;
    DO $$ DECLARE item text; BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='guard_closed_account_booking') THEN
        CREATE TRIGGER guard_closed_account_booking BEFORE INSERT OR UPDATE OF user_id,provider_id,service_id
          ON bookings FOR EACH ROW EXECUTE FUNCTION guard_closed_account_booking();
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='protect_closed_user_identity') THEN
        CREATE TRIGGER protect_closed_user_identity BEFORE UPDATE OR DELETE ON users
          FOR EACH ROW EXECUTE FUNCTION protect_closed_account_identity();
        CREATE TRIGGER protect_closed_provider_identity BEFORE UPDATE OR DELETE ON providers
          FOR EACH ROW EXECUTE FUNCTION protect_closed_account_identity();
        CREATE TRIGGER protect_closed_consultant_identity BEFORE UPDATE OR DELETE ON consultants
          FOR EACH ROW EXECUTE FUNCTION protect_closed_account_identity();
      END IF;
      FOREACH item IN ARRAY ARRAY['labs','provider_lab_tests','provider_modalities','hospitals','transport_services','emergency_teams'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='protect_closed_'||item) THEN
          EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION protect_closed_account_identity()',
            'protect_closed_'||item,item);
        END IF;
      END LOOP;
    END $$;
  `);
}

export function deletionCodeDigest(userId: string, code: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("Deletion verification is unavailable");
  return createHmac("sha256", secret).update(`account-deletion:${userId}:${code}`).digest("hex");
}

export async function sendDeletionEmail(email: string, code?: string) {
  if (!process.env.RESEND_API_KEY) throw new Error("Deletion email is unavailable");
  const result = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: "Perfusion <noreply@perfusionhealth.in>",
    to: email,
    subject: code ? "Confirm your Perfusion account-deletion request" : "Perfusion account closure",
    text: code
      ? `Your account-deletion verification code is ${code}. It expires in 10 minutes. Enter it only if you requested account deletion. Submitting a request does not immediately close your account. If you did not request this, ignore this email.`
      : "Your Perfusion account access has been closed and eligible login/contact information removed. Necessary consultation records, clinical documents, clinician identities and justified financial/audit records remain private under the retention review recorded by Perfusion. For records or privacy requests, contact mail@perfusionhealth.in.",
  });
  if (result.error) throw new Error("Deletion email could not be sent");
}

export async function issueDeletionCode(userId: string, email: string) {
  const code = String(randomInt(100000, 1_000_000));
  const result = await getPool().query(`
    INSERT INTO account_deletion_challenges(user_id,digest,expires_at)
    VALUES ($1,$2,now()+interval '10 minutes')
    ON CONFLICT (user_id) DO UPDATE SET digest=EXCLUDED.digest,
      expires_at=EXCLUDED.expires_at,attempts=0,sent_at=now()
    WHERE account_deletion_challenges.sent_at < now()-interval '60 seconds'
    RETURNING user_id
  `, [userId, deletionCodeDigest(userId, code)]);
  if (result.rowCount) {
    try { await sendDeletionEmail(email, code); }
    catch (error) {
      await getPool().query("DELETE FROM account_deletion_challenges WHERE user_id=$1 AND digest=$2", [userId, deletionCodeDigest(userId, code)]);
      throw error;
    }
  }
}

export async function completeAccountDeletion(
  requestId: string, adminId: string, retentionBasis: string, reviewDate: string,
) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const { rows: [request] } = await client.query(
      "SELECT * FROM account_deletion_requests WHERE id=$1 FOR UPDATE", [requestId],
    );
    if (!request) throw new Error("REQUEST_NOT_FOUND");
    if (request.status === "completed") {
      await client.query("COMMIT");
      return { alreadyCompleted: true, email: request.notification_email as string | null, requestId };
    }
    const { rows: [user] } = await client.query("SELECT * FROM users WHERE id=$1 FOR UPDATE", [request.user_id]);
    if (!user || !["provider", "care_seeker"].includes(user.role) || user.id === adminId) {
      throw new Error("ACCOUNT_NOT_ELIGIBLE");
    }
    // Same lifecycle authority as ordinary consultations; do not cancel/change bookings.
    const { rows: bookings } = await client.query(`
      SELECT b.appointment_slot AS "appointmentSlot",b.status,b.booking_type AS "bookingType"
      FROM bookings b WHERE b.user_id=$1
      OR b.provider_id IN (SELECT id FROM providers WHERE user_id=$1)
      OR b.service_id IN (SELECT c.id FROM consultants c JOIN providers p ON p.id=c.provider_id WHERE p.user_id=$1)
    `, [user.id]);
    if (bookings.some(b => b.bookingType === "consultation"
      ? !["completed", "cancelled"].includes(resolveConsultationLifecycle(b).status)
      : !["completed", "cancelled", "rejected", "report_ready"].includes(b.status))) {
      throw new Error("OUTSTANDING_CONSULTATIONS");
    }
    const liveCall = await client.query(`
      SELECT 1 FROM call_sessions WHERE (caller_id=$1 OR recipient_user_id=$1)
      AND (status='accepted' OR (status='ringing' AND expires_at>now())) LIMIT 1
    `, [user.id]);
    if (liveCall.rowCount) throw new Error("OUTSTANDING_CONSULTATIONS");
    // Retain professional identity at closure and keep original relational IDs usable.
    // Never serialize credentials/contact details into this protected archive.
    await client.query(`
      UPDATE account_deletion_requests SET retained_identity=jsonb_build_object(
        'account',jsonb_build_object('id',$2::text,'firstName',$3::text,'lastName',$4::text,
          'hospitalName',$5::text,'hospitalRegistrationNo',$6::text),
        'professionals',COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id',c.id,'name',c.name,'qualification',c.qualification,
          'registrationNumber',c.registration_number,'registeredOrganization',c.registered_organization,
          'affiliatedInstitution',c.affiliated_institution,'digitalSignatureUrl',c.digital_signature_url
        )) FROM consultants c JOIN providers p ON p.id=c.provider_id WHERE p.user_id=$2),'[]'::jsonb))
      WHERE id=$1
    `, [requestId, user.id, user.first_name, user.last_name, user.hospital_name, user.hospital_registration_no]);
    const encryptedAppleToken = user.apple_refresh_token as string | null | undefined;
    await client.query(`
      UPDATE users SET is_active=false,email=$2,password=NULL,google_id=NULL,apple_subject=NULL,
        apple_refresh_token=NULL,email_verified=false,verification_code=NULL,verification_code_expires_at=NULL,
        phone=NULL,call_ringing_installation_id=NULL,profile_image_url=NULL,updated_at=now()
      WHERE id=$1
    `, [user.id, `closed-${user.id}@account-deleted.invalid`]);
    await client.query("UPDATE providers SET is_active=false,phone=NULL,email=NULL WHERE user_id=$1", [user.id]);
    await client.query(`
      UPDATE consultants SET status='paused'
      WHERE provider_id IN (SELECT id FROM providers WHERE user_id=$1)
    `, [user.id]);
    await client.query(`
      UPDATE emergency_teams SET status='paused'
      WHERE provider_id IN (SELECT id FROM providers WHERE user_id=$1)
    `, [user.id]);
    // Other Provider roles share account closure, but not consultation expiry rules.
    // Retire only this closed account's offerings; retain catalog and clinical records.
    for (const table of ["labs", "provider_lab_tests", "provider_modalities", "hospitals", "transport_services"]) {
      await client.query(`UPDATE ${table} SET is_active=false WHERE provider_id IN (SELECT id FROM providers WHERE user_id=$1)`, [user.id]);
    }
    await client.query("DELETE FROM sessions WHERE sess->>'userId'=$1", [user.id]);
    await client.query("DELETE FROM mobile_push_tokens WHERE user_id=$1", [user.id]);
    await client.query("DELETE FROM push_subscriptions WHERE user_id=$1", [user.id]);
    await client.query(`
      UPDATE consultation_callback_devices SET is_active=false,archived_at=COALESCE(archived_at,now()),
        installation_id=NULL
      WHERE user_id=$1
    `, [user.id]);
    // Historical callback assignments are consultation records, not disposable login data.
    await client.query(`
      UPDATE consultation_callback_devices d SET staff_name=NULL,device_name='Removed device',
        phone_number=left('removed-'||replace(d.id,'-',''),25)
      WHERE d.user_id=$1 AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.callback_device_id=d.id)
    `, [user.id]);
    await client.query("DELETE FROM account_deletion_challenges WHERE user_id=$1", [user.id]);
    await client.query(`
      UPDATE account_deletion_requests SET status='completed',completed_at=now(),completed_by=$2,
        retention_basis=$3,retention_review_date=$4,processors_confirmed=true,
        notification_email=$5 WHERE id=$1
    `, [requestId, adminId, retentionBasis, reviewDate, user.email]);
    await client.query("COMMIT");
    if (encryptedAppleToken) {
      await revokeAppleToken(encryptedAppleToken).catch(() => false);
    }
    return { email: user.email as string, alreadyCompleted: false, requestId };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
