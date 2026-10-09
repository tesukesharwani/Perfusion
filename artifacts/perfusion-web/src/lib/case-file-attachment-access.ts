import type { GetCaseFileAttachmentSignedUrl200 } from "@workspace/api-client-react";

export async function getWebCaseFileAttachmentAccess(
  bookingId: string,
  attachmentId: string,
  disposition: "inline" | "attachment",
  signal?: AbortSignal,
): Promise<GetCaseFileAttachmentSignedUrl200> {
  const endpoint = `/api/bookings/${encodeURIComponent(bookingId)}/case-file/attachments/${encodeURIComponent(attachmentId)}/signed-url`;
  const response = await fetch(`${endpoint}?client=web&disposition=${disposition}`, {
    credentials: "include", cache: "no-store", signal,
  });
  if (!response.ok) throw new Error("Could not open this file.");
  const result: GetCaseFileAttachmentSignedUrl200 = await response.json();
  if (!result.url) throw new Error("The secure download link was not returned.");
  return result;
}
