/**
 * Only http(s): location.assign("javascript:…") would run that script on this site. In the Location of a real
 * redirect browsers ignore such a URL.
 */
export function readRedirectTarget(location: string, pageUrl: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(location, pageUrl);
  } catch {
    return undefined;
  }
  return url.protocol === "http:" || url.protocol === "https:" ? url : undefined;
}

/**
 * Undefined if readRedirectTarget() does not allow the location. Quotes are encoded, because a browser strips them
 * around the URL: `'javascript:…'` would become a javascript: URL.
 */
export function metaRefreshContent(location: string, pageUrl: string): string | undefined {
  if (!readRedirectTarget(location, pageUrl)) return undefined;
  return `0;url=${location.replace(/'/g, "%27").replace(/"/g, "%22")}`;
}
