import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { cssVariables } from "@workspace/perfusion-tokens";
import { useQuery } from "@tanstack/react-query";
import { ThemeToggle } from "@/components/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MissedCallsMenu } from "@/components/missed-calls-menu";
import { PortalNotificationsMenu } from "@/components/portal-notifications-menu";
import {
  LayoutDashboard, ClipboardList, Settings, IndianRupee, LogOut, User, Phone,
} from "lucide-react";
import "../perfusion-web.css";
import "../clinical-portal.css";

const assetUrl = (file: string) => `${import.meta.env.BASE_URL}brand/${file}`;

function getMenuItems(providerType: string | null | undefined) {
  if (providerType === "consultant") {
    return [
      { title: "Dashboard", url: "/provider", icon: LayoutDashboard },
      { title: "Consultations", url: "/provider/bookings", icon: ClipboardList },
      { title: "Billing", url: "/provider/billing", icon: IndianRupee },
      { title: "Profile", url: "/provider/profile", icon: User },
    ];
  }
  const items = [
    { title: "Dashboard", url: "/provider", icon: LayoutDashboard },
    { title: "Bookings", url: "/provider/bookings", icon: ClipboardList },
  ];
  if (!["consultant", "teleradiology"].includes(providerType ?? "")) items.push({ title: "Services", url: "/provider/services", icon: Settings });
  items.push({ title: "Billing", url: "/provider/billing", icon: IndianRupee });
  items.push({ title: "My Profile", url: "/provider/profile", icon: User });
  return items;
}

export default function ProviderLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isAuthenticated, logout } = useAuth();
  const [location, navigate] = useLocation();
  const { data: provider } = useQuery<any>({
    queryKey: ["/api/providers/me"],
    enabled: isAuthenticated && !isLoading,
    retry: false,
  });
  const clinicalPortal = provider?.type === "consultant";

  useEffect(() => {
    if (!isLoading && !isAuthenticated) window.location.href = "/login";
  }, [isLoading, isAuthenticated]);
  useEffect(() => {
    document.documentElement.classList.toggle("perf-dashboard-light", location === "/provider" && !clinicalPortal);
    document.documentElement.classList.toggle("perf-clinical-light", clinicalPortal);
    Object.entries(cssVariables).forEach(([key, value]) => document.documentElement.style.setProperty(key, value));
    return () => {
      document.documentElement.classList.remove("perf-dashboard-light");
      document.documentElement.classList.remove("perf-clinical-light");
      Object.keys(cssVariables).forEach((key) => document.documentElement.style.removeProperty(key));
    };
  }, [location, clinicalPortal]);
  useEffect(() => {
    if (!clinicalPortal) return;
    const root = document.documentElement;
    const savedTheme = localStorage.getItem("perfusion-theme");
    const restoreDarkTheme = savedTheme === "dark" ||
      (savedTheme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const enforceLight = () => {
      if (root.classList.contains("dark")) root.classList.remove("dark");
    };
    enforceLight();
    const observer = new MutationObserver(enforceLight);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      root.classList.toggle("dark", restoreDarkTheme);
    };
  }, [clinicalPortal]);
  useEffect(() => {
    if (provider?.type && ["consultant", "teleradiology"].includes(provider.type) && location.startsWith("/provider/services")) navigate("/provider");
  }, [provider?.type, location, navigate]);

  if (isLoading) return <div className="flex min-h-[100dvh] items-center justify-center"><div className="space-y-4 text-center"><Skeleton className="mx-auto h-12 w-12 rounded-full" /><Skeleton className="h-4 w-32" /></div></div>;
  if (!isAuthenticated) return null;

  const initials = user?.firstName && user?.lastName ? `${user.firstName[0]}${user.lastName[0]}` : user?.email?.[0]?.toUpperCase() || "P";
  const menuItems = getMenuItems(provider?.type);
  const active = (url: string) => url === "/provider" ? location === "/provider" : location.startsWith(url);
  const profile = (
    <Link href="/provider/profile" className="perf-profile" data-testid="link-provider-profile">
      <Avatar className="perf-avatar"><AvatarImage src={user?.profileImageUrl || undefined} /><AvatarFallback className="perf-avatar">{initials}</AvatarFallback></Avatar>
      <span className="perf-profile-copy">
        <span className="perf-profile-name block">{user?.firstName || user?.email || "Provider"}</span>
        <span className="perf-profile-role block">Provider · My profile</span>
      </span>
    </Link>
  );

  return (
    <div className={`perf-shell${clinicalPortal ? " perf-clinical" : ""}`} style={cssVariables as React.CSSProperties}>
      <div className="perf-layout">
        <aside className="perf-sidebar" aria-label="Primary navigation">
          <Link href="/provider" className="perf-brand" aria-label="Perfusion dashboard">
            <img className="perf-logo-word" src={assetUrl("perfusion-logo-full-color.png")} alt="Perfusion" />
            <img className="perf-logo-mark" src={assetUrl("perfusion-app-icon.png")} alt="" />
          </Link>
          <nav className="perf-nav">
            {menuItems.map((item) => (
              <Link key={item.title} href={item.url} className="perf-nav-link" aria-current={active(item.url) ? "page" : undefined} data-label={item.title} data-testid={`provider-nav-${item.title.toLowerCase().replace(" ", "-")}`}>
                <item.icon aria-hidden="true" /><span>{item.title}</span>
              </Link>
            ))}
          </nav>
          {profile}
        </aside>
        <div className="perf-main">
          <header className="perf-topbar">
            <div className="perf-page-title">{menuItems.find((item) => active(item.url))?.title || "Perfusion"}</div>
            <Link href="/provider" className="perf-mobile-brand" aria-label="Perfusion dashboard">
              <img src={assetUrl("perfusion-app-icon.png")} alt="" /><span>Perfusion</span>
            </Link>
            <div className="perf-top-actions">
              {clinicalPortal ? <PortalNotificationsMenu /> : <MissedCallsMenu />}
              <a href="tel:6268564602" className="perf-icon-link perf-support-link" title="Customer care 62685 64602" aria-label="Contact customer care" data-testid="link-provider-customer-care"><Phone /><span>62685 64602</span></a>
              {!clinicalPortal && <ThemeToggle />}
              {!clinicalPortal && <button type="button" className="perf-logout" onClick={() => logout()} data-testid="button-provider-logout"><LogOut className="mr-2 h-4 w-4" /><span>Logout</span></button>}
            </div>
          </header>
          <main className={`perf-content${location === "/provider" ? " perf-dashboard" : ""}`}>{children}</main>
        </div>
      </div>
      <nav className="perf-mobile-nav" aria-label="Primary navigation">
        {menuItems.map((item) => (
          <Link key={item.title} href={item.url} aria-current={active(item.url) ? "page" : undefined} data-testid={`provider-mobile-nav-${item.title.toLowerCase().replace(" ", "-")}`}>
            <item.icon aria-hidden="true" /><span>{item.title}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
