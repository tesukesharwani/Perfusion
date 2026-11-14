import * as AppleAuthentication from "expo-apple-authentication";

export async function requestAppleCredential(nonce: string, state: string) {
  if (!await AppleAuthentication.isAvailableAsync()) throw new Error("Apple sign-in is unavailable on this device.");
  try {
    const credential = await AppleAuthentication.signInAsync({
      nonce, state,
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
    if (credential.state !== state || !credential.identityToken || !credential.authorizationCode) {
      throw new Error("Apple sign-in did not return a valid authorization.");
    }
    return {
      identityToken: credential.identityToken, authorizationCode: credential.authorizationCode,
      firstName: credential.fullName?.givenName ?? undefined,
      lastName: credential.fullName?.familyName ?? undefined,
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ERR_REQUEST_CANCELED") return null;
    throw error;
  }
}
