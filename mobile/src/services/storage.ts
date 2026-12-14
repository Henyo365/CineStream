import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { isVaultUrl, type FixedSource } from '../sources';
import type { GridDensity, HistoryEntry } from '../types';
import {
  ensureMobileRustEngine,
  getMobileEmbeddedRustUrl,
  isMobileEmbeddedRustUrl,
} from './rustNative';

export { ensureMobileRustEngine, getMobileEmbeddedRustUrl, isMobileEmbeddedRustUrl };

const BACKEND_URL_KEY = '@youanime/backend_url';
const RUST_MIGRATION_KEY = '@youanime/migrated_rust_v250';
const HISTORY_KEY = '@youanime/history';
const FAVORITES_KEY = '@youanime/favorites';
const WATCHED_KEY = '@youanime/watched';
const PROGRESS_KEY = '@youanime/progress';
const CUSTOM_SOURCES_KEY = '@youanime/custom_sources';
const ACCESS_PIN_KEY = '@youanime/access_pin';
const RECENT_SEARCHES_KEY = '@youanime/recent_searches';
const GRID_DENSITY_KEY = '@youanime/grid_density';
const READER_PREFS_KEY = '@youanime/reader_prefs';
const MANGA_PAGE_PROGRESS_KEY = '@youanime/manga_page_progress';

export const STANDALONE_BACKEND_URL = 'local';
const LEGACY_PLACEHOLDER_URL = 'http://192.168.1.100:3001';

export function isStandaloneBackend(url?: string | null): boolean {
  if (Platform.OS === 'web') return false;
  const clean = (url ?? '').trim().toLowerCase();
  return !clean || clean === STANDALONE_BACKEND_URL || clean === 'direct';
}

export function getDesktopEmbeddedBackendUrl(): string | null {
  if (Platform.OS !== 'web' || typeof globalThis.window === 'undefined') return null;
  const w = globalThis.window as unknown as {
    __CINESTREAM_LOCAL_BACKEND__?: unknown;
  };
  if (typeof w.__CINESTREAM_LOCAL_BACKEND__ === 'string') {
    const trimmed = w.__CINESTREAM_LOCAL_BACKEND__.trim().replace(/\/+$/, '');
    if (trimmed) return trimmed;
  }
  return null;
}

export function isDesktopApp(): boolean {
  if (Platform.OS !== 'web' || typeof globalThis.window === 'undefined') return false;
  const w = globalThis.window as unknown as {
    __CINESTREAM_DESKTOP__?: unknown;
  };
  return Boolean(w.__CINESTREAM_DESKTOP__ || getDesktopEmbeddedBackendUrl());
}

function resolveDefaultBackendUrl(): string {
  if (Platform.OS === 'web') {
    const desktopUrl = getDesktopEmbeddedBackendUrl();
    if (desktopUrl) return desktopUrl;
    if (typeof globalThis.window !== 'undefined') {
      const { protocol, hostname, port, origin } = globalThis.window.location;
      if (hostname === 'localhost' || hostname === '127.0.0.1') {
        return `${protocol}//${hostname}:3001`;
      }
      if (origin && port !== '8081') {
        return origin;
      }
    }
    return 'http://localhost:3001';
  }
  // On Android / iOS, run 100% standalone on-device by default (zero server URL required!)
  return STANDALONE_BACKEND_URL;
}

export const DEFAULT_BACKEND_URL = resolveDefaultBackendUrl();

export interface WatchProgress {
  position: number;
  duration: number;
  updatedAt: number;
  title?: string;
  thumbnail?: string;
}

export function isLocalOnDeviceBackend(url?: string | null): boolean {
  if (Platform.OS === 'web') return Boolean(getDesktopEmbeddedBackendUrl());
  return isStandaloneBackend(url) || isMobileEmbeddedRustUrl(url ?? undefined);
}

