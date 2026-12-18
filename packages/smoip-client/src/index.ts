export * from './types.js';
export * from './transport.js';
export * from './client.js';

/** Turn a possibly relative art URL from the device into an absolute one. */
export function resolveArtUrl(deviceHost: string, url?: string): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  return `http://${deviceHost}${url.startsWith('/') ? '' : '/'}${url}`;
}
