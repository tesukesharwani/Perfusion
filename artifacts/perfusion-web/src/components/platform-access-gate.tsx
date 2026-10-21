import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { unsubscribeFromPush } from "@/lib/push-subscription";
import { ArrowUpRight } from "lucide-react";
import "./platform-access.css";

type PlatformAccess = {
  gateEnabled: boolean;
  configured: boolean;
  googlePlayUrl: string | null;
  appStoreUrl: string | null;
  appStoreId: string | null;
  appLinkBaseUrl: string;
  registrationMessage: string;
};

const base = import.meta.env.BASE_URL || "/";

function appOpenUrl(config: PlatformAccess, path: string) {
  const root = config.appLinkBaseUrl || `${window.location.origin}/open-app`;
  const target = new URL(root, window.location.origin);
  const caseMatch = path.match(/^\/case-file\/([^/]+)$/);
  if (caseMatch) {
    try {
      const bookingId = decodeURIComponent(caseMatch[1]);
      if (bookingId && /^[A-Za-z0-9_-]+$/.test(bookingId)) {
        target.pathname = `${target.pathname.replace(/\/$/, "")}/case-file`;
        target.searchParams.set("bookingId", bookingId);
        return target.toString();
      }
    } catch { /* malformed/unknown paths open the dashboard */ }
  }
  target.pathname = `${target.pathname.replace(/\/$/, "")}/dashboard`;
  target.search = "";
  return target.toString();
}

export function PlatformAccessGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [path] = useLocation();
  const [config, setConfig] = useState<PlatformAccess | null>(null);
  const [touch, setTouch] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(pointer: coarse) and (hover: none)").matches,
  );

  useEffect(() => {
    const media = window.matchMedia("(pointer: coarse) and (hover: none)");
    const update = () => setTouch(media.matches);
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`${base.replace(/\/$/, "")}/api/platform-access`, { credentials: "include" })
      .then((response) => response.ok ? response.json() : null)
      .then((value) => { if (active && value) setConfig(value); })
      .catch(() => { if (active) setConfig(null); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if ((touch && user?.role !== "admin") || user?.role === "care_seeker") void unsubscribeFromPush();
  }, [touch, user?.role]);

  useEffect(() => {
    if (!config?.appStoreId) return;
    let tag = document.querySelector<HTMLMetaElement>('meta[name="apple-itunes-app"]');
    const existed = !!tag;
    const previousContent = tag?.content;
    if (!tag) { tag = document.createElement("meta"); tag.name = "apple-itunes-app"; document.head.appendChild(tag); }
    tag.content = `app-id=${config.appStoreId}`;
    return () => {
      if (!tag) return;
      if (existed) tag.content = previousContent || "";
      else tag.remove();
    };
  }, [config?.appStoreId]);

  const marketing = path === "/" || ["/home", "/consultants", "/lab-tests"].includes(path);
  const exempt = marketing || path === "/privacy-policy" || path === "/account-deletion" || path.startsWith("/verify/") || path === "/verify-email" ||
    path.startsWith("/password-reset") || path.startsWith("/forgot-password") ||
    path.startsWith("/reset-password") || path.startsWith("/recover") ||
    path.startsWith("/email-verification");
  const adminLogin = path === "/admin/login" && !user;
  const shouldGate = !!config?.gateEnabled && !!config.configured && touch && !exempt &&
    user?.role !== "admin" && !adminLogin;
  if (!shouldGate) return <>{children}</>;

  const openInApp = appOpenUrl(config!, path);
  return (
    <main className="perf-open-app-gate min-h-[100dvh] bg-[#FDF6F1] px-6 py-12 text-[#2E2220]">
      <div className="perf-open-app-content mx-auto flex min-h-[calc(100dvh-6rem)] w-full max-w-xl flex-col items-center justify-center text-center">
        <img
          src={`${base.replace(/\/$/, "")}/brand/perfusion-logo-full-color.png`}
          alt="Perfusion"
          className="perf-open-app-logo mb-12 h-auto w-[min(300px,78vw)] object-contain"
        />
        <div className="perf-open-app-middle">
          <div className="perf-open-app-icon mb-6 grid h-16 w-16 place-items-center rounded-2xl bg-[#FDE6E0] text-[#C94B33]">
            <img
              src={`${base.replace(/\/$/, "")}/brand/perfusion-app-icon.png`}
              alt=""
              aria-hidden="true"
            />
          </div>
          <h1 className="perf-open-app-title font-display text-3xl font-bold tracking-tight sm:text-4xl">Open in the Perfusion app</h1>
          <p className="perf-open-app-lead mt-4 max-w-md text-base leading-7 text-[#8C7A75]">Calls, case files and alerts work best in the Perfusion app.</p>
          <div className="perf-open-app-actions">
            <a href={openInApp} className="perf-open-app-primary mt-8 inline-flex h-12 w-full max-w-sm items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F0654A] to-[#7A2E4D] px-6 font-bold text-white shadow-[0_8px_20px_-8px_rgba(0,0,0,.35)] transition-transform hover:-translate-y-0.5">
              Open in app <ArrowUpRight className="h-4 w-4" />
            </a>
            <div className="perf-open-app-stores mt-4 grid w-full max-w-sm gap-3 sm:grid-cols-2">
              {config.googlePlayUrl && <a href={config.googlePlayUrl} className="rounded-full border border-[#F0E8E2] bg-white px-5 py-3 text-sm font-semibold hover:bg-[#FFFAF7]">Google Play</a>}
              {config.appStoreUrl && <a href={config.appStoreUrl} className="rounded-full border border-[#F0E8E2] bg-white px-5 py-3 text-sm font-semibold hover:bg-[#FFFAF7]">App Store</a>}
            </div>
          </div>
          {config.registrationMessage && <p className="perf-open-app-note mt-7 max-w-sm text-xs leading-5 text-[#8C7A75]">{config.registrationMessage}</p>}
        </div>
        <Link href="/admin/login" className="mt-10 text-xs font-semibold text-[#7A2E4D] underline underline-offset-4">Administrator? Sign in here</Link>
      </div>
    </main>
  );
}
