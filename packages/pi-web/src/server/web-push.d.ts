/**
 * Type declarations for `web-push` 4.0.0, which ships without any (ESM, no `types`).
 * Only the surface used by `src/server/push.ts` is declared.
 */
declare module "web-push" {
  export interface VapidKeys {
    publicKey: string;
    privateKey: string;
  }
  export interface PushSubscription {
    endpoint: string;
    expirationTime?: number | null;
    keys?: { p256dh?: string; auth?: string };
  }
  export interface RequestOptions {
    TTL?: number;
    contentEncoding?: string;
    headers?: Record<string, string>;
    proxy?: string;
    timeout?: number;
  }
  export interface WebPushError extends Error {
    statusCode: number;
    body: string;
    headers: Record<string, string>;
  }
  export function generateVAPIDKeys(): VapidKeys;
  export function setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  export function sendNotification(
    subscription: PushSubscription,
    payload?: string | null,
    options?: RequestOptions,
  ): Promise<{ statusCode: number; headers: Record<string, string>; body: string | null }>;
}
