import { Linking } from "react-native";

import { AppAlert } from "@/components/AppAlert";

export async function openSupportDialer() {
  try {
    await Linking.openURL("tel:9244893295");
  } catch {
    AppAlert.alert(
      "Unable to open link",
      "Your device couldn't open the phone app.",
    );
  }
}
