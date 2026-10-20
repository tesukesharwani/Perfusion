type MessageBody = {
  kind: string;
  body?: string | null;
};

type MessagePresentation = {
  isAdvisoryReference: boolean;
  advisoryId: string | null;
  body: string | null;
};

/** Interpret advisory metadata only; ordinary chat text must remain verbatim. */
export function getCaseFileMessagePresentation(message: MessageBody): MessagePresentation {
  const isAdvisoryReference = [
    "clinical_advisory_reference",
    "clinical_advisory",
    "advisory",
  ].includes(message.kind);
  if (!isAdvisoryReference) {
    return { isAdvisoryReference: false, advisoryId: null, body: message.body ?? null };
  }

  try {
    const value: unknown = JSON.parse(message.body || "{}");
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const reference = value as { advisoryId?: unknown; narrative?: unknown };
      return {
        isAdvisoryReference: true,
        advisoryId: typeof reference.advisoryId === "string" && reference.advisoryId.trim()
          ? reference.advisoryId.trim() : null,
        body: typeof reference.narrative === "string" && reference.narrative.trim()
          ? reference.narrative : null,
      };
    }
  } catch {
    // Never fall back to rendering internal or malformed advisory metadata.
  }
  return { isAdvisoryReference: true, advisoryId: null, body: null };
}
