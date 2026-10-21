import { createClient } from "@supabase/supabase-js";
import path from "path";
import ws from "ws";

const BUCKET = "perfusion-uploads";
const CASE_FILE_BUCKET = "perfusion-case-files";

function getClient() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables are not set");
  }
  return createClient(supabaseUrl, supabaseKey, {
    realtime: {
      transport: ws as any,
    },
  });
}

export async function uploadFile(
  buffer: Buffer,
  originalName: string,
  folder: string,
  mimeType: string
): Promise<string> {
  const client = getClient();
  const ext = path.extname(originalName);
  const uniqueName = `${folder}/${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;

  const { error } = await client.storage
    .from(BUCKET)
    .upload(uniqueName, buffer, {
      contentType: mimeType,
      upsert: false,
    });

  if (error) throw new Error(`Supabase upload failed: ${error.message}`);

  const { data } = client.storage.from(BUCKET).getPublicUrl(uniqueName);
  return data.publicUrl;
}

export async function deletePublicFile(publicUrl: string): Promise<void> {
  const client = getClient();
  const prefix = `${process.env.SUPABASE_URL?.replace(/\/+$/, "")}/storage/v1/object/public/${BUCKET}/`;
  if (!publicUrl.startsWith(prefix)) throw new Error("Not a managed public file");
  const objectPath = decodeURIComponent(publicUrl.slice(prefix.length));
  if (!objectPath.startsWith("provider-profile/")) throw new Error("Not a profile file");
  const { error } = await client.storage.from(BUCKET).remove([objectPath]);
  if (error) throw error;
}

export function isSupabaseUrl(url: string): boolean {
  return url.startsWith("https://") && url.includes("supabase");
}

async function ensureCaseFileBucket(client: ReturnType<typeof getClient>) {
  const { data, error } = await client.storage.getBucket(CASE_FILE_BUCKET);
  if (data) {
    if (data.public) throw new Error(`Private Case File bucket ${CASE_FILE_BUCKET} is configured as public`);
    return;
  }
  if (error && !/not found|does not exist/i.test(error.message)) {
    throw new Error(`Unable to inspect private Case File bucket: ${error.message}`);
  }
  const created = await client.storage.createBucket(CASE_FILE_BUCKET, { public: false });
  if (created.error && !/already exists/i.test(created.error.message)) {
    throw new Error(`Unable to create private Case File bucket: ${created.error.message}`);
  }
}

export async function uploadPrivateCaseFile(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
  idempotencyId?: string,
): Promise<string> {
  const client = getClient();
  await ensureCaseFileBucket(client);
  const ext = path.extname(originalName);
  if (idempotencyId && !/^[a-zA-Z0-9_-]{1,128}$/.test(idempotencyId)) {
    throw new Error("Invalid Case File upload identifier");
  }
  const objectPath = idempotencyId
    ? `attachments/${idempotencyId}${ext}`
    : `attachments/${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
  const { error } = await client.storage.from(CASE_FILE_BUCKET).upload(objectPath, buffer, {
    contentType: mimeType,
    upsert: Boolean(idempotencyId),
  });
  if (error) throw new Error(`Private Case File upload failed: ${error.message}`);
  return objectPath;
}

export async function downloadPrivateCaseFile(objectPath: string): Promise<Blob> {
  const client = getClient();
  await ensureCaseFileBucket(client);
  const { data, error } = await client.storage.from(CASE_FILE_BUCKET).download(objectPath);
  if (error || !data) throw new Error(`Private Case File download failed: ${error?.message || "empty response"}`);
  return data;
}

export async function createPrivateCaseFileSignedUrl(
  objectPath: string,
  expiresInSeconds = 300,
  downloadName?: string,
): Promise<string> {
  const client = getClient();
  await ensureCaseFileBucket(client);
  const { data, error } = await client.storage
    .from(CASE_FILE_BUCKET)
    .createSignedUrl(objectPath, expiresInSeconds, downloadName ? { download: downloadName } : undefined);
  if (error || !data?.signedUrl) {
    throw new Error(`Private Case File download link failed: ${error?.message || "empty signed URL"}`);
  }
  return data.signedUrl;
}

export async function deletePrivateCaseFile(objectPath: string): Promise<void> {
  const client = getClient();
  await ensureCaseFileBucket(client);
  const { error } = await client.storage.from(CASE_FILE_BUCKET).remove([objectPath]);
  if (error) throw new Error(`Private Case File cleanup failed: ${error.message}`);
}

function legacyCaseFileObjectPath(publicUrl: string): string {
  const configuredUrl = process.env.SUPABASE_URL;
  if (!configuredUrl) throw new Error("Supabase storage is not configured");
  let expectedOrigin: string;
  let parsed: URL;
  try {
    expectedOrigin = new URL(configuredUrl).origin;
    parsed = new URL(publicUrl);
  } catch {
    throw new Error("Unsupported legacy attachment URL");
  }
  const prefix = `/storage/v1/object/public/${BUCKET}/`;
  if (parsed.origin !== expectedOrigin || !parsed.pathname.startsWith(prefix) || parsed.search || parsed.hash) {
    throw new Error("Unsupported legacy attachment URL");
  }
  let objectPath: string;
  try {
    objectPath = decodeURIComponent(parsed.pathname.slice(prefix.length));
  } catch {
    throw new Error("Unsupported legacy attachment path");
  }
  if (!objectPath || objectPath.includes("..") || objectPath.startsWith("/")) {
    throw new Error("Unsupported legacy attachment path");
  }
  return objectPath;
}

export async function createLegacyCaseFileSignedUrl(
  publicUrl: string,
  downloadName?: string,
): Promise<string> {
  // Only a stored, participant-authorized reference may reach this helper.
  // Signing does not change bucket privacy or revoke existing public links.
  const objectPath = legacyCaseFileObjectPath(publicUrl);
  const client = getClient();
  const { data, error } = await client.storage.from(BUCKET).createSignedUrl(
    objectPath, 300, downloadName ? { download: downloadName } : undefined,
  );
  if (error || !data?.signedUrl) {
    throw new Error("Legacy Case File signed download link failed");
  }
  return data.signedUrl;
}

export async function downloadLegacyCaseFile(publicUrl: string): Promise<Blob> {
  const objectPath = legacyCaseFileObjectPath(publicUrl);
  const client = getClient();
  const { data, error } = await client.storage.from(BUCKET).download(objectPath);
  if (error || !data) throw new Error(`Legacy Case File download failed: ${error?.message || "empty response"}`);
  if (data.size > 25 * 1024 * 1024) throw new Error("Legacy attachment exceeds download limit");
  return data;
}