export async function loadBackendUrl(): Promise<string> {
  const desktopUrl = getDesktopEmbeddedBackendUrl();
  const saved = await AsyncStorage.getItem(BACKEND_URL_KEY);
  if (desktopUrl) {
    // In Desktop mode, always follow the live embedded engine port unless user set a remote server
    if (!saved || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(saved)) {
      return desktopUrl;
    }
  }
  if (Platform.OS !== 'web') {
    // Boot embedded 100% native Rust engine on Android when available
    const mobileRustUrl = await ensureMobileRustEngine();
    const migrated = await AsyncStorage.getItem(RUST_MIGRATION_KEY);
    if (!migrated) {
      await AsyncStorage.setItem(RUST_MIGRATION_KEY, '1');
      if (mobileRustUrl) {
        await AsyncStorage.setItem(BACKEND_URL_KEY, STANDALONE_BACKEND_URL);
        return mobileRustUrl;
      }
    }
    const trimmed = (saved ?? '').trim();
    if (
      !trimmed ||
      trimmed === STANDALONE_BACKEND_URL ||
      trimmed === 'direct' ||
      trimmed === LEGACY_PLACEHOLDER_URL ||
      /^http:\/\/127\.0\.0\.1:\d+\/?$/i.test(trimmed)
    ) {
      return mobileRustUrl || STANDALONE_BACKEND_URL;
    }
    return trimmed;
  }
  return saved || DEFAULT_BACKEND_URL;
}

export async function saveBackendUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(BACKEND_URL_KEY, url.trim().replace(/\/+$/, ''));
}

export async function loadHistory(): Promise<HistoryEntry[]> {
  const raw = await AsyncStorage.getItem(HISTORY_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as HistoryEntry[];
  } catch {
    return [];
  }
}

export async function addHistoryEntry(entry: HistoryEntry): Promise<HistoryEntry[]> {
  const current = await loadHistory();
  const filtered = current.filter((item) => item.url !== entry.url);
  const next = [entry, ...filtered].slice(0, 30);
  await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  return next;
}

export async function clearHistory(): Promise<void> {
  await AsyncStorage.removeItem(HISTORY_KEY);
}

export async function removeHistoryEntry(url: string): Promise<HistoryEntry[]> {
  const current = await loadHistory();
  const next = current.filter((item) => item.url !== url);
  await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  return next;
}

export async function loadFavorites(): Promise<HistoryEntry[]> {
  const raw = await AsyncStorage.getItem(FAVORITES_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as HistoryEntry[];
  } catch {
    return [];
  }
}

export async function toggleFavorite(entry: HistoryEntry): Promise<HistoryEntry[]> {
  const current = await loadFavorites();
  const exists = current.some((item) => item.url === entry.url);
  const next = exists
    ? current.filter((item) => item.url !== entry.url)
    : [entry, ...current];
  await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
  return next;
}

export async function saveFavoritesList(list: HistoryEntry[]): Promise<void> {
  await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(list));
}

export async function loadWatchedEpisodes(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(WATCHED_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as string[];
  } catch {
    return [];
  }
}

export async function markEpisodeWatched(url: string): Promise<string[]> {
  const current = await loadWatchedEpisodes();
  if (current.includes(url)) return current;
  const next = [url, ...current].slice(0, 500);
  await AsyncStorage.setItem(WATCHED_KEY, JSON.stringify(next));
  return next;
}

export async function toggleEpisodeWatched(url: string): Promise<string[]> {
  const current = await loadWatchedEpisodes();
  const next = current.includes(url)
    ? current.filter((u) => u !== url)
    : [url, ...current].slice(0, 500);
  await AsyncStorage.setItem(WATCHED_KEY, JSON.stringify(next));
  return next;
}

export async function loadPlaybackProgress(): Promise<Record<string, WatchProgress>> {
  const raw = await AsyncStorage.getItem(PROGRESS_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, WatchProgress>;
  } catch {
    return {};
  }
}

export async function savePlaybackProgress(
  url: string,
  position: number,
  duration: number,
  meta?: { title?: string; thumbnail?: string },
): Promise<void> {
  if (!url || duration <= 0) return;
  const current = await loadPlaybackProgress();
  const prev = current[url];
  current[url] = {
    position,
    duration,
    updatedAt: Date.now(),
    title: meta?.title ?? prev?.title,
    thumbnail: meta?.thumbnail ?? prev?.thumbnail,
  };
  // Keep only the 100 most recently updated items
  const entries = Object.entries(current);
  if (entries.length > 100) {
    entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    const trimmed = Object.fromEntries(entries.slice(0, 100));
    await AsyncStorage.setItem(PROGRESS_KEY, JSON.stringify(trimmed));
    return;
  }
  await AsyncStorage.setItem(PROGRESS_KEY, JSON.stringify(current));
}

