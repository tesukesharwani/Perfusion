import React, { Component, ComponentType, PropsWithChildren } from "react";

import { ErrorFallback, ErrorFallbackProps } from "@/components/ErrorFallback";
import { recordLoginBoundaryError } from "@/lib/ios-login-diagnostics";

export type ErrorBoundaryProps = PropsWithChildren<{
  FallbackComponent?: ComponentType<ErrorFallbackProps>;
  onError?: (error: Error, stackTrace: string) => void;
}>;

type ErrorBoundaryState = { error: Error | null };

// TEMPORARY diagnostics: never serialize the Error object, props, state, or API data.
// Unknown/free-form messages are withheld because they can contain patient data.
function diagnosticMessage(message: string): string {
  const fixedMessages = [
    "Rendered more hooks than during the previous render.",
    "Rendered fewer hooks than expected. This may be caused by an accidental early return statement.",
    "Text strings must be rendered within a <Text> component.",
  ];
  if (fixedMessages.includes(message)) return message;
  if (/^Cannot read (?:properties|property) of undefined\b/.test(message)) return "Cannot read property of undefined [property redacted]";
  if (/^Cannot read (?:properties|property) of null\b/.test(message)) return "Cannot read property of null [property redacted]";
  if (/is not a function\b/.test(message)) return "[expression redacted] is not a function";
  if (/is not defined\b|doesn't exist\b/.test(message)) return "[identifier redacted] is not defined";
  if (/^Invalid hook call\b/.test(message)) return "Invalid hook call [details redacted]";
  if (/^Objects are not valid as a React child\b/.test(message)) return "Objects are not valid as a React child [object details redacted]";
  if (/^Maximum update depth exceeded\b/.test(message)) return "Maximum update depth exceeded [details redacted]";
  return "[free-form error message withheld for privacy]";
}

function diagnosticStack(stack?: string): string {
  if (!stack) return "[unavailable]";
  const knownSymbols = [
    "NewConsultationScreen", "ConsultantCard", "ConsultantPhoto",
    "PatientRegistrySelector", "KeyboardAwareScrollViewCompat",
    "RootLayout", "RootLayoutNav", "ErrorBoundary", "ErrorFallback",
    "AuthProvider", "BookingAttachmentUploadProvider", "CallProvider",
  ];
  // Preserve every stack entry's order and source position, not arbitrary text,
  // URLs, filenames, function arguments, or the repeated raw error message.
  return stack.split("\n").map((line) => {
    if (!line.trim()) return "";
    const symbol = knownSymbols.find((name) => new RegExp(`\\b${name}\\b`).test(line));
    const position = line.match(/:(\d+):(\d+)\)?\s*$/);
    return position
      ? `[frame ${symbol ?? "symbol redacted"}] line=${position[1]} column=${position[2]}`
      : symbol ? `[frame ${symbol}]` : "[frame/header text withheld for privacy]";
  }).join("\n");
}

/**
 * This is a special case for for using the class components. Error boundaries must be class components because React only provides error boundary functionality through lifecycle methods (componentDidCatch and getDerivedStateFromError) which are not available in functional components.
 * https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static defaultProps: {
    FallbackComponent: ComponentType<ErrorFallbackProps>;
  } = {
    FallbackComponent: ErrorFallback,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }): void {
    recordLoginBoundaryError(error, info.componentStack);
    // TEMPORARY: remove after the affected-device trace has been collected.
    console.error("[TEMP mobile render diagnosis]", JSON.stringify({
      name: /^(Error|TypeError|ReferenceError|RangeError|SyntaxError|URIError|EvalError|AggregateError)$/.test(error.name)
        ? error.name : "[custom error name withheld]",
      message: diagnosticMessage(error.message),
      stack: diagnosticStack(error.stack),
      componentStack: diagnosticStack(info.componentStack),
    }));
    if (typeof this.props.onError === "function") {
      this.props.onError(error, info.componentStack);
    }
  }

  resetError = (): void => {
    this.setState({ error: null });
  };

  render() {
    const { FallbackComponent } = this.props;

    return this.state.error && FallbackComponent ? (
      <FallbackComponent
        error={this.state.error}
        resetError={this.resetError}
      />
    ) : (
      this.props.children
    );
  }
}
