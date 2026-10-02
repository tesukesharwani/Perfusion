const INTERNAL_ERROR_CONTENT =
  /(?:\b(?:select|insert|update|delete|sqlstate|constraint|foreign key|duplicate key|violates|relation|column|schema|database|stack trace|typeerror|referenceerror)\b|(?:^|\n)\s*at\s+[\w$.<>\[\]]+\s*\(|node_modules|\/home\/runner\/|<!doctype|<html)/i;

export function safeApiErrorMessage(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const message = value.trim();
  if (!message || message.length > 240 || /^[\[{]/.test(message) || INTERNAL_ERROR_CONTENT.test(message)) {
    return fallback;
  }
  return message;
}