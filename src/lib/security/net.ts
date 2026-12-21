/**
 * The only way FoodWatch talks to the network.
 *
 * - HTTPS only. iOS App Transport Security already refuses plain HTTP and weak
 *   TLS; this also refuses it in JS so a bad URL fails loudly on every platform.
 * - Allow-listed hosts only, so data can't be sent anywhere else by mistake or
 *   by a crafted value.
 * - No cookies or cached credentials are sent, and every request has a timeout.
 */
// USDA nutrition is a table built into the app (src/lib/nutrition), so api.nal.usda.gov is not needed.
export const ALLOWED_HOSTS = new Set(['world.openfoodfacts.org', 'huggingface.co']);

export class BlockedRequestError extends Error {}

function check(url: string): URL {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new BlockedRequestError('Invalid URL');
  }
  if (u.protocol !== 'https:') throw new BlockedRequestError(`Blocked non-HTTPS request to ${u.host}`);
  if (!ALLOWED_HOSTS.has(u.hostname)) throw new BlockedRequestError(`Blocked request to unknown host ${u.hostname}`);
  if (u.username || u.password) throw new BlockedRequestError('Credentials in URLs are not allowed');
  return u;
}

/**
 * The same checks for requests that don't go through fetch, such as the food
 * scanner's native file downloads. Throws BlockedRequestError if not allowed.
 * (Hugging Face then redirects to its own file CDN; the native downloader
 * follows that redirect over HTTPS.)
 */
export function assertAllowedUrl(url: string): void {
  check(url);
}

export async function secureFetch(input: RequestInfo | URL, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  check(url);
  const { timeoutMs = 90_000, signal, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  signal?.addEventListener('abort', () => controller.abort());
  try {
    const res = await fetch(input, { ...rest, credentials: 'omit', redirect: 'error', signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}
