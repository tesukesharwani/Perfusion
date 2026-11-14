// Android and browser previews never import the native Apple SDK.
export async function requestAppleCredential(_nonce: string, _state: string): Promise<{
  identityToken: string; authorizationCode: string; firstName?: string; lastName?: string;
} | null> {
  throw new Error("Apple sign-in is available in the iOS app only.");
}
