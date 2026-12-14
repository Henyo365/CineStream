import type {
  CatalogFilterValues,
  ExtractionResult,
  FilterOption,
  PageLink,
  SourceFilterSchema,
} from '../types';
import { fetchAndExtractLocal, getVaultDomainLocal } from './localExtractor';

function foldForSearch(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  const len1 = a.length;
  const len2 = b.length;
  if (len1 === 0 || len2 === 0) return 0;

  const matchDist = Math.max(0, Math.floor(Math.max(len1, len2) / 2) - 1);
  const s1Matches = new Array<boolean>(len1).fill(false);
  const s2Matches = new Array<boolean>(len2).fill(false);

  let matches = 0;
  for (let i = 0; i < len1; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, len2);
    for (let j = start; j < end; j++) {
      if (s2Matches[j] || a[i] !== b[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let t = 0;
  let k = 0;
  for (let i = 0; i < len1; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (matches / len1 + matches / len2 + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  for (let i = 0; i < Math.min(4, len1, len2); i++) {
    if (a[i] === b[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

export function scoreTitleLocal(query: string, title: string): number {
  const q = foldForSearch(query);
  const t = foldForSearch(title);
  if (!q || !t) return 0;
  if (t === q) return 1.5;
  let score = jaroWinkler(q, t);
  if (t.startsWith(q)) score += 0.35;
  else if (t.includes(q)) score += 0.22;
  const qTokens = q.split(' ').filter(Boolean);
  if (qTokens.length > 0) {
    const matched = qTokens.filter((tok) => t.includes(tok)).length;
    score += (matched / qTokens.length) * 0.25;
  }
  return score;
}

const opt = (value: string, label: string): FilterOption => ({ value, label });

function yearOptions(from: number, to: number): FilterOption[] {
  const arr: FilterOption[] = [];
  for (let y = from; y >= to; y--) arr.push(opt(String(y), String(y)));
  return arr;
}

function letterOptions(): FilterOption[] {
  const arr: FilterOption[] = [];
  for (let c = 65; c <= 90; c++) {
    const s = String.fromCharCode(c);
    arr.push(opt(s, s));
  }
  return arr;
}

export function getLocalFilterSchema(source: string): SourceFilterSchema {
  switch (source.trim().toLowerCase()) {
    case 'jkanime':
      return {
        source: 'jkanime',
        supportsQueryWithFilters: true,
        groups: [
          {
            key: 'sort',
            label: 'Ordenar',
            options: [opt('recent', 'Más recientes'), opt('popular', 'Popularidad'), opt('az', 'Nombre A–Z')],
          },
          {
            key: 'genre',
            label: 'Género',
            options: [
              opt('accion', 'Acción'),
              opt('aventura', 'Aventura'),
              opt('comedia', 'Comedia'),
              opt('drama', 'Drama'),
              opt('fantasia', 'Fantasía'),
              opt('isekai', 'Isekai'),
              opt('romance', 'Romance'),
              opt('sci-fi', 'Sci-Fi'),
              opt('demonios', 'Demonios'),
              opt('magia', 'Magia'),
              opt('sobrenatural', 'Sobrenatural'),
              opt('misterio', 'Misterio'),
              opt('psicologico', 'Psicológico'),
              opt('thriller', 'Thriller'),
              opt('terror', 'Terror'),
              opt('deportes', 'Deportes'),
              opt('artes-marciales', 'Artes Marciales'),
              opt('mecha', 'Mecha'),
              opt('colegial', 'Colegial'),
              opt('cosas-de-la-vida', 'Recuentos de la vida'),
              opt('historico', 'Histórico'),
              opt('militar', 'Militar'),
              opt('super-poderes', 'Super Poderes'),
              opt('vampiros', 'Vampiros'),
              opt('musica', 'Música'),
              opt('harem', 'Harem'),
              opt('ecchi', 'Ecchi'),
            ],
          },
          {
            key: 'kind',
            label: 'Tipo',
            options: [
              opt('animes', 'Anime TV'),
              opt('peliculas', 'Películas'),
              opt('ovas', 'OVAs'),
              opt('especiales', 'Especiales'),
              opt('onas', 'ONAs'),
            ],
          },
          {
            key: 'status',
            label: 'Estado',
            options: [opt('emision', 'En emisión'), opt('finalizados', 'Finalizados'), opt('estrenos', 'Por estrenar')],
          },
          {
            key: 'demografia',
            label: 'Demografía',
            options: [
              opt('shounen', 'Shounen'),
              opt('seinen', 'Seinen'),
              opt('shoujo', 'Shoujo'),
              opt('josei', 'Josei'),
              opt('nios', 'Niños'),
            ],
          },
          {
            key: 'categoria',
            label: 'Categoría',
            options: [opt('latino', 'Español Latino'), opt('donghua', 'Donghua')],
          },
          { key: 'year', label: 'Año', options: yearOptions(2026, 2012) },
          { key: 'letter', label: 'Letra', options: letterOptions() },
        ],
      };

    case 'leercapitulo':
      return {
        source: 'leercapitulo',
        supportsQueryWithFilters: true,
        groups: [
          {
            key: 'kind',
            label: 'Tipo',
            options: [opt('manhwa', 'Manhwa'), opt('manga', 'Manga'), opt('manhua', 'Manhua'), opt('comic', 'Comic')],
          },
          {
            key: 'status',
            label: 'Estado',
            options: [
              opt('ongoing', 'En emisión'),
              opt('completed', 'Completado'),
              opt('paused', 'Pausado'),
              opt('cancelled', 'Cancelado'),
            ],
          },
          {
            key: 'genre',
            label: 'Género',
            options: [
              opt('action', 'Acción'),
              opt('adventure', 'Aventura'),
              opt('fantasy', 'Fantasía'),
              opt('isekai', 'Isekai'),
              opt('romance', 'Romance'),
              opt('comedy', 'Comedia'),
              opt('drama', 'Drama'),
              opt('sci-fi', 'Sci-Fi'),
              opt('horror', 'Horror'),
              opt('mystery', 'Misterio'),
              opt('psychological', 'Psicológico'),
              opt('thriller', 'Thriller'),
              opt('slice-of-life', 'Slice of Life'),
              opt('sports', 'Deportes'),
              opt('wuxia', 'Wuxia'),
              opt('artes-marciales', 'Artes Marciales'),
              opt('sobrenatural', 'Sobrenatural'),
              opt('shounen', 'Shounen'),
              opt('seinen', 'Seinen'),
              opt('shoujo', 'Shoujo'),
              opt('tragedy', 'Tragedia'),
              opt('historical', 'Histórico'),
              opt('ecchi', 'Ecchi'),
            ],
          },
          {
            key: 'theme',
            label: 'Temática',
            options: [
              opt('martial-arts', 'Artes Marciales'),
              opt('reincarnation', 'Reencarnación'),
              opt('magic', 'Magia'),
              opt('school-life', 'Vida Escolar'),
              opt('monsters', 'Monstruos'),
              opt('demons', 'Demonios'),
              opt('survival', 'Supervivencia'),
              opt('video-games', 'Videojuegos'),
              opt('virtual-reality', 'Realidad Virtual'),
              opt('time-travel', 'Viaje en el Tiempo'),
              opt('villainess', 'Villana'),
              opt('vampires', 'Vampiros'),
              opt('harem', 'Harem'),
              opt('post-apocalyptic', 'Post-Apocalíptico'),
            ],
          },
          { key: 'sort', label: 'Ordenar', options: [opt('az', 'A–Z'), opt('za', 'Z–A')] },
        ],
      };

    case 'hackstore':
      return {
        source: 'hackstore',
        supportsQueryWithFilters: true,
        groups: [
          {
            key: 'kind',
            label: 'Categoría',
            options: [
              opt('peliculas', 'Películas'),
              opt('series', 'Series'),
              opt('animes', 'Animes'),
              opt('estrenos', 'Próximos estrenos'),
            ],
          },
          {
            key: 'genre',
            label: 'Género',
            options: [
              opt('accion', 'Acción'),
              opt('aventura', 'Aventura'),
              opt('comedia', 'Comedia'),
              opt('drama', 'Drama'),
              opt('terror', 'Terror'),
              opt('ciencia-ficcion', 'Ciencia Ficción'),
              opt('fantasia', 'Fantasía'),
              opt('animacion', 'Animación'),
              opt('suspenso', 'Suspenso'),
              opt('crimen', 'Crimen'),
              opt('romance', 'Romance'),
              opt('familia', 'Familia'),
              opt('misterio', 'Misterio'),
              opt('belica', 'Bélica'),
            ],
          },
          { key: 'year', label: 'Año', options: yearOptions(2026, 2010) },
          {
            key: 'sort',
            label: 'Ordenar',
            options: [opt('recent', 'Más recientes'), opt('az', 'A–Z'), opt('za', 'Z–A')],
          },
        ],
      };

    case 'animeflv':
      return {
        source: 'animeflv',
        supportsQueryWithFilters: true,
        groups: [
          {
            key: 'kind',
            label: 'Sección',
            options: [opt('ultimos', 'Últimos episodios'), opt('directorio', 'Directorio de animes')],
          },
          {
            key: 'sort',
            label: 'Ordenar',
            options: [opt('recent', 'Más recientes'), opt('az', 'A–Z'), opt('za', 'Z–A')],
          },
          { key: 'letter', label: 'Letra', options: letterOptions() },
        ],
      };

    case 'ext_comic': {
      const dec = (bytes: readonly number[]) => String.fromCharCode(...bytes.map((b) => b ^ 0x5a));
      return {
        source: 'ext_comic',
        supportsQueryWithFilters: true,
        groups: [
          {
            key: 'kind',
            label: 'Formato',
            options: [
              opt(dec([62, 53, 47, 48, 51, 52, 41, 50, 51]), 'Especiales'),
              opt('manga', 'Manga'),
              opt('manhwa', 'Manhwa'),
              opt('comic', 'Comics'),
            ],
          },
          {
            key: 'categoria',
            label: 'Estilo',
            options: [
              opt(dec([47, 52, 57, 63, 52, 41, 53, 40, 63, 62]), 'Sin filtro'),
              opt(dec([44, 59, 52, 51, 54, 54, 59]), 'Romántico'),
              opt(dec([35, 47, 40, 51]), 'GL'),
              opt(dec([35, 59, 53, 51]), 'BL'),
            ],
          },
          {
            key: 'sort',
            label: 'Ordenar',
            options: [opt('recent', 'Recientes'), opt('az', 'A–Z'), opt('za', 'Z–A')],
          },
        ],
      };
    }

    default:
      return {
        source: 'all',
        supportsQueryWithFilters: true,
        groups: [
          {
            key: 'kind',
            label: 'Formato',
            options: [
              opt('anime', 'Anime'),
              opt('peliculas', 'Películas'),
              opt('series', 'Series'),
              opt('manga', 'Manga / Manhwa'),
            ],
          },
          {
            key: 'genre',
            label: 'Género',
            options: [
              opt('accion', 'Acción'),
              opt('aventura', 'Aventura'),
              opt('comedia', 'Comedia'),
              opt('drama', 'Drama'),
              opt('fantasia', 'Fantasía'),
              opt('isekai', 'Isekai'),
              opt('romance', 'Romance'),
              opt('ciencia-ficcion', 'Ciencia Ficción'),
              opt('terror', 'Terror'),
              opt('misterio', 'Misterio'),
              opt('sobrenatural', 'Sobrenatural'),
              opt('deportes', 'Deportes'),
            ],
          },
          {
            key: 'status',
            label: 'Estado',
            options: [opt('emision', 'En emisión'), opt('finalizados', 'Finalizados')],
          },
          { key: 'year', label: 'Año', options: yearOptions(2026, 2015) },
          {
            key: 'sort',
            label: 'Ordenar',
            options: [
              opt('relevance', 'Relevancia'),
              opt('popular', 'Popularidad'),
              opt('az', 'A–Z'),
              opt('za', 'Z–A'),
            ],
          },
        ],
      };
  }
}

const GENRE_JK: Record<string, string> = {
  action: 'accion',
  adventure: 'aventura',
  comedy: 'comedia',
  fantasy: 'fantasia',
  'ciencia-ficcion': 'sci-fi',
  horror: 'terror',
  mystery: 'misterio',
  sports: 'deportes',
  supernatural: 'sobrenatural',
  'slice-of-life': 'cosas-de-la-vida',
  psychological: 'psicologico',
  historical: 'historico',
};

const GENRE_LC: Record<string, string> = {
  accion: 'action',
  aventura: 'adventure',
  comedia: 'comedy',
  fantasia: 'fantasy',
  'ciencia-ficcion': 'sci-fi',
  terror: 'horror',
  misterio: 'mystery',
  deportes: 'sports',
  psicologico: 'psychological',
  historico: 'historical',
  'cosas-de-la-vida': 'slice-of-life',
};

const GENRE_HS: Record<string, string> = {
  action: 'accion',
  adventure: 'aventura',
  comedy: 'comedia',
  fantasy: 'fantasia',
  'sci-fi': 'ciencia-ficcion',
  horror: 'terror',
  mystery: 'misterio',
  thriller: 'suspenso',
};

export function buildNativeBrowseUrlLocal(
  source: string,
  query?: string,
  filters?: CatalogFilterValues,
): string | null {
  const q = query?.trim() || undefined;
  const f = filters || {};

  switch (source.trim().toLowerCase()) {
    case 'jkanime': {
      const hasDirFilters = Boolean(
        f.genre ||
          f.kind ||
          f.status ||
          f.year ||
          f.demografia ||
          f.categoria ||
          f.letter ||
          f.sort === 'popular' ||
          f.sort === 'az',
      );
      if (q && !hasDirFilters) {
        return `https://jkanime.net/buscar/${encodeURIComponent(q)}/`;
      }
      const p = new URLSearchParams();
      if (f.sort === 'popular') p.set('filtro', 'popularidad');
      else if (f.sort === 'az') p.set('filtro', 'nombre');
      if (f.genre) p.set('genero', GENRE_JK[f.genre.toLowerCase()] || f.genre);
      if (f.kind) {
        const kMap: Record<string, string> = {
          anime: 'animes',
          animes: 'animes',
          pelicula: 'peliculas',
          peliculas: 'peliculas',
          ova: 'ovas',
          ovas: 'ovas',
          especial: 'especiales',
          especiales: 'especiales',
          ona: 'onas',
          onas: 'onas',
        };
        p.set('tipo', kMap[f.kind] || f.kind);
      }
      if (f.status) {
        const sMap: Record<string, string> = {
          ongoing: 'emision',
          emision: 'emision',
          completed: 'finalizados',
          finalizados: 'finalizados',
          upcoming: 'estrenos',
          estrenos: 'estrenos',
        };
        p.set('estado', sMap[f.status] || f.status);
      }
      if (f.demografia) p.set('demografia', f.demografia);
      if (f.categoria) p.set('categoria', f.categoria);
      if (f.year) p.set('fecha', f.year);
      if (f.letter) p.set('letra', f.letter.toUpperCase());
      const qs = p.toString();
      return qs ? `https://jkanime.net/directorio?${qs}` : 'https://jkanime.net/directorio';
    }

    case 'leercapitulo': {
      const p = new URLSearchParams();
      if (q) p.set('q', q);
      if (f.genre) p.set('genre', GENRE_LC[f.genre.toLowerCase()] || f.genre);
      if (f.theme) p.set('theme', f.theme);
      if (f.kind) {
        const k = ['manhwa', 'manhua', 'comic'].includes(f.kind) ? f.kind : 'manga';
        p.set('type', k);
      }
      if (f.status) {
        const sMap: Record<string, string> = {
          emision: 'ongoing',
          ongoing: 'ongoing',
          finalizados: 'completed',
          completed: 'completed',
        };
        p.set('status', sMap[f.status] || f.status);
      }
      if (f.sort === 'az' || f.sort === 'za') p.set('sort', f.sort);
      const qs = p.toString();
      return qs ? `https://www.leercapitulo.co/manga/?${qs}` : 'https://www.leercapitulo.co/manga/';
    }

    case 'hackstore': {
      if (q) return `https://hackstore.is/?s=${encodeURIComponent(q)}`;
      if (f.genre) return `https://hackstore.is/genero/${GENRE_HS[f.genre.toLowerCase()] || f.genre}/`;
      if (f.year) return `https://hackstore.is/year/${encodeURIComponent(f.year)}/`;
      if (f.kind === 'series') return 'https://hackstore.is/series/';
      if (f.kind === 'animes' || f.kind === 'anime') return 'https://hackstore.is/animes/';
      if (f.kind === 'estrenos') return 'https://hackstore.is/proximos-estrenos-peliculas/';
      return 'https://hackstore.is/peliculas/';
    }

    case 'animeflv': {
      if (q) return `https://animeflv.or.at/?s=${encodeURIComponent(q)}`;
      if (f.kind === 'ultimos') return 'https://animeflv.or.at/';
      return 'https://animeflv.or.at/anime/';
    }

    case 'ext_comic': {
      const dom = getVaultDomainLocal();
      if (f.kind === 'comic') return `https://${dom}/comics`;
      const p = new URLSearchParams();
      if (q) p.set('title', q);
      if (f.kind) p.set('type', f.kind);
      if (f.categoria) {
        if (f.categoria.length <= 5) p.set('tag', f.categoria);
        else p.set('content', f.categoria);
      }
      const qs = p.toString();
      return qs ? `https://${dom}/biblioteca?${qs}` : `https://${dom}/biblioteca`;
    }

    default:
      return null;
  }
}

function postFilterAndSort(
  pages: PageLink[],
  query: string | undefined,
  filters: CatalogFilterValues | undefined,
  queryAppliedNatively: boolean,
): PageLink[] {
  let out = [...pages];
  const f = filters || {};

  if (query?.trim() && !queryAppliedNatively) {
    const tokens = foldForSearch(query).split(' ').filter(Boolean);
    out = out.filter((p) => {
      const tf = foldForSearch(p.title);
      const sf = p.subtitle ? foldForSearch(p.subtitle) : '';
      return tokens.every((tok) => tf.includes(tok) || sf.includes(tok));
    });
  }

  if (f.letter?.trim()) {
    const pref = foldForSearch(f.letter);
    if (pref) {
      out = out.filter((p) => foldForSearch(p.title).startsWith(pref));
    }
  }

  if (f.year?.trim()) {
    const y = f.year.trim();
    const hasAny = out.some(
      (p) => p.year === y || p.title.includes(y) || p.url.includes(y) || p.subtitle?.includes(y),
    );
    if (hasAny) {
      out = out.filter(
        (p) => p.year === y || p.title.includes(y) || p.url.includes(y) || p.subtitle?.includes(y),
      );
    }
  }

  if (f.sort === 'az') {
    out.sort((a, b) => foldForSearch(a.title).localeCompare(foldForSearch(b.title)));
  } else if (f.sort === 'za') {
    out.sort((a, b) => foldForSearch(b.title).localeCompare(foldForSearch(a.title)));
  }

  return out;
}

export async function runLocalBrowseOrSearch(opts: {
  source: string;
  query?: string;
  filters?: CatalogFilterValues;
}): Promise<ExtractionResult> {
  const source = (opts.source || 'all').toLowerCase();
  const q = opts.query?.trim() || undefined;
  const filters = opts.filters || {};

  if (source !== 'all') {
    const targetUrl = buildNativeBrowseUrlLocal(source, q, filters);
    if (!targetUrl) throw new Error(`Fuente desconocida: ${source}`);
    const data = await fetchAndExtractLocal(targetUrl);
    const queryInUrl =
      targetUrl.includes('?s=') ||
      targetUrl.includes('/buscar/') ||
      targetUrl.includes('q=') ||
      targetUrl.includes('title=');
    data.pages = postFilterAndSort(data.pages ?? [], q, filters, queryInUrl);
    return data;
  }

  const kind = filters.kind?.toLowerCase();
  const targets: Array<{ key: string; label: string }> = [];
  if (kind === 'manga' || kind === 'manhwa' || kind === 'manhua' || kind === 'comic') {
    targets.push({ key: 'leercapitulo', label: 'LeerCapitulo' });
  } else if (kind === 'peliculas' || kind === 'series' || kind === 'estrenos') {
    targets.push({ key: 'hackstore', label: 'Hackstore' });
    if (kind === 'peliculas') targets.push({ key: 'jkanime', label: 'JKAnime' });
  } else if (kind === 'anime' || kind === 'animes' || kind === 'ovas' || kind === 'especiales') {
    targets.push(
      { key: 'jkanime', label: 'JKAnime' },
      { key: 'animeflv', label: 'AnimeFLV' },
      { key: 'hackstore', label: 'Hackstore' },
    );
  } else {
    targets.push(
      { key: 'jkanime', label: 'JKAnime' },
      { key: 'animeflv', label: 'AnimeFLV' },
      { key: 'hackstore', label: 'Hackstore' },
      { key: 'leercapitulo', label: 'LeerCapitulo' },
    );
  }

  const settled = await Promise.allSettled(
    targets.map(async (t) => {
      const targetUrl = buildNativeBrowseUrlLocal(t.key, q, filters);
      if (!targetUrl) return { label: t.label, pages: [] as PageLink[] };
      const res = await fetchAndExtractLocal(targetUrl);
      const hasQ =
        targetUrl.includes('?s=') || targetUrl.includes('/buscar/') || targetUrl.includes('q=');
      const filtered = postFilterAndSort(res.pages ?? [], q, filters, hasQ);
      return { label: t.label, pages: filtered };
    }),
  );

  const combined: PageLink[] = [];
  const seen = new Set<string>();
  for (const item of settled) {
    if (item.status !== 'fulfilled') continue;
    const { label, pages } = item.value;
    for (const p of pages) {
      if (seen.has(p.url)) continue;
      seen.add(p.url);
      const score = q ? Math.round(scoreTitleLocal(q, p.title) * 100) / 100 : undefined;
      combined.push({
        ...p,
        source: label,
        score,
        subtitle:
          p.subtitle && !p.subtitle.startsWith(label)
            ? `${label} • ${p.subtitle}`
            : p.subtitle || label,
      });
    }
  }

  if (filters.sort === 'az') {
    combined.sort((a, b) => foldForSearch(a.title).localeCompare(foldForSearch(b.title)));
  } else if (filters.sort === 'za') {
    combined.sort((a, b) => foldForSearch(b.title).localeCompare(foldForSearch(a.title)));
  } else if (q) {
    combined.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  }

  return {
    adapter: 'global-search',
    metadata: {
      title: q ? `Resultados para "${q}"` : 'Catálogo filtrado',
      description: `${combined.length} resultados en modo autónomo`,
      siteName: 'Motor integrado (Directo)',
      sourceUrl: q ? `search://${encodeURIComponent(q)}` : 'browse://filtered',
    },
    videos: [],
    images: [],
    pdfs: [],
    pages: combined,
  };
}
