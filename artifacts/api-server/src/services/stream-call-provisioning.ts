type CallMembers = {
  data: { created_by_id: string; members: { user_id: string }[] };
};

interface StreamCallClient {
  upsertUsers(users: { id: string }[]): Promise<unknown>;
  video: {
    call(type: string, id: string): {
      getOrCreate(request: CallMembers): Promise<unknown>;
    };
  };
}

export class StreamCallProvisioningError extends Error {
  constructor(
    readonly stage: "participants" | "call",
    readonly cause: unknown,
  ) {
    super(`Stream ${stage} provisioning failed`);
    this.name = "StreamCallProvisioningError";
  }
}

/**
 * Referencing a member does not reliably provision that member in Stream.
 * Provision both identities before call creation, independent of who has ever
 * connected a mobile/web SDK. Send IDs only, never patient/profile information.
 */
export async function provisionStreamCall(
  client: StreamCallClient,
  callId: string,
  callerId: string,
  recipientId: string,
  onStage?: (stage: "participants_ready" | "call_created") => void,
): Promise<void> {
  if (!callId.trim() || !callerId.trim() || !recipientId.trim() || callerId === recipientId) {
    throw new Error("A call requires a call ID and two distinct participant IDs");
  }
  try {
    await client.upsertUsers([{ id: callerId }, { id: recipientId }]);
  } catch (error) {
    throw new StreamCallProvisioningError("participants", error);
  }
  onStage?.("participants_ready");
  try {
    await client.video.call("default", callId).getOrCreate({
      data: {
        created_by_id: callerId,
        members: [{ user_id: callerId }, { user_id: recipientId }],
      },
    });
  } catch (error) {
    throw new StreamCallProvisioningError("call", error);
  }
  onStage?.("call_created");
}