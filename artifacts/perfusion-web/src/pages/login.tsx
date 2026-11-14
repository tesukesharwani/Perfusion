import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { SiGoogle } from "react-icons/si";
import "./public-login.css";
import { AppleSignIn } from "@/components/apple-sign-in";

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginFormData = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showPassword, setShowPassword] = useState(false);
  const authBusy = useRef(false);
  const [socialLoading, setSocialLoading] = useState(false);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted && socialLoading) {
        authBusy.current = false;
        setSocialLoading(false);
      }
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [socialLoading]);

  useEffect(() => {
    const params = new URLSearchParams(searchString);
    const error = params.get("error");
    if (error === "google_failed") {
      toast({ title: "Google sign-in failed", description: "Please try again or use email login.", variant: "destructive" });
    } else if (error === "session_failed") {
      toast({ title: "Session error", description: "Could not create session. Please try again.", variant: "destructive" });
    } else if (error?.startsWith("apple_")) {
      const description = error === "apple_existing_account"
        ? "Use your existing sign-in method. Apple cannot automatically link an existing account."
        : error === "apple_email_required"
          ? "Apple did not provide a verified email. Use email or Google sign-in, or authorize email access with Apple."
          : error === "apple_unavailable"
            ? "Apple sign-in is unavailable. Please use email or Google."
            : "Apple sign-in could not be completed. Please try again or use your existing sign-in method.";
      toast({ title: "Apple sign-in", description, variant: "destructive" });
    }
  }, [searchString]);

  const form = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const loginMutation = useMutation({
    mutationFn: async (data: LoginFormData) => {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Login failed");
      }
      
      return response.json();
    },
    onSuccess: (user) => {
      queryClient.setQueryData(["/api/auth/user"], user);
      
      if (user.needsVerification) {
        toast({ title: "Email not verified", description: "Please verify your email to continue." });
        setLocation("/verify-email");
        return;
      }

      if (user.approvalStatus === "pending") {
        setLocation("/pending-approval");
        return;
      }

      if (user.approvalStatus === "rejected") {
        toast({ title: "Registration Rejected", description: "Your registration has been rejected. Please contact support.", variant: "destructive" });
        return;
      }

      if (user.requiresAgreement) {
        setLocation("/agreement");
        return;
      }

      toast({ title: "Welcome back!", description: "You have been logged in successfully." });
      const redirectTo = new URLSearchParams(searchString).get("redirect");
      if (redirectTo) {
        setLocation(redirectTo);
        return;
      }
      if (user.role === "admin") {
        setLocation("/admin");
      } else if (user.role === "provider") {
        setLocation("/provider");
      } else {
        setLocation("/user");
      }
    },
    onError: (error: Error) => {
      toast({ title: "Login failed", description: error.message, variant: "destructive" });
    },
  });

  const onSubmit = (data: LoginFormData) => {
    if (authBusy.current) return;
    authBusy.current = true;
    loginMutation.mutate(data, { onSettled: () => { authBusy.current = false; } });
  };

  return (
    <div className="perf-public-login min-h-screen flex items-center justify-center bg-background p-4">
      <section className="public-login-brand" aria-label="Perfusion">
        <div>
          <img src={`${import.meta.env.BASE_URL}brand/perfusion-logo-full-color.png`} alt="Perfusion" />
          <p>Log in to continue to your consultations.</p>
        </div>
      </section>
      <Card className="public-login-card w-full max-w-md">
        <CardHeader className="public-login-header text-center">
          <img
            className="public-login-mobile-logo"
            src={`${import.meta.env.BASE_URL}brand/perfusion-logo-full-color.png`}
            alt="Perfusion"
          />
          <CardTitle>Welcome Back</CardTitle>
          <CardDescription>Sign in to your account to continue</CardDescription>
        </CardHeader>
        <CardContent className="public-login-content space-y-4">
          <Button
            variant="outline"
            className="w-full"
            disabled={socialLoading || loginMutation.isPending}
            onClick={() => {
              if (authBusy.current) return;
              authBusy.current = true;
              setSocialLoading(true);
              window.location.href = "/api/auth/google";
            }}
            data-testid="button-google-login"
          >
            <SiGoogle className="mr-2 h-4 w-4" />
            Sign in with Google
          </Button>
          <AppleSignIn disabled={socialLoading || loginMutation.isPending} onStart={() => {
            if (authBusy.current) return false;
            authBusy.current = true;
            setSocialLoading(true);
            return true;
          }} />

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <Separator className="w-full" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-card px-2 text-muted-foreground">Or continue with email</span>
            </div>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input 
                        type="email" 
                        placeholder="you@example.com" 
                        data-testid="input-email"
                        {...field} 
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Input
                          type={showPassword ? "text" : "password"}
                          placeholder="Enter your password"
                          data-testid="input-password"
                          className="pr-10"
                          {...field}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          tabIndex={-1}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Link
                href="/forgot-password"
                className="self-end text-sm text-primary hover:underline"
                data-testid="link-forgot-password"
              >
                Forgot Password?
              </Link>
              <Button
                type="submit" 
                className="w-full" 
                disabled={loginMutation.isPending || socialLoading}
                data-testid="button-login"
              >
                {loginMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign In"
                )}
              </Button>
            </form>
          </Form>
        </CardContent>
        <CardFooter className="public-login-footer flex flex-col gap-4">
          <p className="text-sm text-muted-foreground text-center">
            Don't have an account?{" "}
            <Link href="/register" className="text-primary hover:underline" data-testid="link-register">
              Create one
            </Link>
          </p>
          <Link href="/" className="text-sm text-muted-foreground hover:underline">
            Back to Home
          </Link>
          <Link href="/privacy-policy" className="text-sm text-primary hover:underline" data-testid="link-privacy-policy">
            Privacy Policy
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
