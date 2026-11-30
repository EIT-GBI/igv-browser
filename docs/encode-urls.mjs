// Resolve portal downloads using the bundled ENCODE cloud metadata export.
const pending = new Map();

function portalFile(url) {
  if (typeof url !== 'string') return;
  let parsed;
  try { parsed = new URL(url); } catch { return; }
  if (!['www.encodeproject.org', 'encodeproject.org'].includes(parsed.hostname)) return;
  const match = parsed.pathname.match(/^\/files\/(ENCFF[A-Z0-9]+)\/@@download\/([^/]+)$/i);
  if (match) return {accession:match[1], filename:match[2]};
}

export async function resolveEncodeURL(url, fetcher = fetch) {
  const file = portalFile(url);
  if (!file) return url;
  // Index sidecars share the data object's S3 directory.
  const suffix = file.filename.match(/\.(bai|tbi|csi|crai)$/i)?.[0] || '';
  const key = file.accession[5];
  if (!pending.has(key)) {
    const request = (async () => {
      const response = await fetcher(new URL(`./encode-s3/${key}.json`, import.meta.url));
      if (!response.ok) throw new Error(`ENCODE S3 catalogue lookup failed (${response.status}).`);
      return response.json();
    })();
    pending.set(key, request);
    request.catch(() => { if (pending.get(key) === request) pending.delete(key); });
  }
  const path = (await pending.get(key))[file.accession];
  if (!path || !/^\d{4}\/\d{2}\/\d{2}\/[a-f0-9-]+\/ENCFF[A-Z0-9]+\.[^?#]+$/i.test(path)) {
    throw new Error(`ENCODE public S3 URL is unavailable for ${file.accession}.`);
  }
  return `https://encode-public.s3.amazonaws.com/${path}${suffix}`;
}

export async function resolveEncodeTrack(config, fetcher = fetch) {
  const resolved = {...config};
  for (const key of ['url', 'indexURL']) {
    if (resolved[key]) resolved[key] = await resolveEncodeURL(resolved[key], fetcher);
  }
  return resolved;
}
