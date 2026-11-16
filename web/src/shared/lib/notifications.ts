// app FR-05, FR-16: this device's web push, registered from a tap only; the service worker shows the notifications.

export const isPushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// The VAPID public key (base64url) as the bytes PushManager.subscribe takes.
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

// A subscription made with another key (the server's keys were generated again) no longer receives anything.
export function isSameKey(key: ArrayBuffer | null, base64url: string): boolean {
  if (key === null) return false;
  const expected = keyBytes(base64url);
  const actual = new Uint8Array(key);
  return actual.length === expected.length && actual.every((b, i) => b === expected[i]);
}
