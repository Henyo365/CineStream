import type { ExtractionResult, GenreTag, MediaItem, PageLink } from '../types';

export const MOBILE_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

// Runtime XOR decoder (key 0x5A) for discreet vault host handling
const V_KEY = 0x5a;
const V_HOST_BYTES = [46, 55, 53, 50, 63, 52, 46, 59, 51, 116, 59, 42, 42] as const;

export function getVaultDomainLocal(): string {
  return String.fromCharCode(...V_HOST_BYTES.map((b) => b ^ V_KEY));
}

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&lsaquo;/gi, '‹')
    .replace(/&rsaquo;/gi, '›')
    .replace(/&hellip;/gi, '…')
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—');
}

export function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeWhitespace(s: string): string {
  return decodeHtmlEntities(s).replace(/\s+/g, ' ').trim();
}

export function makeMediaId(url: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) {
    const ch = url.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function resolveUrlSafe(raw: string | undefined | null, base: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = decodeHtmlEntities(raw).trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('mailto:')
  ) {
    return undefined;
  }
  try {
    const u = new URL(trimmed, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

export function decodeBase64Flexible(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  try {
    if (typeof globalThis.atob === 'function') {
      const padded = cleaned.padEnd(cleaned.length + ((4 - (cleaned.length % 4)) % 4), '=');
      return globalThis.atob(padded);
    }
  } catch {
    // fallback manual decoder below
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (c === '=') break;
    const idx = alphabet.indexOf(c);
    if (idx < 0) continue;
    value = (value << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((value >>> bits) & 0xff);
    }
  }
  return out || null;
}

function getAttr(tag: string, name: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  if (!m) return undefined;
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '').trim() || undefined;
}

function getMetaContent(html: string, key: string): string | undefined {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
    'i',
  );
  const m = html.match(re);
  return m ? normalizeWhitespace(m[1] || m[2] || '') || undefined : undefined;
}

function getFirstTagText(html: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = html.match(re);
  return m ? stripTags(m[1]) || undefined : undefined;
}

function extractBaseMetadata(url: string, html: string) {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    host = '';
  }
  const ogTitle = getMetaContent(html, 'og:title');
  const titleTag = getFirstTagText(html, 'title');
  const h1 = getFirstTagText(html, 'h1');
  const title = ogTitle || h1 || titleTag || host || 'CineStream';
  const description =
    getMetaContent(html, 'og:description') || getMetaContent(html, 'description');
  const poster = resolveUrlSafe(
    getMetaContent(html, 'og:image') || getMetaContent(html, 'twitter:image'),
    url,
  );
  const siteName = getMetaContent(html, 'og:site_name') || host || undefined;

  return {
    title,
    description,
    siteName,
    poster,
    sourceUrl: url,
  };
}

function formatDayGroupFromUrl(href: string): string | undefined {
  const m = href.match(/\/(\d{4})\/(\d{2})\/(\d{2})\//);
  if (!m) return undefined;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  const itemDate = new Date(year, month - 1, day);
  if (Number.isNaN(itemDate.getTime())) return undefined;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = Math.round((todayStart - itemDate.getTime()) / 86_400_000);
  if (diffDays === 0) return 'Hoy';
  if (diffDays === 1) return 'Ayer';
  const weekdays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return `${weekdays[itemDate.getDay()]} ${day} ${months[month - 1] ?? ''}`;
}

function findNextPageUrl(html: string, baseUrl: string): string | undefined {
  const patterns = [
    /<a[^>]+class="[^"]*\bnext\b[^"]*"[^>]+href="([^"]+)"/i,
    /<a[^>]+href="([^"]+)"[^>]+class="[^"]*\bnext\b[^"]*"/i,
    /<a[^>]+rel="next"[^>]+href="([^"]+)"/i,
    /<a[^>]+href="([^"]+)"[^>]+rel="next"/i,
    /<link[^>]+rel="next"[^>]+href="([^"]+)"/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const resolved = resolveUrlSafe(m[1], baseUrl);
      if (resolved && resolved !== baseUrl) return resolved;
    }
  }
  return undefined;
}

// ─── 1. ANIMEFLV ─────────────────────────────────────────────────────────────