export async function removePlaybackProgress(url: string): Promise<void> {
  const current = await loadPlaybackProgress();
  if (!(url in current)) return;
  delete current[url];
  await AsyncStorage.setItem(PROGRESS_KEY, JSON.stringify(current));
}

export async function loadAccessPin(): Promise<string> {
  return (await AsyncStorage.getItem(ACCESS_PIN_KEY)) || '';
}

export async function saveAccessPin(pin: string): Promise<void> {
  await AsyncStorage.setItem(ACCESS_PIN_KEY, pin.trim());
}

export async function loadCustomSources(): Promise<FixedSource[]> {
  const raw = await AsyncStorage.getItem(CUSTOM_SOURCES_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as FixedSource[];
  } catch {
    return [];
  }
}

export async function saveCustomSources(sources: FixedSource[]): Promise<void> {
  await AsyncStorage.setItem(CUSTOM_SOURCES_KEY, JSON.stringify(sources));
}

export async function loadRecentSearches(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(RECENT_SEARCHES_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as string[];
  } catch {
    return [];
  }
}

export async function addRecentSearch(query: string): Promise<string[]> {
  const clean = query.trim();
  if (!clean || /^https?:\/\//i.test(clean)) return loadRecentSearches();
  const current = await loadRecentSearches();
  const next = [
    clean,
    ...current.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, 10);
  await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  return next;
}

export async function clearRecentSearches(): Promise<void> {
  await AsyncStorage.removeItem(RECENT_SEARCHES_KEY);
}

export async function loadGridDensity(): Promise<GridDensity> {
  const raw = await AsyncStorage.getItem(GRID_DENSITY_KEY);
  if (raw === 'compact' || raw === 'normal' || raw === 'large') return raw;
  return 'normal';
}

export async function saveGridDensity(density: GridDensity): Promise<void> {
  await AsyncStorage.setItem(GRID_DENSITY_KEY, density);
}

export interface LibraryBackupPayload {
  app: 'CineStream';
  version: number;
  exportedAt: string;
  favorites: HistoryEntry[];
  watched: string[];
  progress: Record<string, WatchProgress>;
  customSources: FixedSource[];
}

export async function exportLibraryBackup(includeVault = false): Promise<string> {
  const [favorites, watched, progress, customSources] = await Promise.all([
    loadFavorites(),
    loadWatchedEpisodes(),
    loadPlaybackProgress(),
    loadCustomSources(),
  ]);
  const filterUrl = (u?: string) => includeVault || !isVaultUrl(u);
  const safeProgress: Record<string, WatchProgress> = {};
  for (const [k, v] of Object.entries(progress)) {
    if (filterUrl(k)) safeProgress[k] = v;
  }
  const payload: LibraryBackupPayload = {
    app: 'CineStream',
    version: 1,
    exportedAt: new Date().toISOString(),
    favorites: favorites.filter((f) => filterUrl(f.url)),
    watched: watched.filter((u) => filterUrl(u)),
    progress: safeProgress,
    customSources: customSources.filter((s) => filterUrl(s.url)),
  };
  return JSON.stringify(payload, null, 2);
}

export async function importLibraryBackup(
  rawJson: string,
): Promise<{ favoritesCount: number; watchedCount: number }> {
  const parsed = JSON.parse(rawJson) as Partial<LibraryBackupPayload>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('El respaldo JSON no es válido.');
  }

  const [existingFavs, existingWatched, existingProgress, existingCustom] = await Promise.all([
    loadFavorites(),
    loadWatchedEpisodes(),
    loadPlaybackProgress(),
    loadCustomSources(),
  ]);

  let nextFavs = existingFavs;
  if (Array.isArray(parsed.favorites)) {
    const map = new Map<string, HistoryEntry>();
    for (const f of [...parsed.favorites, ...existingFavs]) {
      if (f && typeof f.url === 'string' && f.url.trim()) {
        if (!map.has(f.url)) map.set(f.url, f);
      }
    }
    nextFavs = Array.from(map.values()).slice(0, 300);
    await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(nextFavs));
  }

  let nextWatched = existingWatched;
  if (Array.isArray(parsed.watched)) {
    const set = new Set<string>([
      ...parsed.watched.filter((u): u is string => typeof u === 'string'),
      ...existingWatched,
    ]);
    nextWatched = Array.from(set).slice(0, 500);
    await AsyncStorage.setItem(WATCHED_KEY, JSON.stringify(nextWatched));
  }

  if (parsed.progress && typeof parsed.progress === 'object') {
    const merged: Record<string, WatchProgress> = { ...existingProgress };
    for (const [k, v] of Object.entries(parsed.progress)) {
      if (v && typeof v.duration === 'number' && typeof v.position === 'number') {
        if (!merged[k] || (v.updatedAt || 0) > (merged[k].updatedAt || 0)) {
          merged[k] = v;
        }
      }
    }
    await AsyncStorage.setItem(PROGRESS_KEY, JSON.stringify(merged));
  }

  if (Array.isArray(parsed.customSources)) {
    const seen = new Set(existingCustom.map((s) => s.url));
    const mergedCustom = [...existingCustom];
    for (const s of parsed.customSources) {
      if (s && typeof s.url === 'string' && !seen.has(s.url)) {
        mergedCustom.push(s);
        seen.add(s.url);
      }
    }
    await AsyncStorage.setItem(CUSTOM_SOURCES_KEY, JSON.stringify(mergedCustom));
  }

  return { favoritesCount: nextFavs.length, watchedCount: nextWatched.length };
}

