const listeners = new Set<() => void>();

export function onSessionUnauthorized(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifySessionUnauthorized() {
  listeners.forEach((listener) => listener());
}