function extractAnimeFlv(url: string, html: string): ExtractionResult {
  const meta = extractBaseMetadata(url, html);
  const h1 = getFirstTagText(html, 'h1');
  if (h1) meta.title = h1;

  const synMatch = html.match(/<div[^>]+class="[^"]*anime-synopsis[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  if (synMatch) {
    const syn = stripTags(synMatch[1]);
    if (syn) meta.description = syn;
  }

  const posterMatch =
    html.match(/<img[^>]+class="[^"]*poster-image[^"]*"[^>]*>/i) ||
    html.match(/<div[^>]+id="iframePoster"[^>]*>[\s\S]*?(<img[^>]*>)/i);
  const posterTag = posterMatch ? posterMatch[1] || posterMatch[0] : undefined;
  const posterImg =
    (posterTag && resolveUrlSafe(getAttr(posterTag, 'src') || getAttr(posterTag, 'data-src'), url)) ||
    meta.poster;

  const statusMatch = html.match(/<[^>]+class="[^"]*(?:anime-status|Estado)[^"]*"[^>]*>([\s\S]*?)<\//i);
  const status = statusMatch ? stripTags(statusMatch[1]) || undefined : undefined;

  const ratingMatch = html.match(/<[^>]+class="[^"]*rating-score[^"]*"[^>]*>([\s\S]*?)<\//i);
  const rating = ratingMatch ? stripTags(ratingMatch[1]) || undefined : undefined;

  const genres: GenreTag[] = [];
  const seenGenres = new Set<string>();
  const genreBlock = html.match(/<div[^>]+class="[^"]*anime-genres[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  if (genreBlock) {
    for (const m of genreBlock[1].matchAll(/<(?:a|span)[^>]*>([\s\S]*?)<\/(?:a|span)>/gi)) {
      const label = stripTags(m[1]);
      if (label && !seenGenres.has(label.toLowerCase())) {
        seenGenres.add(label.toLowerCase());
        genres.push({ label, url: resolveUrlSafe(getAttr(m[0], 'href'), url) });
      }
    }
  }

  let infoUrl: string | undefined;
  for (const m of html.matchAll(/<a[^>]+href="([^"]*\/anime\/[^"/]+\/?)"/gi)) {
    const resolved = resolveUrlSafe(m[1], url);
    if (resolved) {
      infoUrl = resolved;
      break;
    }
  }

  // Video servers (base64 iframe_btn)
  const videos: MediaItem[] = [];
  const seenVideos = new Set<string>();
  let srvIdx = 0;
  for (const m of html.matchAll(/<button[^>]+class="[^"]*(?:iframe_btn|server_btn)[^"]*"[^>]*>([\s\S]*?)<\/button>/gi)) {
    const dataSrc = getAttr(m[0], 'data-src');
    const decoded = decodeBase64Flexible(dataSrc)?.trim();
    if (!decoded || !/^https?:\/\//i.test(decoded) || seenVideos.has(decoded)) continue;
    seenVideos.add(decoded);
    srvIdx++;
    const labelRaw = stripTags(m[1]) || `OPCIÓN ${srvIdx}`;
    let hostLabel = '';
    try {
      hostLabel = ` (${new URL(decoded).hostname.replace(/^www\./, '')})`;
    } catch {
      hostLabel = '';
    }
    const isM3u8 = /(\/m3u8\/|\.m3u8(\?|#|$))/i.test(decoded);
    const isMp4 = /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(decoded);
    const isDirect = isM3u8 || isMp4;
    videos.push({
      id: makeMediaId(decoded),
      type: 'video',
      url: decoded,
      title: `${labelRaw}${hostLabel}${isDirect ? ' ★ Nativo' : ''}`,
      thumbnail: posterImg,
      mimeType: isM3u8 ? 'application/x-mpegURL' : undefined,
      isEmbed: !isDirect,
      sourceTag: 'iframe_btn',
    });
  }

  // Episodes JSON
  const pages: PageLink[] = [];
  const seenPages = new Set<string>();
  const epJsonMatch = html.match(
    /<script[^>]+class="[^"]*animeflv-episodes-data[^"]*"[^>]*>([\s\S]*?)<\/script>/i,
  );
  if (epJsonMatch) {
    try {
      const arr = JSON.parse(epJsonMatch[1].trim()) as Array<{
        permalink?: string;
        number?: string | number;
      }>;
      if (Array.isArray(arr)) {
        for (const ep of arr) {
          const href = resolveUrlSafe(ep.permalink, url);
          if (!href || seenPages.has(href)) continue;
          seenPages.add(href);
          const num = ep.number !== undefined && ep.number !== null ? String(ep.number).trim() : '';
          pages.push({
            id: makeMediaId(href),
            url: href,
            title: num ? `Capítulo ${num}` : 'Episodio',
            subtitle: num ? `EP ${num}` : undefined,
            thumbnail: posterImg,
            source: 'AnimeFLV',
            kind: 'Episodio',
          });
        }
      }
    } catch {
      // ignore malformed episode json
    }
  }

  // Catalog / search cards (articles and search cards)
  if (pages.length === 0) {
    for (const m of html.matchAll(/<a\b[^>]*href="([^"]*animeflv\.or\.at[^"]*|\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const inner = m[2];
      if (!/<img\b/i.test(inner)) continue;
      const href = resolveUrlSafe(m[1], url);
      if (!href || href === url || seenPages.has(href)) continue;
      if (!href.includes('animeflv.or.at')) continue;
      if (/\/(wp-|feed|page\/)/i.test(href)) continue;
      let hrefPath = '';
      try {
        hrefPath = new URL(href).pathname;
      } catch {
        continue;
      }
      if (hrefPath === '/' || hrefPath === '/anime/' || hrefPath === '/anime') continue;

      const imgMatch = inner.match(/<img\b[^>]*>/i);
      const thumb = imgMatch
        ? resolveUrlSafe(
            getAttr(imgMatch[0], 'data-src') ||
              getAttr(imgMatch[0], 'data-lazy-src') ||
              getAttr(imgMatch[0], 'src'),
            url,
          )
        : undefined;

      const badgeMatch = inner.match(/<[^>]+class="[^"]*(?:Capi|episode)[^"]*"[^>]*>([\s\S]*?)<\//i);
      const epBadge = badgeMatch ? stripTags(badgeMatch[1]) || undefined : undefined;

      const titleElMatch =
        inner.match(/<(?:h2|h3|h4|span|div)[^>]+class="[^"]*Title[^"]*"[^>]*>([\s\S]*?)<\//i) ||
        inner.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i);
      let title =
        (titleElMatch ? stripTags(titleElMatch[1]) : '') ||
        getAttr(m[0], 'title') ||
        (imgMatch ? getAttr(imgMatch[0], 'alt') : '') ||
        stripTags(inner);

      if (epBadge && title.endsWith(epBadge)) {
        title = title.slice(0, title.length - epBadge.length).trim();
      }
      if (!title || title.length < 2 || title.toLowerCase() === 'animeflv') continue;

      const isHomepage = url === 'https://animeflv.or.at/' || url === 'https://animeflv.or.at';
      const dayGroup =
        formatDayGroupFromUrl(href) ||
        (isHomepage && href.includes('/anime/') ? 'Últimos animes agregados' : undefined);
      seenPages.add(href);
      pages.push({
        id: makeMediaId(href),
        url: href,
        title,
        subtitle: epBadge,
        thumbnail: thumb,
        group: dayGroup,
        source: 'AnimeFLV',
        kind: href.includes('/anime/') ? 'Anime' : 'Episodio',
      });
    }
  }

  return {
    adapter: 'animeflv',
    metadata: {
      ...meta,
      poster: posterImg,
      infoUrl,
      status,
      rating,
      genres: genres.length > 0 ? genres : undefined,
    },
    videos,
    images: [],
    pdfs: [],
    pages,
    nextPageUrl: findNextPageUrl(html, url),
  };
}

// ─── 2. JKANIME ──────────────────────────────────────────────────────────────

const JK_RESERVED = new Set([
  'directorio',
  'buscar',
  'horario',
  'top',
  'estrenos',
  'genero',
  'studio',
  'idioma',
  'usuario',
  'dash',
  'guardado',
  'historial',
  'notificaciones',
  'comunidad',
  'pedidos',
  'aplicacion',
  'salir',
  'ajax',
  'jkplayer',
]);

function isReservedJkPath(pathname: string): boolean {
  const first = pathname.replace(/^\/+|\/+$/g, '').split('/')[0]?.toLowerCase() || '';
  return !first || JK_RESERVED.has(first);
}

function extractJkAnime(url: string, html: string): ExtractionResult {
  const meta = extractBaseMetadata(url, html);
  const hasJkVideos =
    /video\[\d+\]\s*=\s*'<iframe[^>]+src="([^"]+)"/i.test(html) ||
    /var\s+servers\s*=\s*\[\{/i.test(html);
  const isDetailDom = /class="[^"]*(?:anime__details__content|anime_info)[^"]*"/i.test(html);

  // 1. Episode page
  if (hasJkVideos) {
    const jkDefaultMatch = html.match(/var\s+jkdefault\s*=\s*"(https?:\/\/[^"]+)"/i);
    const posterImg = jkDefaultMatch?.[1] || meta.poster;

    let infoUrl: string | undefined;
    const dataAnimeMatch = html.match(/id="(?:marcar_visto|guardar-capitulo)"[^>]*data-anime="([^"]+)"/i);
    if (dataAnimeMatch?.[1]) {
      infoUrl = `https://jkanime.net/${dataAnimeMatch[1].replace(/^\/+|\/+$/g, '')}/`;
    } else {
      try {
        const parts = new URL(url).pathname.replace(/^\/+|\/+$/g, '').split('/');
        if (parts.length >= 2 && !isReservedJkPath(parts[0])) {
          infoUrl = `https://jkanime.net/${parts[0]}/`;
        }
      } catch {
        // ignore
      }
    }

    const bcMatch = html.match(/<div[^>]+class="[^"]*breadcrumb__links[^"]*"[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
    const h1 = getFirstTagText(html, 'h1');
    const epTitle = (bcMatch ? stripTags(bcMatch[1]) : '') || h1 || meta.title;

    const videos: MediaItem[] = [];
    const seenVideos = new Set<string>();

    const jkIframes: string[] = [];
    for (const m of html.matchAll(/video\[\d+\]\s*=\s*'<iframe[^>]+src="([^"]+)"/gi)) {
      const resolved = resolveUrlSafe(m[1], url);
      if (resolved) jkIframes.push(resolved);
    }
    jkIframes.sort((a, b) => {
      const rank = (u: string) => (u.includes('/jkplayer/umv') ? 0 : u.includes('/jkplayer/um') ? 1 : 2);
      return rank(a) - rank(b);
    });

    jkIframes.forEach((resolved, idx) => {
      if (seenVideos.has(resolved)) return;
      seenVideos.add(resolved);
      const label = resolved.includes('/jkplayer/umv')
        ? 'Magi ★ JKPlayer HD'
        : resolved.includes('/jkplayer/um')
          ? 'Desu ★ JKPlayer HD'
          : `JKPlayer ${idx + 1}`;
      videos.push({
        id: makeMediaId(resolved),
        type: 'video',
        url: resolved,
        title: label,
        thumbnail: posterImg,
        isEmbed: true,
        sourceTag: 'jkplayer',
      });
    });

    const srvMatch = html.match(/var\s+servers\s*=\s*(\[\{[\s\S]*?\}\])\s*;/i);
    if (srvMatch) {
      try {
        const entries = JSON.parse(srvMatch[1]) as Array<{
          remote?: string;
          server?: string;
          lang?: number;
        }>;
        entries.sort((a, b) => {
          const score = (s?: string) => {
            const l = (s || '').toLowerCase();
            if (l.includes('voe') || l.includes('mp4upload') || l.includes('mixdrop')) return 0;
            if (l.includes('streamwish') || l.includes('vidhide') || l.includes('filemoon')) return 1;
            if (l.includes('mega')) return 3;
            return 2;
          };
          return score(a.server) - score(b.server);
        });
        for (const entry of entries) {
          const decoded = decodeBase64Flexible(entry.remote)?.trim();
          if (!decoded || !/^https?:\/\//i.test(decoded)) continue;
          const lower = decoded.toLowerCase();
          if (lower.includes('mediafire.com/file/') || lower.includes('1fichier.com')) continue;
          if (seenVideos.has(decoded)) continue;
          seenVideos.add(decoded);
          const srvName = normalizeWhitespace(entry.server || '') || 'Servidor';
          const langTag =
            entry.lang === 2
              ? ' [Inglés]'
              : entry.lang === 3
                ? ' [Latino]'
                : entry.lang === 4
                  ? ' [Castellano]'
                  : '';
          const isM3u8 = lower.includes('.m3u8');
          const isMp4 = lower.endsWith('.mp4');
          const isDirect = isM3u8 || isMp4;
          videos.push({
            id: makeMediaId(decoded),
            type: 'video',
            url: decoded,
            title: `${srvName}${langTag}${isDirect ? ' ★ Nativo' : ''}`,
            thumbnail: posterImg,
            mimeType: isM3u8 ? 'application/x-mpegURL' : undefined,
            isEmbed: !isDirect,
            sourceTag: 'jk_remote',
          });
        }
      } catch {
        // ignore invalid server json
      }
    }

    return {
      adapter: 'jkanime',
      metadata: { ...meta, title: epTitle, poster: posterImg, infoUrl },
      videos,
      images: [],
      pdfs: [],
      pages: [],
    };
  }

  // 2. Detail page
  if (isDetailDom) {
    const titleMatch = html.match(/<div[^>]+class="[^"]*anime_info[^"]*"[^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const title = (titleMatch ? stripTags(titleMatch[1]) : '') || getFirstTagText(html, 'h1') || meta.title;
    const synMatch = html.match(/<p[^>]+class="[^"]*scroll[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const description = (synMatch ? stripTags(synMatch[1]) : '') || meta.description;
    const picMatch = html.match(/<div[^>]+class="[^"]*(?:anime_pic|movpic)[^"]*"[^>]*>[\s\S]*?(<img[^>]*>)/i);
    const posterImg =
      (picMatch && resolveUrlSafe(getAttr(picMatch[1], 'src') || getAttr(picMatch[1], 'data-src'), url)) ||
      meta.poster;

    let status: string | undefined;
    let rating: string | undefined;
    let duration: string | undefined;
    let year: string | undefined;
    let totalEpisodes = 0;

    for (const liMatch of html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const txt = stripTags(liMatch[1]);
      const colonIdx = txt.indexOf(':');
      if (colonIdx < 0) continue;
      const label = txt.slice(0, colonIdx).trim().toLowerCase();
      const val = txt.slice(colonIdx + 1).trim();
      if (!val) continue;
      if (label.startsWith('estado') && !status) status = val;
      else if ((label.startsWith('puntuac') || label.startsWith('rating')) && !rating) rating = val;
      else if (label.startsWith('durac') && !duration) duration = val;
      else if (label.startsWith('emitido') && !year) {
        const ym = val.match(/\b((?:19|20)\d{2})\b/);
        if (ym) year = ym[1];
      } else if (label.startsWith('episodios') && totalEpisodes === 0) {
        const n = parseInt(val, 10);
        if (Number.isFinite(n) && n > 0) totalEpisodes = n;
      }
    }

    const genres: GenreTag[] = [];
    const seenGenres = new Set<string>();
    for (const m of html.matchAll(/<a[^>]+href="([^"]*\/genero\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const label = stripTags(m[2]);
      if (label && label.length <= 32 && !seenGenres.has(label.toLowerCase())) {
        seenGenres.add(label.toLowerCase());
        genres.push({ label, url: resolveUrlSafe(m[1], url) });
      }
    }

    let slug = '';
    try {
      slug = new URL(url).pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || '';
    } catch {
      slug = '';
    }

    let uepHref: string | undefined;
    let uepNum = 0;
    const uepMatch =
      html.match(/<a[^>]+id="uep"[^>]+href="([^"]+)"/i) ||
      html.match(/<a[^>]+href="([^"]+)"[^>]+id="uep"/i);
    if (uepMatch?.[1]) {
      uepHref = resolveUrlSafe(uepMatch[1], url);
      const numMatch = uepHref?.match(/\/(\d+)\/?$/);
      if (numMatch) uepNum = parseInt(numMatch[1], 10) || 0;
    }

    const maxEp = Math.min(2000, Math.max(totalEpisodes, uepNum));
    const pages: PageLink[] = [];
    if (maxEp > 0 && slug) {
      for (let n = maxEp; n >= 1; n--) {
        const epUrl = `https://jkanime.net/${slug}/${n}/`;
        pages.push({
          id: makeMediaId(epUrl),
          url: epUrl,
          title: `Capítulo ${n}`,
          subtitle: `EP ${n}`,
          thumbnail: posterImg,
          source: 'JKAnime',
          year,
          kind: 'Episodio',
        });
      }
    } else if (uepHref) {
      pages.push({
        id: makeMediaId(uepHref),
        url: uepHref,
        title: 'Episodio 1',
        subtitle: 'EP 1',
        thumbnail: posterImg,
        source: 'JKAnime',
        year,
        kind: 'Episodio',
      });
    } else if (slug) {
      const fallbackEp = `https://jkanime.net/${slug}/1/`;
      pages.push({
        id: makeMediaId(fallbackEp),
        url: fallbackEp,
        title: 'Capítulo 1',
        subtitle: 'EP 1',
        thumbnail: posterImg,
        source: 'JKAnime',
        year,
        kind: 'Episodio',
      });
    }

    // Related seasons (.temporadas_tab)
    const related: PageLink[] = [];
    const seenRel = new Set<string>();
    const tempBlock = html.match(/<div[^>]+class="[^"]*temporadas_tab[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (tempBlock) {
      for (const m of tempBlock[1].matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const href = resolveUrlSafe(m[1], url);
        if (!href || href === url || seenRel.has(href)) continue;
        try {
          const u = new URL(href);
          if (!u.hostname.includes('jkanime.net') || isReservedJkPath(u.pathname)) continue;
          const relSlug = u.pathname.replace(/^\/+|\/+$/g, '');
          const relTitle = stripTags(m[2]);
          if (relTitle.length < 2) continue;
          seenRel.add(href);
          related.push({
            id: makeMediaId(href),
            url: href,
            title: relTitle,
            thumbnail: !relSlug.includes('/')
              ? `https://cdn.jkdesa.com/assets/images/animes/image/${relSlug}.jpg`
              : undefined,
            source: 'JKAnime',
            kind: 'Anime',
          });
        } catch {
          // ignore
        }
      }
    }

    return {
      adapter: 'jkanime',
      metadata: {
        ...meta,
        title,
        description,
        poster: posterImg,
        status,
        rating,
        duration,
        year,
        genres: genres.length > 0 ? genres : undefined,
      },
      videos: [],
      images: [],
      pdfs: [],
      pages,
      related: related.length > 0 ? related : undefined,
    };
  }

  // 3. Catalog: Directory JSON, Homepage, Schedule (/horario), Top (/top), Search/Genres
  const pages: PageLink[] = [];
  const seenPages = new Set<string>();
  let nextPageUrl: string | undefined;

  // 3a. Directory JSON (`var animes = {...};`)
  const dirMatch = html.match(/var\s+animes\s*=\s*(\{[\s\S]*?\})\s*;/);
  if (dirMatch) {
    try {
      const payload = JSON.parse(dirMatch[1]) as {
        data?: Array<{
          title?: string;
          image?: string;
          url?: string;
          estado?: string;
          tipo?: string;
          year?: string | number;
          fecha?: string | number;
        }>;
        next_page_url?: string;
      };
      if (payload.next_page_url) {
        nextPageUrl = resolveUrlSafe(payload.next_page_url, url);
      }
      for (const item of payload.data || []) {
        const href = resolveUrlSafe(item.url, url);
        const title = normalizeWhitespace(item.title || '');
        if (!href || !title || seenPages.has(href)) continue;
        seenPages.add(href);
        const rawY = item.year ?? item.fecha;
        const yStr = rawY ? String(rawY).match(/\b((?:19|20)\d{2})\b/)?.[1] : undefined;
        const sub = [item.tipo, item.estado].filter(Boolean).join(' • ') || undefined;
        pages.push({
          id: makeMediaId(href),
          url: href,
          title,
          subtitle: sub,
          thumbnail: item.image || undefined,
          source: 'JKAnime',
          year: yStr,
          kind: item.tipo || undefined,
        });
      }
    } catch {
      // ignore json parse errors
    }
  }

  // 3b. Weekly Schedule (/horario — .box.semana)
  if (pages.length === 0 && /class=['"][^'"]*box\s+semana/i.test(html)) {
    const dayParts = html.split(/<div[^>]+class=['"][^'"]*box\s+semana[^'"]*['"][^>]*>/i).slice(1);
    for (const part of dayParts) {
      const dayMatch = part.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
      const dayLabel = dayMatch ? stripTags(dayMatch[1]) || undefined : undefined;
      for (const box of part.split(/<div[^>]+class=['"]boxx['"][^>]*>/i).slice(1)) {
        const aMatch = box.match(/<a[^>]+href="([^"]+)"/i);
        const href = resolveUrlSafe(aMatch?.[1], url);
        if (!href || seenPages.has(href)) continue;
        try {
          const u = new URL(href);
          if (!u.hostname.includes('jkanime.net') || isReservedJkPath(u.pathname)) continue;
        } catch {
          continue;
        }
        const imgMatch = box.match(/<img\b[^>]*>/i);
        const thumb = imgMatch
          ? resolveUrlSafe(getAttr(imgMatch[0], 'data-src') || getAttr(imgMatch[0], 'src'), url)
          : undefined;
        const title =
          (imgMatch ? getAttr(imgMatch[0], 'title') || getAttr(imgMatch[0], 'alt') : '') ||
          (() => {
            const sm = box.match(/<a[^>]+class="[^"]*shadowTitle[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
            return sm ? stripTags(sm[1]) : '';
          })();
        if (!title) continue;
        const tipoMatch = box.match(/data-tipo="([^"]+)"/i);
        const tipo = tipoMatch?.[1] || undefined;
        seenPages.add(href);
        pages.push({
          id: makeMediaId(href),
          url: href,
          title,
          subtitle: tipo || 'En emisión',
          thumbnail: thumb,
          group: dayLabel,
          source: 'JKAnime',
          kind: tipo,
        });
      }
    }
  }

  // 3c. Top Ranking (/top — .toplist; skip sidebar toplist on homepage!)
  const isTopPage = url.toLowerCase().includes('/top');
  if (pages.length === 0 && isTopPage && /class="[^"]*toplist/i.test(html)) {
    let rank = 0;
    for (const chunk of html.split(/<div[^>]+class="[^"]*toplist[^"]*"[^>]*>/i).slice(1)) {
      const aMatch = chunk.match(/<a[^>]+href="([^"]+)"/i);
      const href = resolveUrlSafe(aMatch?.[1], url);
      if (!href || seenPages.has(href)) continue;
      try {
        const u = new URL(href);
        if (!u.hostname.includes('jkanime.net') || isReservedJkPath(u.pathname)) continue;
      } catch {
        continue;
      }
      const imgMatch = chunk.match(/<img\b[^>]*>/i);
      const thumb = imgMatch
        ? resolveUrlSafe(getAttr(imgMatch[0], 'data-src') || getAttr(imgMatch[0], 'src'), url)
        : undefined;
      const title =
        (imgMatch ? getAttr(imgMatch[0], 'alt') || getAttr(imgMatch[0], 'title') : '') ||
        (() => {
          const hm = chunk.match(/<h[45][^>]*>([\s\S]*?)<\/h[45]>/i);
          return hm ? stripTags(hm[1]) : '';
        })();
      if (!title) continue;
      seenPages.add(href);
      rank++;
      pages.push({
        id: makeMediaId(href),
        url: href,
        title,
        subtitle: `#${rank} Top`,
        thumbnail: thumb,
        source: 'JKAnime',
        kind: 'Anime',
      });
    }
  }

  // 3d. Homepage tabs (#animes, #donghuas, #ovas — skip #hentai!)
  if (pages.length === 0) {
    const cleanHomeHtml = html.replace(/<div[^>]+id="hentai"[\s\S]*$/i, '');
    for (const m of cleanHomeHtml.matchAll(/<div[^>]+class="[^"]*\bcard\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const block = m[1];
      const aMatch = block.match(/<a[^>]+href="([^"]+)"/i);
      const href = resolveUrlSafe(aMatch?.[1], url);
      if (!href || href === url || seenPages.has(href)) continue;
      if (!href.includes('jkanime.net')) continue;
      const imgMatch = block.match(/<img\b[^>]*>/i);
      const thumb = imgMatch
        ? resolveUrlSafe(
            getAttr(imgMatch[0], 'data-animepic') ||
              getAttr(imgMatch[0], 'data-src') ||
              getAttr(imgMatch[0], 'src'),
            url,
          )
        : undefined;
      const h5Match = block.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i);
      const title =
        (h5Match ? stripTags(h5Match[1]) : '') ||
        (imgMatch ? getAttr(imgMatch[0], 'alt') : '') ||
        '';
      if (!title) continue;
      const epMatch = block.match(/class="[^"]*badge-primary[^"]*"[^>]*>([\s\S]*?)<\//i);
      const dayMatch = block.match(/class="[^"]*badge-secondary[^"]*"[^>]*>([\s\S]*?)<\//i);
      seenPages.add(href);
      pages.push({
        id: makeMediaId(href),
        url: href,
        title,
        subtitle: epMatch ? stripTags(epMatch[1]) || undefined : undefined,
        thumbnail: thumb,
        group: dayMatch ? stripTags(dayMatch[1]) || undefined : undefined,
        source: 'JKAnime',
        kind: 'Anime',
      });
    }
  }

  // 3e. Search / Genre cards (.anime__item)
  if (pages.length === 0 && /anime__item/i.test(html)) {
    for (const chunk of html.split(/<div[^>]+class="[^"]*anime__item["\s][^>]*>/i).slice(1)) {
      const aMatch = chunk.match(/<a[^>]+href="([^"]+)"/i);
      const href = resolveUrlSafe(aMatch?.[1], url);
      if (!href || href === url || seenPages.has(href)) continue;
      try {
        const u = new URL(href);
        if (!u.hostname.includes('jkanime.net') || isReservedJkPath(u.pathname)) continue;
      } catch {
        continue;
      }
      const bgMatch = chunk.match(/data-setbg="([^"]+)"/i);
      const imgMatch = chunk.match(/<img\b[^>]*>/i);
      const thumb =
        resolveUrlSafe(bgMatch?.[1], url) ||
        (imgMatch ? resolveUrlSafe(getAttr(imgMatch[0], 'src'), url) : undefined);
      const h5Match = chunk.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i);
      const title = h5Match ? stripTags(h5Match[1]) : '';
      if (!title) continue;
      const badges: string[] = [];
      for (const li of chunk.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const t = stripTags(li[1]);
        if (t && t.length <= 28) badges.push(t);
        if (badges.length >= 3) break;
      }
      seenPages.add(href);
      pages.push({
        id: makeMediaId(href),
        url: href,
        title,
        subtitle: badges.join(' • ') || undefined,
        thumbnail: thumb,
        source: 'JKAnime',
        kind: badges[0],
      });
    }
  }

  return {
    adapter: 'jkanime',
    metadata: meta,
    videos: [],
    images: [],
    pdfs: [],
    pages,
    nextPageUrl: nextPageUrl || findNextPageUrl(html, url),
  };
}

// ─── 3. HACKSTORE ────────────────────────────────────────────────────────────

function inferHackstoreKind(href: string): string | undefined {
  const l = href.toLowerCase();
  if (l.includes('/peliculas/')) return 'Película';
  if (l.includes('/series/') || l.includes('/episodio/')) return 'Serie';
  if (l.includes('/animes/')) return 'Anime';
  return undefined;
}

function inferYear(title: string, href: string): string | undefined {
  return title.match(/\b((?:19|20)\d{2})\b/)?.[1] || href.match(/\b((?:19|20)\d{2})\b/)?.[1];
}

function extractHackstore(url: string, html: string): ExtractionResult {
  const meta = extractBaseMetadata(url, html);
  const h1 = getFirstTagText(html, 'h1');
  if (h1) meta.title = h1;

  const backdrop = html.match(
    /https?:\/\/image\.tmdb\.org\/t\/p\/(?:original|w1280|w780)\/[A-Za-z0-9_]+\.(?:jpg|webp|png)/i,
  )?.[0];
  const year = html.match(/(?:A[ñn]o:\s*|\()((?:19|20)\d{2})/i)?.[1];
  const duration = html.match(/Duraci[óo]n:\s*([^<\n|]{2,32})/i)?.[1]?.trim();

  const posterMatch = html.match(
    /<img[^>]+class="[^"]*(?:wp-post-image|imghacks)[^"]*"[^>]*>/i,
  );
  const posterImg =
    (posterMatch &&
      resolveUrlSafe(
        getAttr(posterMatch[0], 'data-src') ||
          getAttr(posterMatch[0], 'data-lazy-src') ||
          getAttr(posterMatch[0], 'src'),
        url,
      )) ||
    meta.poster;

  const genres: GenreTag[] = [];
  const seenGenres = new Set<string>();
  for (const m of html.matchAll(/<a[^>]+href="([^"]*\/genero\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = stripTags(m[2]);
    if (label && label.length <= 32 && !seenGenres.has(label.toLowerCase())) {
      seenGenres.add(label.toLowerCase());
      genres.push({ label, url: resolveUrlSafe(m[1], url) });
    }
  }

  // Video servers
  const videos: MediaItem[] = [];
  const seenVideos = new Set<string>();
  let idx = 0;
  for (const m of html.matchAll(
    /<a\b[^>]*data-player-src=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const src = resolveUrlSafe(m[1], url);
    if (!src || seenVideos.has(src)) continue;
    seenVideos.add(src);
    idx++;
    videos.push({
      id: makeMediaId(src),
      type: 'video',
      url: src,
      title: stripTags(m[2]) || `Servidor ${idx}`,
      thumbnail: posterImg,
      isEmbed: true,
      sourceTag: 'playr',
    });
  }
  for (const m of html.matchAll(/<[^>]+data-player-src=["']([^"']+)["'][^>]*>([\s\S]*?)<\//gi)) {
    const src = resolveUrlSafe(m[1], url);
    if (!src || seenVideos.has(src)) continue;
    seenVideos.add(src);
    idx++;
    videos.push({
      id: makeMediaId(src),
      type: 'video',
      url: src,
      title: stripTags(m[2]) || `Servidor ${idx}`,
      thumbnail: posterImg,
      isEmbed: true,
      sourceTag: 'playr',
    });
  }
  for (const m of html.matchAll(/<iframe\b[^>]*>/gi)) {
    const src = resolveUrlSafe(getAttr(m[0], 'src') || getAttr(m[0], 'data-src'), url);
    if (!src || seenVideos.has(src)) continue;
    const lower = src.toLowerCase();
    if (lower.includes('facebook.com/') || lower.includes('googletagmanager')) continue;
    const isYt = lower.includes('youtube.com') || lower.includes('youtu.be');
    const isPlayerIframe =
      /id=["']intesx["']|play\.php|embed|player|voe|streamwish|filemoon|mixdrop|vidhide|streamtape|mp4upload|ok\.ru/i.test(
        m[0] + src,
      );
    if (!isYt && !isPlayerIframe) continue;
    seenVideos.add(src);
    videos.push({
      id: makeMediaId(src),
      type: 'video',
      url: src,
      title: isYt
        ? 'Tráiler (YouTube)'
        : videos.length === 0
          ? 'Reproductor Principal'
          : `Reproductor ${videos.length + 1}`,
      thumbnail: posterImg,
      isEmbed: true,
      sourceTag: 'iframe',
    });
  }

  // Episodes (/episodio/)
  const pages: PageLink[] = [];
  const seenPages = new Set<string>();
  for (const m of html.matchAll(/<a[^>]+href="([^"]*\/episodio\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = resolveUrlSafe(m[1], url);
    if (!href || href === url || seenPages.has(href)) continue;
    seenPages.add(href);
    const epCap = href.match(/(\d+x\d+|\d+)\/?$/i);
    const title = epCap ? `Episodio ${epCap[1]}` : getAttr(m[0], 'title') || stripTags(m[2]) || 'Episodio';
    pages.push({
      id: makeMediaId(href),
      url: href,
      title,
      thumbnail: posterImg,
      source: 'Hackstore',
      year,
      kind: 'Episodio',
    });
  }

  // Related (.yarpp-related)
  const related: PageLink[] = [];
  const seenRel = new Set<string>();
  const relBlock = html.match(/<div[^>]+class="[^"]*yarpp-related[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
  if (relBlock) {
    for (const m of relBlock[1].matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = resolveUrlSafe(m[1], url);
      if (!href || href === url || seenRel.has(href)) continue;
      const imgMatch = m[2].match(/<img\b[^>]*>/i);
      const thumb = imgMatch
        ? resolveUrlSafe(
            getAttr(imgMatch[0], 'data-src') || getAttr(imgMatch[0], 'src'),
            url,
          )
        : undefined;
      const title =
        getAttr(m[0], 'title') ||
        (imgMatch ? getAttr(imgMatch[0], 'alt') : '') ||
        stripTags(m[2]);
      if (!title || title.length < 2) continue;
      seenRel.add(href);
      const ry = inferYear(title, href);
      related.push({
        id: makeMediaId(href),
        url: href,
        title,
        subtitle: ry,
        thumbnail: thumb,
        source: 'Hackstore',
        year: ry,
        kind: inferHackstoreKind(href),
      });
    }
  }

  // Catalog cards (.movie-thumbnail / .movie-back)
  if (videos.length === 0 && pages.length === 0) {
    const chunks = html.split(/<div[^>]+class="[^"]*movie-thumbnail[^"]*"[^>]*>/i).slice(1);
    for (const chunk of chunks) {
      const aMatch = chunk.match(/<a[^>]+href="([^"]+)"/i);
      const href = resolveUrlSafe(aMatch?.[1], url);
      if (!href || href === url || seenRel.has(href) || seenPages.has(href)) continue;
      const imgMatch = chunk.match(/<img\b[^>]*>/i);
      const thumb = imgMatch
        ? resolveUrlSafe(
            getAttr(imgMatch[0], 'data-src') ||
              getAttr(imgMatch[0], 'data-lazy-src') ||
              getAttr(imgMatch[0], 'src'),
            url,
          )
        : undefined;
      const titleMatch = chunk.match(/class="[^"]*movie-title2?[^"]*"[^>]*>([\s\S]*?)<\//i);
      let title =
        (titleMatch ? stripTags(titleMatch[1]) : '') ||
        (imgMatch ? getAttr(imgMatch[0], 'alt') : '') ||
        (aMatch ? getAttr(aMatch[0], 'title') : '') ||
        '';
      if (!title) {
        try {
          const slug = new URL(href).pathname.replace(/^\/+|\/+$/g, '').split('/').pop() || '';
          title = slug.replace(/-/g, ' ').trim();
        } catch {
          title = '';
        }
      }
      if (!title || title.length < 2) continue;
      seenPages.add(href);
      const cardKind = inferHackstoreKind(href);
      const cardYear = inferYear(title, href);
      const qualMatch = chunk.match(/class="[^"]*(?:calidad|quality)[^"]*"[^>]*>([\s\S]*?)<\//i);
      const qual = qualMatch ? stripTags(qualMatch[1]) || undefined : undefined;
      const subtitle =
        qual && cardKind && !qual.toLowerCase().includes(cardKind.toLowerCase())
          ? `${cardKind} • ${qual}`
          : qual || [cardKind, cardYear].filter(Boolean).join(' • ') || undefined;
      pages.push({
        id: makeMediaId(href),
        url: href,
        title,
        subtitle,
        thumbnail: thumb,
        source: 'Hackstore',
        year: cardYear,
        kind: cardKind,
      });
    }
  }

  return {
    adapter: 'hackstore',
    metadata: {
      ...meta,
      poster: posterImg,
      backdrop,
      year,
      duration,
      genres: genres.length > 0 ? genres : undefined,
    },
    videos,
    images: [],
    pdfs: [],
    pages,
    related: related.length > 0 ? related : undefined,
    nextPageUrl: findNextPageUrl(html, url),
  };
}

// ─── 4. LEERCAPITULO ─────────────────────────────────────────────────────────

function extractLeerCapitulo(url: string, html: string): ExtractionResult {
  const meta = extractBaseMetadata(url, html);
  let pathname = '';
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    pathname = '';
  }

  const isReader = pathname.startsWith('/leer/') || /id="lcPages"|class="[^"]*lc-pages/i.test(html);
  const isDetail =
    pathname.startsWith('/manga/') &&
    pathname.replace(/^\/+|\/+$/g, '').split('/').length >= 2 &&
    /id="chapterList"|class="[^"]*lc-facts/i.test(html);

  // 1. Reader page
  if (isReader) {
    const pagesBlock =
      html.match(/<main[^>]+(?:id="lcPages"|class="[^"]*lc-pages[^"]*")[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
      html;
    const images: MediaItem[] = [];
    const seenImgs = new Set<string>();
    for (const m of pagesBlock.matchAll(/<img\b[^>]*>/gi)) {
      const src = resolveUrlSafe(
        getAttr(m[0], 'data-src') || getAttr(m[0], 'data-lazy-src') || getAttr(m[0], 'src'),
        url,
      );
      if (!src || seenImgs.has(src)) continue;
      seenImgs.add(src);
      images.push({
        id: makeMediaId(src),
        type: 'image',
        url: src,
        title: `Página ${images.length + 1}`,
        sourceTag: 'manga-page',
      });
    }

    const backMatch = html.match(/<a[^>]+class="[^"]*lc-rbtn--title[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    const infoUrl = backMatch ? resolveUrlSafe(getAttr(backMatch[0], 'href'), url) : undefined;
    const mangaName = backMatch ? stripTags(backMatch[1]).replace(/^‹\s*/, '').trim() : '';

    const pages: PageLink[] = [];
    const seenPages = new Set<string>();
    let selectedChap = '';
    const selBlock = html.match(/<select[^>]+id="chapterSelect"[^>]*>([\s\S]*?)<\/select>/i);
    if (selBlock) {
      for (const m of selBlock[1].matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/gi)) {
        const href = resolveUrlSafe(getAttr(`<option${m[1]}>`, 'value'), url);
        const label = stripTags(m[2]);
        if (/\bselected\b/i.test(m[1]) && label) selectedChap = label;
        if (!href || !label || seenPages.has(href)) continue;
        seenPages.add(href);
        pages.push({
          id: makeMediaId(href),
          url: href,
          title: label,
          source: 'LeerCapitulo',
          kind: 'Capítulo',
        });
      }
    }

    const finalTitle =
      mangaName && selectedChap
        ? `${mangaName} - ${selectedChap}`
        : mangaName || meta.title;

    return {
      adapter: 'leercapitulo',
      metadata: { ...meta, title: finalTitle, infoUrl },
      videos: [],
      images,
      pdfs: [],
      pages,
    };
  }

  // 2. Manga detail
  if (isDetail) {
    const title = getFirstTagText(html, 'h1') || meta.title;
    const coverMatch = html.match(/<div[^>]+class="[^"]*lc-cover-lg[^"]*"[^>]*>[\s\S]*?(<img[^>]*>)/i);
    const posterImg =
      (coverMatch &&
        resolveUrlSafe(getAttr(coverMatch[1], 'data-src') || getAttr(coverMatch[1], 'src'), url)) ||
      meta.poster;
    const synMatch = html.match(/id="sinopsis"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i);
    const description = (synMatch ? stripTags(synMatch[1]) : '') || meta.description;

    let status: string | undefined;
    const factsBlock = html.match(/class="[^"]*lc-facts[^"]*"[^>]*>([\s\S]*?)<\/ul>/i);
    if (factsBlock) {
      for (const li of factsBlock[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const txt = stripTags(li[1]);
        if (txt.toLowerCase().startsWith('estado')) {
          status = txt.replace(/^estado\s*:?\s*/i, '').trim() || undefined;
        }
      }
    }

    const genres: GenreTag[] = [];
    const seenGenres = new Set<string>();
    for (const m of html.matchAll(/<a[^>]+href="([^"]*\/manga\/\?(?:genre|theme)=[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const label = stripTags(m[2]);
      if (label && !seenGenres.has(label.toLowerCase())) {
        seenGenres.add(label.toLowerCase());
        genres.push({ label, url: resolveUrlSafe(m[1], url) });
      }
    }

    const pages: PageLink[] = [];
    const seenPages = new Set<string>();
    for (const m of html.matchAll(/<a[^>]+href="([^"]*\/leer\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = resolveUrlSafe(m[1], url);
      if (!href || seenPages.has(href)) continue;
      seenPages.add(href);
      const nMatch = m[2].match(/class="[^"]*\bn\b[^"]*"[^>]*>([\s\S]*?)<\//i);
      const dMatch = m[2].match(/class="[^"]*\bd\b[^"]*"[^>]*>([\s\S]*?)<\//i);
      const chapTitle = (nMatch ? stripTags(nMatch[1]) : '') || stripTags(m[2]);
      if (!chapTitle) continue;
      pages.push({
        id: makeMediaId(href),
        url: href,
        title: chapTitle,
        subtitle: dMatch ? stripTags(dMatch[1]) || undefined : undefined,
        thumbnail: posterImg,
        source: 'LeerCapitulo',
        kind: 'Capítulo',
      });
    }

    return {
      adapter: 'leercapitulo',
      metadata: {
        ...meta,
        title,
        description,
        poster: posterImg,
        status,
        genres: genres.length > 0 ? genres : undefined,
      },
      videos: [],
      images: [],
      pdfs: [],
      pages,
    };
  }

  // 3. Catalog / Home
  const pages: PageLink[] = [];
  const seenPages = new Set<string>();

  // 3a. Catalog cards (`article.lc-card`)
  for (const chunk of html.split(/<article[^>]+class="[^"]*lc-card["\s][^>]*>/i).slice(1)) {
    const aMatch = chunk.match(/<a[^>]+class="[^"]*lc-card-cover[^"]*"[^>]*>/i) || chunk.match(/<a[^>]+href="([^"]+)"/i);
    const href = aMatch ? resolveUrlSafe(getAttr(aMatch[0], 'href') || aMatch[1], url) : undefined;
    if (!href || href === url || seenPages.has(href)) continue;
    const imgMatch = chunk.match(/<img\b[^>]*>/i);
    const thumb = imgMatch
      ? resolveUrlSafe(getAttr(imgMatch[0], 'data-src') || getAttr(imgMatch[0], 'src'), url)
      : undefined;
    const nameMatch = chunk.match(/class="[^"]*lc-card-name[^"]*"[^>]*>([\s\S]*?)<\//i);
    const title = nameMatch ? stripTags(nameMatch[1]) : '';
    if (!title) continue;
    const kindMatch = chunk.match(/class="[^"]*lc-card-badge[^"]*"[^>]*>([\s\S]*?)<\//i);
    const chapMatch = chunk.match(/class="[^"]*lc-chapter-link[^"]*"[^>]*>([\s\S]*?)<\//i);
    const kind = kindMatch ? stripTags(kindMatch[1]) || undefined : undefined;
    const chap = chapMatch ? stripTags(chapMatch[1]) || undefined : undefined;
    seenPages.add(href);
    pages.push({
      id: makeMediaId(href),
      url: href,
      title,
      subtitle: [kind, chap].filter(Boolean).join(' • ') || undefined,
      thumbnail: thumb,
      source: 'LeerCapitulo',
      kind,
    });
  }

  // 3b. Home Trending (`.lc-slide`)
  for (const chunk of html.split(/<div[^>]+class="[^"]*lc-slide["\s][^>]*>/i).slice(1)) {
    const aMatch = chunk.match(/<a[^>]+class="[^"]*lc-slide-cover[^"]*"[^>]*>/i);
    const href = aMatch ? resolveUrlSafe(getAttr(aMatch[0], 'href'), url) : undefined;
    if (!href || href === url || seenPages.has(href)) continue;
    const imgMatch = chunk.match(/<img\b[^>]*>/i);
    const thumb = imgMatch
      ? resolveUrlSafe(getAttr(imgMatch[0], 'data-src') || getAttr(imgMatch[0], 'src'), url)
      : undefined;
    const nameMatch = chunk.match(/class="[^"]*lc-slide-name[^"]*"[^>]*>([\s\S]*?)<\//i);
    const title = nameMatch ? stripTags(nameMatch[1]) : '';
    if (!title) continue;
    const chapMatch = chunk.match(/class="[^"]*lc-slide-chapter[^"]*"[^>]*>([\s\S]*?)<\//i);
    seenPages.add(href);
    pages.push({
      id: makeMediaId(href),
      url: href,
      title,
      subtitle: chapMatch ? stripTags(chapMatch[1]) || undefined : undefined,
      thumbnail: thumb,
      group: 'Tendencias',
      source: 'LeerCapitulo',
      kind: 'Manga',
    });
  }

  // 3c. Home Latest Releases (`article.lc-release`)
  for (const chunk of html.split(/<article[^>]+class="[^"]*lc-release["\s][^>]*>/i).slice(1)) {
    const aMatch = chunk.match(/<a[^>]+class="[^"]*lc-release-cover[^"]*"[^>]*>/i);
    const href = aMatch ? resolveUrlSafe(getAttr(aMatch[0], 'href'), url) : undefined;
    if (!href || href === url || seenPages.has(href)) continue;
    const imgMatch = chunk.match(/<img\b[^>]*>/i);
    const thumb = imgMatch
      ? resolveUrlSafe(getAttr(imgMatch[0], 'data-src') || getAttr(imgMatch[0], 'src'), url)
      : undefined;
    const nameMatch = chunk.match(/class="[^"]*lc-release-title[^"]*"[^>]*>([\s\S]*?)<\//i);
    const title = nameMatch ? stripTags(nameMatch[1]) : '';
    if (!title) continue;
    const chapMatch = chunk.match(/class="[^"]*lc-chapter-link[^"]*"[^>]*>([\s\S]*?)<\//i);
    seenPages.add(href);
    pages.push({
      id: makeMediaId(href),
      url: href,
      title,
      subtitle: chapMatch ? stripTags(chapMatch[1]) || undefined : undefined,
      thumbnail: thumb,
      group: 'Últimos capítulos',
      source: 'LeerCapitulo',
      kind: 'Manga',
    });
  }

  return {
    adapter: 'leercapitulo',
    metadata: meta,
    videos: [],
    images: [],
    pdfs: [],
    pages,
    nextPageUrl: findNextPageUrl(html, url),
  };
}

// ─── 5. STEALTH VAULT ADAPTER ────────────────────────────────────────────────

function extractVaultComic(url: string, html: string): ExtractionResult {
  const meta = extractBaseMetadata(url, html);
  let pathname = '';
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    pathname = '';
  }

  const isReader =
    pathname.startsWith('/view_uploads/') ||
    pathname.startsWith('/reader/') ||
    pathname.startsWith('/contents/') ||
    /id="reader-wrap"|class="[^"]*reader-img-wrap/i.test(html);
  const isDetail =
    pathname.startsWith('/library/') || /id="md-title"|class="[^"]*md-hero-grid/i.test(html);

  if (isReader) {
    const wrap =
      html.match(/id="(?:reader-wrap|content-images)"[^>]*>([\s\S]*?)<\/(?:div|section|main)>/i)?.[1] ||
      html;
    const images: MediaItem[] = [];
    const seenImgs = new Set<string>();
    for (const m of wrap.matchAll(/<img\b[^>]*>/gi)) {
      const src = resolveUrlSafe(
        getAttr(m[0], 'data-src') || getAttr(m[0], 'data-original') || getAttr(m[0], 'src'),
        url,
      );
      if (!src || seenImgs.has(src)) continue;
      seenImgs.add(src);
      images.push({
        id: makeMediaId(src),
        type: 'image',
        url: src,
        title: `Página ${images.length + 1}`,
        sourceTag: 'manga-page',
      });
    }
    const backMatch = html.match(/<a[^>]+class="[^"]*tb-back[^"]*"[^>]*>/i);
    const infoUrl = backMatch ? resolveUrlSafe(getAttr(backMatch[0], 'href'), url) : undefined;
    const titleMatch = html.match(/class="[^"]*tb-title[^"]*"[^>]*>([\s\S]*?)<\//i);
    return {
      adapter: 'ext-comic',
      metadata: {
        ...meta,
        title: (titleMatch ? stripTags(titleMatch[1]) : '') || getFirstTagText(html, 'h1') || meta.title,
        infoUrl,
      },
      videos: [],
      images,
      pdfs: [],
      pages: [],
    };
  }

  if (isDetail) {
    const titleMatch = html.match(/id="md-title"[^>]*>([\s\S]*?)<\//i);
    const title = (titleMatch ? stripTags(titleMatch[1]) : '') || getFirstTagText(html, 'h1') || meta.title;
    const coverMatch = html.match(/<img[^>]+id="md-cover"[^>]*>/i);
    const posterImg =
      (coverMatch && resolveUrlSafe(getAttr(coverMatch[0], 'data-src') || getAttr(coverMatch[0], 'src'), url)) ||
      meta.poster;
    const totalMatch = html.match(/id="md-preview-grid"[^>]*data-total="([^"]+)"/i);
    const totalPages = totalMatch?.[1];
    const readerAttr = html.match(/data-reader-url="([^"]+)"/i)?.[1];
    const pages: PageLink[] = [];
    const seenPages = new Set<string>();

    if (readerAttr) {
      const rUrl = resolveUrlSafe(readerAttr, url);
      if (rUrl && !seenPages.has(rUrl)) {
        seenPages.add(rUrl);
        pages.push({
          id: makeMediaId(rUrl),
          url: rUrl,
          title: totalPages ? `Leer completo (${totalPages} páginas)` : 'Leer completo',
          subtitle: totalPages ? `${totalPages} págs` : undefined,
          thumbnail: posterImg,
          source: 'TMO',
          kind: 'Lectura',
        });
      }
    }
    for (const m of html.matchAll(/<a[^>]+href="([^"]*(?:\/view_uploads\/|\/contents\/)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = resolveUrlSafe(m[1], url);
      if (!href || seenPages.has(href)) continue;
      seenPages.add(href);
      const rawTxt = stripTags(m[2]);
      pages.push({
        id: makeMediaId(href),
        url: href,
        title: !rawTxt || rawTxt.toLowerCase() === 'leer' ? 'Leer capítulo' : rawTxt,
        thumbnail: posterImg,
        source: 'TMO',
        kind: 'Lectura',
      });
    }

    return {
      adapter: 'ext-comic',
      metadata: { ...meta, title, poster: posterImg },
      videos: [],
      images: [],
      pdfs: [],
      pages,
    };
  }

  // Catalog
  const pages: PageLink[] = [];
  const seenPages = new Set<string>();
  for (const m of html.matchAll(/<a[^>]+href="([^"]*\/library\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = resolveUrlSafe(m[1], url);
    if (!href || href === url || seenPages.has(href)) continue;
    const imgMatch = m[2].match(/<img\b[^>]*>/i);
    const thumb = imgMatch
      ? resolveUrlSafe(getAttr(imgMatch[0], 'data-src') || getAttr(imgMatch[0], 'src'), url)
      : undefined;
    const tMatch = m[2].match(/class="[^"]*manga-card__title[^"]*"[^>]*>([\s\S]*?)<\//i) || m[2].match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const title =
      (tMatch ? stripTags(tMatch[1]) : '') ||
      getAttr(m[0], 'title') ||
      (imgMatch ? getAttr(imgMatch[0], 'alt') : '') ||
      '';
    if (!title || title.length < 2) continue;
    const typeMatch = m[2].match(/class="[^"]*book-type[^"]*"[^>]*>([\s\S]*?)<\//i);
    const kind = typeMatch ? stripTags(typeMatch[1]) || undefined : undefined;
    seenPages.add(href);
    pages.push({
      id: makeMediaId(href),
      url: href,
      title,
      subtitle: kind,
      thumbnail: thumb,
      source: 'TMO',
      kind,
    });
  }

  return {
    adapter: 'ext-comic',
    metadata: meta,
    videos: [],
    images: [],
    pdfs: [],
    pages,
    nextPageUrl: findNextPageUrl(html, url),
  };
}

// ─── 6. GENERIC FALLBACK ─────────────────────────────────────────────────────

function extractGeneric(url: string, html: string): ExtractionResult {
  const meta = extractBaseMetadata(url, html);
  const videos: MediaItem[] = [];
  const images: MediaItem[] = [];
  const pdfs: MediaItem[] = [];
  const seen = new Set<string>();

  for (const m of html.matchAll(/<(?:video|source|iframe)\b[^>]*>/gi)) {
    const src = resolveUrlSafe(getAttr(m[0], 'src') || getAttr(m[0], 'data-src'), url);
    if (!src || seen.has(src)) continue;
    seen.add(src);
    const isIframe = /^<iframe/i.test(m[0]);
    videos.push({
      id: makeMediaId(src),
      type: 'video',
      url: src,
      title: getAttr(m[0], 'title') || (isIframe ? 'Reproductor embebido' : 'Video'),
      isEmbed: isIframe,
    });
  }
  for (const m of html.matchAll(/<a[^>]+href="([^"]+\.pdf(?:\?[^"]*)?)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const src = resolveUrlSafe(m[1], url);
    if (!src || seen.has(src)) continue;
    seen.add(src);
    pdfs.push({
      id: makeMediaId(src),
      type: 'pdf',
      url: src,
      title: stripTags(m[2]) || 'Documento PDF',
      mimeType: 'application/pdf',
    });
  }
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const src = resolveUrlSafe(getAttr(m[0], 'data-src') || getAttr(m[0], 'src'), url);
    if (!src || seen.has(src)) continue;
    seen.add(src);
    images.push({
      id: makeMediaId(src),
      type: 'image',
      url: src,
      title: getAttr(m[0], 'alt') || 'Imagen',
    });
    if (images.length >= 60) break;
  }

  return {
    adapter: 'generic',
    metadata: meta,
    videos,
    images,
    pdfs,
    pages: [],
  };
}

// ─── ROUTER + IN-MEMORY CACHE ────────────────────────────────────────────────

const extractCache = new Map<string, { data: ExtractionResult; expiresAt: number }>();
const EXTRACT_TTL_MS = 4 * 60 * 1000;

export function extractFromHtmlLocal(url: string, html: string): ExtractionResult {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    host = '';
  }

  if (host === 'animeflv.or.at' || host.endsWith('.animeflv.or.at')) {
    return extractAnimeFlv(url, html);
  }
  if (host === 'jkanime.net' || host.endsWith('.jkanime.net')) {
    return extractJkAnime(url, html);
  }
  if (host.includes('hackstore.')) {
    return extractHackstore(url, html);
  }
  if (host === 'leercapitulo.co' || host.endsWith('.leercapitulo.co')) {
    return extractLeerCapitulo(url, html);
  }
  const vDom = getVaultDomainLocal();
  if (host === vDom || host.endsWith(`.${vDom}`)) {
    return extractVaultComic(url, html);
  }
  return extractGeneric(url, html);
}

export async function fetchAndExtractLocal(
  rawUrl: string,
  opts?: { refresh?: boolean },
): Promise<ExtractionResult> {
  const cleanUrl = rawUrl.trim();
  const now = Date.now();
  if (!opts?.refresh) {
    const cached = extractCache.get(cleanUrl);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18_000);
  let res: Response;
  try {
    res = await fetch(cleanUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': MOBILE_CHROME_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tiempo de espera agotado al conectar con el sitio.');
    }
    throw new Error('Sin conexión a internet o el sitio no responde.');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw new Error(`El sitio respondió con HTTP ${res.status}`);
  }

  const finalUrl = res.url || cleanUrl;
  const ct = (res.headers.get('content-type') || 'text/html').toLowerCase();

  if (ct.includes('pdf') || ct.startsWith('video/') || ct.startsWith('image/')) {
    const kind = ct.includes('pdf') ? 'pdf' : ct.startsWith('video/') ? 'video' : 'image';
    const item: MediaItem = {
      id: makeMediaId(finalUrl),
      type: kind,
      url: finalUrl,
      title: finalUrl.split('/').pop()?.split('?')[0] || kind,
      mimeType: ct.split(';')[0],
      isEmbed: kind === 'video' ? false : undefined,
    };
    return {
      adapter: 'direct-media',
      metadata: { title: item.title || 'Media', sourceUrl: finalUrl },
      videos: kind === 'video' ? [item] : [],
      images: kind === 'image' ? [item] : [],
      pdfs: kind === 'pdf' ? [item] : [],
      pages: [],
    };
  }

  const html = await res.text();
  const parsed = extractFromHtmlLocal(finalUrl, html);
  if (extractCache.size > 150) {
    const oldestKey = extractCache.keys().next().value;
    if (oldestKey) extractCache.delete(oldestKey);
  }
  extractCache.set(cleanUrl, { data: parsed, expiresAt: now + EXTRACT_TTL_MS });
  return parsed;
}
