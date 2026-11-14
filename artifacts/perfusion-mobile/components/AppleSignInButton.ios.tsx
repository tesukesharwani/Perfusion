import { useEffect, useState } from "react";
import { View } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { getGetAppleAvailabilityQueryKey, useGetAppleAvailability } from "@workspace/api-client-react";
import type { AppleSignInButtonProps } from "./AppleSignInButton";

export function AppleSignInButton({ disabled, onPress }: AppleSignInButtonProps) {
  const [available, setAvailable] = useState(false);
  const { data } = useGetAppleAvailability({ query: {
    queryKey: getGetAppleAvailabilityQueryKey(), retry: false, staleTime: 60_000,
  } });
  useEffect(() => {
    let mounted = true;
    AppleAuthentication.isAvailableAsync().then(value => {
      if (mounted) setAvailable(value);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  if (!available || !data?.ios) return null;
  return (
    <View pointerEvents={disabled ? "none" : "auto"} accessibilityState={{ disabled }}
      style={{ opacity: disabled ? 0.5 : 1, marginBottom: 12 }}>
      <AppleAuthentication.AppleAuthenticationButton
        buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
        buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
        cornerRadius={8}
        style={{ width: "100%", height: 48 }}
        onPress={() => { if (!disabled) onPress(); }}
        testID="apple-login-button"
      />
    </View>
  );
}
