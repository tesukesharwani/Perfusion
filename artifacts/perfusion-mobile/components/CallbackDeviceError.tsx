import React from "react";
import { Text } from "react-native";

import { openSupportDialer } from "@/lib/support-call";

const ACCOUNT_CONFLICT = "This installation is linked to another Seeker account. Sign in to that account and unlink it first, or contact support.";
const SUPPORT_PHRASE = "contact support";

/** Preserve the server message and inherited text styling; only the known phrase is interactive. */
export function CallbackDeviceError({ message, color }: { message: string; color: string }) {
  return (
    <Text style={{ color }} accessibilityRole="alert">
      {message === ACCOUNT_CONFLICT ? (
        <>
          {message.slice(0, message.indexOf(SUPPORT_PHRASE))}
          <Text
            accessibilityRole="link"
            accessibilityHint="Opens your phone app."
            onPress={() => void openSupportDialer()}
            testID="callback-contact-support-link"
          >{SUPPORT_PHRASE}</Text>
          {"."}
        </>
      ) : message}
    </Text>
  );
}
