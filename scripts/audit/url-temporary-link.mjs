// A temporary link: a one-time address a site hands out on redirect, signed
// and set to expire (Google Docs' docstext export host, S3/CloudFront/Azure
// signed URLs). It works for minutes, so it is never stored as a page's
// redirect target: the next PR that adds it would fail the new-link check
// once it expires (url-health weekly sweep, #3639, 1 Jan 2027).
const SIGNED_PARAMS = /^(x-amz-signature|x-amz-credential|x-amz-expires|signature|expires|sig|se|x-goog-signature|x-goog-expires)$/i;

export function isTemporaryLink(href) {
  let u;
  try { u = new URL(href); } catch (_) { return false; }
  if (/\.googleusercontent\.com$/i.test(u.hostname)) return true;
  for (const key of u.searchParams.keys()) if (SIGNED_PARAMS.test(key)) return true;
  return false;
}