export type MangaReadingMode = 'continuous' | 'paged-ltr' | 'paged-rtl';
export type MangaFitMode = 'width' | 'contain' | 'original';
export type MangaThemeMode = 'normal' | 'night' | 'dark';

export interface MangaReaderPrefs {
  readingMode: MangaReadingMode;
  fitMode: MangaFitMode;
  themeMode: MangaThemeMode;
  brightness: number; // 0.45..1.0
  showPageHud: boolean;
}

export const DEFAULT_MANGA_READER_PREFS: MangaReaderPrefs = {
  readingMode: 'continuous',
  fitMode: 'width',
  themeMode: 'normal',
  brightness: 1,
  showPageHud: true,
};

export async function loadMangaReaderPrefs(): Promise<MangaReaderPrefs> {
  try {
    const raw = await AsyncStorage.getItem(READER_PREFS_KEY);
    if (!raw) return DEFAULT_MANGA_READER_PREFS;
    const parsed = JSON.parse(raw) as Partial<MangaReaderPrefs>;
    return {
      readingMode:
        parsed.readingMode === 'paged-ltr' || parsed.readingMode === 'paged-rtl'
          ? parsed.readingMode
          : 'continuous',
      fitMode:
        parsed.fitMode === 'contain' || parsed.fitMode === 'original' ? parsed.fitMode : 'width',
      themeMode:
        parsed.themeMode === 'night' || parsed.themeMode === 'dark' ? parsed.themeMode : 'normal',
      brightness:
        typeof parsed.brightness === 'number'
          ? Math.min(1, Math.max(0.45, parsed.brightness))
          : 1,
      showPageHud: typeof parsed.showPageHud === 'boolean' ? parsed.showPageHud : true,
    };
  } catch {
    return DEFAULT_MANGA_READER_PREFS;
  }
}

export async function saveMangaReaderPrefs(prefs: MangaReaderPrefs): Promise<void> {
  await AsyncStorage.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
}

export async function loadMangaPageProgress(chapterUrl: string): Promise<number> {
  if (!chapterUrl) return 1;
  try {
    const raw = await AsyncStorage.getItem(MANGA_PAGE_PROGRESS_KEY);
    if (!raw) return 1;
    const map = JSON.parse(raw) as Record<string, { page: number; updatedAt: number }>;
    const saved = map[chapterUrl];
    return saved && Number.isFinite(saved.page) && saved.page >= 1 ? Math.floor(saved.page) : 1;
  } catch {
    return 1;
  }
}

export async function saveMangaPageProgress(chapterUrl: string, page: number): Promise<void> {
  if (!chapterUrl || !Number.isFinite(page) || page < 1) return;
  try {
    const raw = await AsyncStorage.getItem(MANGA_PAGE_PROGRESS_KEY);
    const map: Record<string, { page: number; updatedAt: number }> = raw
      ? (JSON.parse(raw) as Record<string, { page: number; updatedAt: number }>)
      : {};
    map[chapterUrl] = { page: Math.floor(page), updatedAt: Date.now() };
    const entries = Object.entries(map)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, 120);
    await AsyncStorage.setItem(MANGA_PAGE_PROGRESS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage errors
  }
}
