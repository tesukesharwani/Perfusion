import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useIsPreview } from "expo-router/build/link/preview/PreviewRouteContext";
import React from "react";
import { iosLoginDiagnosticsEnabled, recordNavigationRequest } from "@/lib/ios-login-diagnostics";

type Props = React.ComponentProps<typeof Redirect>;

/** Mirrors the installed Redirect focus callback; only adds a pre-request record. */
function ObservedRedirect({ href, relativeToDirectory, withAnchor }: Props) {
  const router = useRouter();
  const isPreview = useIsPreview();
  useFocusEffect(() => {
    if (!isPreview) {
      try {
        recordNavigationRequest("root", href);
        router.replace(href, { relativeToDirectory, withAnchor });
      } catch (error) {
        console.error(error);
      }
    }
  });
  return null;
}

export function IOSDiagnosticRedirect(props: Props) {
  return iosLoginDiagnosticsEnabled ? <ObservedRedirect {...props} /> : <Redirect {...props} />;
}
