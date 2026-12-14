import { decodeBase64Flexible, MOBILE_CHROME_UA } from './localExtractor';

export interface LocalSubtitleOption {
  url: string;
  label: string;
}

export interface LocalResolvedVideo {
  streamUrl: string;
  referer?: string;
  mimeType?: string;
  isEmbed: boolean;
  directPlay: boolean;
  subtitles?: LocalSubtitleOption[];
  unavailableReason?: string;
}

const resolveCache = new Map<string, { data: LocalResolvedVideo; expiresAt: number }>();
const RESOLVE_TTL_MS = 3 * 60 * 1000;

export function buildDirectMediaHeaders(
  targetUrl: string,
  referer?: string,
): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': MOBILE_CHROME_UA,
  };
  let host = '';
  let origin = '';
  try {
    const parsed = new URL(targetUrl);
    host = parsed.hostname.toLowerCase();
    origin = parsed.origin;
  } catch {
    return headers;
  }

  if (host.includes('zilla-networks.com')) {
    headers.Referer = `${origin}/`;
    headers.Origin = origin;
    return headers;
  }

  let effectiveRef = referer?.trim();
  if (!effectiveRef) {
    if (host.includes('jkdesa.com') || host.includes('playmudos.com') || host.includes('jkanime.net')) {
      effectiveRef = 'https://jkanime.net/';
    } else if (host.includes('t34798ndc.com') || host.includes('leercapitulo.co')) {
      effectiveRef = 'https://www.leercapitulo.co/';
    } else if (host.includes('mp4upload.com')) {
      effectiveRef = 'https://www.mp4upload.com/';
    } else if (origin) {
      effectiveRef = `${origin}/`;
    }
  }

  if (effectiveRef) {
    headers.Referer = effectiveRef;
    try {
      headers.Origin = new URL(effectiveRef).origin;
    } catch {
      // ignore invalid origin
    }
  }
  return headers;
}

function toBase(num: number, radix: number): string {
  if (radix < 2) return String(num);
  const first = num < radix ? '' : toBase(Math.floor(num / radix), radix);
  const rem = num % radix;
  const ch = rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36);
  return `${first}${ch}`;
}

