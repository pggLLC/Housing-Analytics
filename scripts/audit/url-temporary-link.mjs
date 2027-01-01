// A temporary link: a one-time address a site hands out on redirect, signed
// and set to expire (Google Docs' docstext export host, S3/GCS/CloudFront/Azure
// signed URLs). It works for minutes, so it is never stored as a page's
// redirect target: the next PR that adds it would fail the new-link check
// once it expires (url-health weekly sweep, #3639, 1 Jan 2027).
//
// Only a provider's own signing parameters count. Generic names such as
// `se`, `sig`, `signature` or `expires` on their own are ordinary query keys
// (a search page's ?se=housing), so they count only in the full set a
// provider signs with (Codex, #3651).
const PROVIDER_PARAMS = /^(x-amz-signature|x-amz-credential|x-goog-signature|x-goog-credential)$/i;

export function isTemporaryLink(href) {
  let u;
  try { u = new URL(href); } catch (_) { return false; }
  if (/\.googleusercontent\.com$/i.test(u.hostname)) return true;
  const keys = new Set([...u.searchParams.keys()].map((k) => k.toLowerCase()));
  for (const k of keys) if (PROVIDER_PARAMS.test(k)) return true;
  // Azure SAS: signed version, expiry and signature together.
  if (keys.has('sv') && keys.has('se') && keys.has('sig')) return true;
  // CloudFront signed URL: signature and key pair id, with an expiry or a policy.
  if (keys.has('signature') && keys.has('key-pair-id') && (keys.has('expires') || keys.has('policy'))) return true;
  return false;
}
