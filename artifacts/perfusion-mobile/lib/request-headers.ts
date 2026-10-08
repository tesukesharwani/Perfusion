import { Platform } from "react-native";

export function mobileRequestHeaders(source?: HeadersInit, cookie?: string | null) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-Mobile-Client": "1",
    "X-Client-Type": Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web",
  });
  new Headers(source).forEach((value, key) => headers.set(key, value));
  if (cookie) headers.set("Cookie", cookie);
  return headers;
}