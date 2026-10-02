type Participant = {
  userId: string;
  videoStream?: { getVideoTracks(): Array<{ readyState: string }> };
};

/** The main stage must never fall back to the local camera. */
export function selectRemoteParticipant<T extends Participant>(
  remoteParticipants: T[],
  localUserId?: string,
): T | null {
  return remoteParticipants.find((participant) => participant.userId !== localUserId) ?? null;
}

export function hasLiveRemoteVideo<T extends Participant>(
  remoteParticipants: T[],
  localUserId?: string,
): boolean {
  return remoteParticipants.some((participant) =>
    participant.userId !== localUserId &&
    participant.videoStream?.getVideoTracks().some((track) => track.readyState === "live"),
  );
}