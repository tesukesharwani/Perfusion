import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { cssVariables } from "@workspace/perfusion-tokens";
import { ThemeToggle } from "@/components/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getListCallbackDeviceRemindersQueryKey, useListCallbackDeviceReminders } from "@workspace/api-client-react";
import { getGetPatientRegistryContextQueryKey, useGetPatientRegistryContext } from "@workspace/api-client-react";
import { MissedCallsMenu } from "@/components/missed-calls-menu";
import { PortalNotificationsMenu } from "@/components/portal-notifications-menu";
import {
  Home, FlaskConical, Stethoscope, ScanLine, ClipboardList, IndianRupee,
  LogOut, User, Phone, Bell, Users,
} from "lucide-react";
import "./seeker-theme.css";
import "../perfusion-web.css";
import "../clinical-portal.css";

const assetUrl = (file: string) => `${import.meta.env.BASE_URL}brand/${file}`;

export default function UserLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isAuthenticated, logout } = useAuth();
  const [location] = useLocation();
  const clinicalRoute = location === "/user" ||
    location === "/user/orders" ||
    location === "/user/consultation" ||
    location.startsWith("/user/consultation/") ||
    location === "/user/billing" ||
    location === "/user/profile";
  const clinicalPortal = user?.role === "care_seeker" && clinicalRoute;
  const { data: callbackReminders = [], isError: callbackRemindersError } = useListCallbackDeviceReminders({
    query: {
      queryKey: [...getListCallbackDeviceRemindersQueryKey(), user?.id],
      enabled: user?.role === "care_seeker" && !clinicalPortal,
      refetchInterval: 60000,
      refetchOnWindowFocus: true,
      staleTime: 15000,
    },
  });
  const registryContext = useGetPatientRegistryContext(undefined, {
    query: {
      enabled: user?.role === "care_seeker" && !!user?.id,
      queryKey: getGetPatientRegistryContextQueryKey({ hospitalAccountId: user?.id }),
      staleTime: 20_000,
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
    },
  });
  const legacyMenuItems = [
    { title: "Dashboard", url: "/user", icon: Home },
    { title: "Consultation", url: "/user/consultation", icon: Stethoscope },
    ...(user?.role === "care_seeker" && registryContext.data?.enabled ? [{ title: "Patients", url: "/patients", icon: Users }] : []),
    { title: "Labs", url: "/user/labs", icon: FlaskConical },
    { title: "Teleradiology", url: "/user/teleradiology", icon: ScanLine },
    { title: "My Orders", url: "/user/orders", icon: ClipboardList },
    { title: "Billing", url: "/user/billing", icon: IndianRupee },
    { title: "My Profile", url: "/user/profile", icon: User },
  ];
  const menuItems = clinicalPortal
    ? [
        { title: "Dashboard", url: "/user", icon: Home },
        { title: "Consultations", url: "/user/orders", icon: Stethoscope },
        { title: "Billing", url: "/user/billing", icon: IndianRupee },
        { title: "Profile", url: "/user/profile", icon: User },
      ]
    : legacyMenuItems;

  useEffect(() => {
    if (!isLoading && !isAuthenticated) window.location.href = "/login";
  }, [isLoading, isAuthenticated]);
  useEffect(() => {
    document.documentElement.classList.toggle("perf-dashboard-light", location === "/user" && !clinicalPortal);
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
    const enforceLight = () => root.classList.remove("dark");
    enforceLight();
    const observer = new MutationObserver(enforceLight);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      root.classList.toggle("dark", restoreDarkTheme);
    };
  }, [clinicalPortal]);

  if (isLoading) {
    return <div className="flex min-h-[100dvh] items-center justify-center"><div className="space-y-4 text-center"><Skeleton className="mx-auto h-12 w-12 rounded-full" /><Skeleton className="h-4 w-32" /></div></div>;
  }
  if (!isAuthenticated) return null;

  const userInitials = user?.firstName && user?.lastName
    ? `${user.firstName[0]}${user.lastName[0]}`
    : user?.email?.[0]?.toUpperCase() || "U";
  const active = (url: string) => {
    if (url === "/user") return location === "/user";
    if (clinicalPortal && url === "/user/orders") {
      return location.startsWith("/user/orders") || location.startsWith("/user/consultation");
    }
    return location.startsWith(url);
  };
  const logo = assetUrl("perfusion-logo-full-color.png");
  const profile = (
    <Link href="/user/profile" className="perf-profile" data-testid="link-profile">
      <Avatar className="perf-avatar">
        <AvatarImage src={user?.profileImageUrl || undefined} />
        <AvatarFallback className="perf-avatar">{userInitials}</AvatarFallback>
      </Avatar>
      <span className="perf-profile-copy">
        <span className="perf-profile-name block">{user?.firstName || user?.email || "User"}</span>
        <span className="perf-profile-role block">Care seeker · My profile</span>
      </span>
    </Link>
  );

  return (
    <div className={`perf-shell seeker-theme${clinicalPortal ? " perf-clinical" : ""}`} style={cssVariables as React.CSSProperties}>
      <div className="perf-layout">
        <aside className="perf-sidebar" aria-label="Primary navigation">
          <Link href="/user" className="perf-brand" aria-label="Perfusion dashboard">
            <img className="perf-logo-word" src={logo} alt="Perfusion" />
            <img className="perf-logo-mark" src={assetUrl("perfusion-app-icon.png")} alt="" />
          </Link>
          <nav className="perf-nav">
            {menuItems.map((item) => (
              <Link key={item.title} href={item.url} className="perf-nav-link" aria-current={active(item.url) ? "page" : undefined} data-label={item.title} data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, "-")}`}>
                <item.icon aria-hidden="true" /><span>{item.title}</span>
              </Link>
            ))}
          </nav>
          {profile}
        </aside>
        <div className="perf-main">
          <header className="perf-topbar">
            <div className="perf-page-title">{menuItems.find((item) => active(item.url))?.title || (clinicalPortal && location.startsWith("/user/consultation") ? "Consultations" : "Perfusion")}</div>
            <Link href="/user" className="perf-mobile-brand" aria-label="Perfusion dashboard">
              <img src={assetUrl("perfusion-app-icon.png")} alt="" /><span>Perfusion</span>
            </Link>
            <div className="perf-top-actions">
              {clinicalPortal ? <PortalNotificationsMenu /> : <MissedCallsMenu />}
              {user?.role === "care_seeker" && !clinicalPortal && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className="perf-header-action" aria-label="Call-back reminders" data-testid="button-callback-reminders">
                      <Bell className="h-4 w-4" />
                      {callbackReminders.length > 0 && <span className="perf-badge" data-testid="badge-callback-reminders">{callbackReminders.length > 9 ? "9+" : callbackReminders.length}</span>}
                    </button>
                  </DropdownMenuTrigger>
                   <DropdownMenuContent align="end" className="w-80 perf-shell-popup">
                    <DropdownMenuLabel>Call-back reminders</DropdownMenuLabel><DropdownMenuSeparator />
                    {callbackRemindersError ? (
                      <div role="alert" className="px-2 py-4 text-sm text-destructive">Could not load callback reminders. Please try again shortly.</div>
                    ) : callbackReminders.length ? callbackReminders.map((reminder) => (
                      <DropdownMenuItem key={reminder.bookingId} asChild>
                        <Link href={`/case-file/${encodeURIComponent(reminder.bookingId)}`} className="flex cursor-pointer flex-col items-start gap-1 py-2">
                          <span className="font-medium">{reminder.patientName} · {reminder.deviceName || "Device confirmation"}</span>
                          <span className="text-xs text-muted-foreground">{reminder.dueAt ? `Confirmation due ${new Date(reminder.dueAt).toLocaleDateString()}` : "Device confirmation due"} · Open Case File</span>
                        </Link>
                      </DropdownMenuItem>
                    )) : <div className="px-2 py-4 text-sm text-muted-foreground">No callback reminders.</div>}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <a href="tel:6268564602" className="perf-icon-link perf-support-link" title="Customer care 62685 64602" data-testid="link-customer-care">
                <Phone /><span>62685 64602</span>
              </a>
              {!clinicalPortal && <ThemeToggle />}
              {!clinicalPortal && <button type="button" className="perf-logout" onClick={() => logout()} data-testid="button-header-logout"><LogOut className="mr-2 h-4 w-4" /><span>Logout</span></button>}
            </div>
          </header>
          <main className={`perf-content${location === "/user" ? " perf-dashboard" : ""}`}>{children}</main>
        </div>
      </div>
      <nav className="perf-mobile-nav" aria-label="Primary navigation">
        {menuItems.map((item) => (
          <Link key={item.title} href={item.url} aria-current={active(item.url) ? "page" : undefined} data-testid={`mobile-nav-${item.title.toLowerCase().replace(/\s+/g, "-")}`}>
            <item.icon aria-hidden="true" /><span>{item.title}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
