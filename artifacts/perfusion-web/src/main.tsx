import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const nativeFetch = window.fetch.bind(window);
const touchDevice = window.matchMedia("(pointer: coarse) and (hover: none)").matches;
const instanceKey = "perfusion-web-client-instance";
let clientInstanceId = "";
try {
  clientInstanceId = sessionStorage.getItem(instanceKey) || "";
  if (!clientInstanceId) {
    clientInstanceId = crypto.randomUUID();
    sessionStorage.setItem(instanceKey, clientInstanceId);
  }
} catch {
  clientInstanceId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  let sameOriginApi = false;
  try {
    const parsed = new URL(url, window.location.href);
    sameOriginApi = parsed.origin === window.location.origin && /^\/api(?:\/|$)/.test(parsed.pathname);
  } catch { /* malformed or non-URL input */ }
  if (!sameOriginApi) return nativeFetch(input, init);
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  headers.set("X-Client-Type", "web");
  headers.set("X-Touch-Device", touchDevice ? "1" : "0");
  headers.set("X-Client-Instance-Id", clientInstanceId);
  return nativeFetch(input, { ...init, headers });
}) as typeof window.fetch;

createRoot(document.getElementById("root")!).render(<App />);