export function unpackPackerLocal(html: string): string | null {
  const re = /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([^']*)'\.split\('\|'\)/g;
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const p = match[1] || '';
    const a = parseInt(match[2], 10) || 36;
    const c = parseInt(match[3], 10) || 0;
    const k = (match[4] || '').split('|');
    const dict = new Map<string, string>();
    for (let i = c - 1; i >= 0; i--) {
      const key = toBase(i, a);
      const val = k[i] || '';
      dict.set(key, val || key);
    }
    const unpacked = p.replace(/\b\w+\b/g, (w) => dict.get(w) ?? w);
    out.push(unpacked);
  }
  return out.length > 0 ? out.join('\n') : null;
}

export function extractDirectStreamFromTextLocal(
  text: string,
): { streamUrl: string; mimeType: string } | null {
  const normalized = text.replace(/\\\//g, '/');

  const mdCore = normalized.match(/MDCore\.wurl\s*=\s*["']((?:https?:)?\/\/[^"']+)["']/i);
  if (mdCore?.[1]) {
    const u = mdCore[1].startsWith('//') ? `https:${mdCore[1]}` : mdCore[1];
    return { streamUrl: u, mimeType: 'video/mp4' };
  }

  const hlsKey = normalized.match(
    /(?:file|src|source|hls\d?|playlist|url)\s*[:=]\s*["'](https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*)["']/i,
  );
  if (hlsKey?.[1]) {
    return { streamUrl: hlsKey[1], mimeType: 'application/x-mpegURL' };
  }

  const stape = normalized.match(
    /get_video\?id=([^&"'\s<>]+)&expires=(\d+)&ip=([^&"'\s<>]+)&token=([^"'\s<>]+)/i,
  );
  if (stape) {
    return {
      streamUrl: `https://streamtape.com/get_video?id=${stape[1]}&expires=${stape[2]}&ip=${stape[3]}&token=${stape[4]}`,
      mimeType: 'video/mp4',
    };
  }

  const okru = normalized.match(
    /(?:hlsManifestUrl|ondemandHls)(?:\\"|&quot;|"):\s*(?:\\"|&quot;|")(https?:\/\/[^"&\\]+)/i,
  );
  if (okru?.[1]) {
    return {
      streamUrl: okru[1].replace(/\\u0026/g, '&').replace(/&amp;/g, '&'),
      mimeType: 'application/x-mpegURL',
    };
  }

  const m3u8 = normalized.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i);
  if (m3u8?.[0]) {
    return { streamUrl: m3u8[0], mimeType: 'application/x-mpegURL' };
  }

  for (const m of normalized.matchAll(/atob\(\s*['"]([A-Za-z0-9+/=]{24,})['"]\s*\)/gi)) {
    const decoded = decodeBase64Flexible(m[1]);
    const inner = decoded?.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i);
    if (inner?.[0]) {
      return { streamUrl: inner[0], mimeType: 'application/x-mpegURL' };
    }
  }

  const ogVideo = normalized.match(
    /<meta[^>]+property=["']og:video(?::secure_url)?["'][^>]+content=["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i,
  );
  if (ogVideo?.[1]) {
    return { streamUrl: ogVideo[1], mimeType: 'video/mp4' };
  }

  const mp4 = normalized.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/i);
  if (mp4?.[0] && !mp4[0].includes('Big_Buck_Bunny') && !mp4[0].includes('test-videos')) {
    return { streamUrl: mp4[0], mimeType: 'video/mp4' };
  }

  return null;
}

function extractSubtitlesLocal(text: string): LocalSubtitleOption[] {
  const normalized = text.replace(/\\\//g, '/');
  const subs: LocalSubtitleOption[] = [];
  const seen = new Set<string>();
  for (const m of normalized.matchAll(
    /\{[^}]*file\s*:\s*["'](https?:\/\/[^"']+\.(?:vtt|srt)[^"']*)["'][^}]*\}/gi,
  )) {
    const block = m[0];
    const subUrl = m[1];
    if (block.toLowerCase().includes('thumbnails') || seen.has(subUrl)) continue;
    seen.add(subUrl);
    const label = block.match(/label\s*:\s*["']([^"']+)["']/i)?.[1] || `Subtítulo ${subs.length + 1}`;
    subs.push({ url: subUrl, label });
  }
  return subs;
}

export function decodeVoePayloadLocal(
  html: string,
): { streamUrl: string; mimeType: string; subtitles?: LocalSubtitleOption[] } | null {
  const m = html.match(/<script[^>]*type=["']application\/json["'][^>]*>\s*\["([^"]+)"\]\s*<\/script>/i);
  if (!m?.[1]) return null;
  try {
    const rot13 = m[1].replace(/[a-zA-Z]/g, (c) => {
      const code = c.charCodeAt(0);
      const base = code >= 97 ? 97 : 65;
      return String.fromCharCode(((code - base + 13) % 26) + base);
    });
    const cleaned = rot13.replace(/(@\$|\^\^|~@|#&|!!|%\?|\*~)/g, '');
    const b1 = decodeBase64Flexible(cleaned);
    if (!b1) return null;
    let shiftedRev = '';
    for (let i = b1.length - 1; i >= 0; i--) {
      shiftedRev += String.fromCharCode((b1.charCodeAt(i) - 3 + 256) & 0xff);
    }
    const jsonStr = decodeBase64Flexible(shiftedRev);
    if (!jsonStr) return null;
    const obj = JSON.parse(jsonStr) as {
      source?: string;
      direct_access_url?: string;
      captions?: Array<{ file?: string; label?: string }>;
    };
    const streamUrl = obj.source || obj.direct_access_url;
    if (!streamUrl) return null;
    const subs: LocalSubtitleOption[] = [];
    for (const [idx, c] of (obj.captions || []).entries()) {
      if (c.file) subs.push({ url: c.file, label: c.label || `Subtítulo ${idx + 1}` });
    }
    return {
      streamUrl,
      mimeType: streamUrl.includes('.m3u8') ? 'application/x-mpegURL' : 'video/mp4',
      subtitles: subs.length > 0 ? subs : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchTextTimeout(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 10_000,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveVideoUrlLocal(
  rawUrl: string,
  depth = 0,
  bypassCache = false,
): Promise<LocalResolvedVideo> {
  const urlStr = rawUrl.trim();
  const now = Date.now();
  if (depth === 0 && !bypassCache) {
    const hit = resolveCache.get(urlStr);
    if (hit && hit.expiresAt > now) return hit.data;
  }

  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { streamUrl: urlStr, isEmbed: true, directPlay: true };
  }

  const host = parsed.hostname.toLowerCase();
  const originRef = `${parsed.origin}/`;

  if (/(\/m3u8\/|\.m3u8(\?|#|$))/i.test(urlStr)) {
    const res: LocalResolvedVideo = {
      streamUrl: urlStr,
      referer: originRef,
      mimeType: 'application/x-mpegURL',
      isEmbed: false,
      directPlay: true,
    };
    if (depth === 0) resolveCache.set(urlStr, { data: res, expiresAt: now + RESOLVE_TTL_MS });
    return res;
  }

  if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(urlStr)) {
    const res: LocalResolvedVideo = {
      streamUrl: urlStr,
      referer: originRef,
      mimeType: 'video/mp4',
      isEmbed: false,
      directPlay: true,
    };
    if (depth === 0) resolveCache.set(urlStr, { data: res, expiresAt: now + RESOLVE_TTL_MS });
    return res;
  }

  const jsRedirectRe = /window\.location(?:\.href\s*=|\.replace\()\s*['"](https?:\/\/[^'"]+)['"]/i;

  // 1. jkanime.net/jkplayer/*
  if (host.includes('jkanime.net') && parsed.pathname.includes('/jkplayer/') && depth < 2) {
    const html = await fetchTextTimeout(
      urlStr,
      { 'User-Agent': MOBILE_CHROME_UA, Referer: 'https://jkanime.net/' },
      11_000,
    );
    if (html) {
      const found = extractDirectStreamFromTextLocal(html);
      if (found) {
        const res: LocalResolvedVideo = {
          streamUrl: found.streamUrl,
          referer: 'https://jkanime.net/',
          mimeType: found.mimeType,
          isEmbed: false,
          directPlay: true,
        };
        if (depth === 0) resolveCache.set(urlStr, { data: res, expiresAt: now + RESOLVE_TTL_MS });
        return res;
      }
      const nested = html.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/i)?.[1];
      if (nested && nested !== urlStr) {
        return resolveVideoUrlLocal(nested, depth + 1, bypassCache);
      }
    }
  }

  // 2. hackstore.*/play.php
  if (host.includes('hackstore.') && parsed.pathname.includes('play.php') && depth < 2) {
    const html = await fetchTextTimeout(
      urlStr,
      { 'User-Agent': MOBILE_CHROME_UA, Referer: originRef },
      11_000,
    );
    const nextUrl = html?.match(jsRedirectRe)?.[1];
    if (nextUrl && nextUrl !== urlStr) {
      return resolveVideoUrlLocal(nextUrl, depth + 1, bypassCache);
    }
  }

  // 3. mp4upload / yourupload
  if (host.includes('mp4upload.com') || host.includes('yourupload.com')) {
    const html = await fetchTextTimeout(
      urlStr,
      { 'User-Agent': MOBILE_CHROME_UA, Referer: originRef },
      11_000,
    );
    if (html) {
      const directMp4 = html.match(/(?:src|file)\s*:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i)?.[1];
      const found = directMp4
        ? { streamUrl: directMp4, mimeType: 'video/mp4' }
        : extractDirectStreamFromTextLocal(html);
      if (found) {
        const res: LocalResolvedVideo = {
          streamUrl: found.streamUrl,
          referer: originRef,
          mimeType: found.mimeType,
          isEmbed: false,
          directPlay: true,
        };
        if (depth === 0) resolveCache.set(urlStr, { data: res, expiresAt: now + RESOLVE_TTL_MS });
        return res;
      }
    }
  }

  // 4. Generic embed resolver (VOE, Streamwish, Vidhide, Filemoon, Mixdrop, etc.)
  if (!host.includes('youtube.com') && !host.includes('youtu.be')) {
    const html = await fetchTextTimeout(
      urlStr,
      { 'User-Agent': MOBILE_CHROME_UA, Referer: originRef },
      10_000,
    );
    if (html) {
      if (/file was deleted|video not found|file is no longer available/i.test(html)) {
        return {
          streamUrl: urlStr,
          isEmbed: true,
          directPlay: true,
          unavailableReason: 'Este servidor no tiene el video disponible. Prueba otro servidor.',
        };
      }
      if (depth < 2 && html.length < 5000) {
        const nextUrl = html.match(jsRedirectRe)?.[1];
        if (nextUrl && nextUrl !== urlStr) {
          return resolveVideoUrlLocal(nextUrl, depth + 1, bypassCache);
        }
      }
      const voe = decodeVoePayloadLocal(html);
      if (voe) {
        const res: LocalResolvedVideo = {
          streamUrl: voe.streamUrl,
          referer: originRef,
          mimeType: voe.mimeType,
          isEmbed: false,
          directPlay: true,
          subtitles: voe.subtitles,
        };
        if (depth === 0) resolveCache.set(urlStr, { data: res, expiresAt: now + RESOLVE_TTL_MS });
        return res;
      }

      const unpacked = unpackPackerLocal(html);
      const found =
        (unpacked && extractDirectStreamFromTextLocal(unpacked)) ||
        extractDirectStreamFromTextLocal(html);
      if (found) {
        const subs = [
          ...(unpacked ? extractSubtitlesLocal(unpacked) : []),
          ...extractSubtitlesLocal(html),
        ];
        const uniqueSubs = subs.filter(
          (s, i) => subs.findIndex((other) => other.url === s.url) === i,
        );
        const res: LocalResolvedVideo = {
          streamUrl: found.streamUrl,
          referer: originRef,
          mimeType: found.mimeType,
          isEmbed: false,
          directPlay: true,
          subtitles: uniqueSubs.length > 0 ? uniqueSubs : undefined,
        };
        if (depth === 0) resolveCache.set(urlStr, { data: res, expiresAt: now + RESOLVE_TTL_MS });
        return res;
      }
    }
  }

  return {
    streamUrl: urlStr,
    referer: originRef,
    isEmbed: true,
    directPlay: true,
  };
}

export async function resolveVideoBatchLocal(
  urls: string[],
): Promise<Record<string, LocalResolvedVideo>> {
  const limited = urls.slice(0, 10);
  const settled = await Promise.all(
    limited.map(async (u) => {
      try {
        const res = await resolveVideoUrlLocal(u, 0, false);
        return [u, res] as const;
      } catch {
        return [u, { streamUrl: u, isEmbed: true, directPlay: true } as LocalResolvedVideo] as const;
      }
    }),
  );
  return Object.fromEntries(settled);
}
