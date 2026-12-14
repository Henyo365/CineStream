import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { buildProxyUrl, extractMediaFromUrl, isStandaloneBackend } from '../services/api';
import {
  DEFAULT_MANGA_READER_PREFS,
  loadMangaPageProgress,
  loadMangaReaderPrefs,
  saveMangaPageProgress,
  saveMangaReaderPrefs,
  type MangaFitMode,
  type MangaReaderPrefs,
  type MangaReadingMode,
  type MangaThemeMode,
} from '../services/storage';
import type { MediaItem, PageLink } from '../types';

const MOBILE_READER_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const WIDTH_PRESETS = [680, 900, 1140];
const BRIGHTNESS_STEPS = [0.55, 0.7, 0.85, 1.0];

function inferOriginSafe(raw?: string): string {
  if (!raw) return 'https://www.leercapitulo.co/';
  try {
    return `${new URL(raw).origin}/`;
  } catch {
    return 'https://www.leercapitulo.co/';
  }
}

function getCssFilter(themeMode: MangaThemeMode, brightness: number): string {
  const b = Math.min(1, Math.max(0.45, brightness));
  if (themeMode === 'night') {
    return `brightness(${(b * 0.78).toFixed(2)}) contrast(0.95) sepia(0.18)`;
  }
  if (themeMode === 'dark') {
    return `brightness(${(b * 0.68).toFixed(2)}) contrast(1.04)`;
  }
  if (b < 0.99) {
    return `brightness(${b.toFixed(2)})`;
  }
  return 'none';
}

function extractShortChapterLabel(title: string, currentChap?: PageLink): string {
  const raw = currentChap?.title || title;
  const m = raw.match(/(?:cap[ií]tulo|cap\.?|ch\.?|ep\.?)\s*(\d+(?:\.\d+)?)/i);
  if (m) return `Cap. ${m[1]}`;
  if (raw.length <= 18) return raw;
  return `${raw.slice(0, 16)}…`;
}

function MangaPageWebImage({
  uri,
  maxWidth,
  index,
  fitMode,
  cssFilter,
  paged,
  viewportHeight,
}: {
  uri: string;
  maxWidth: number;
  index: number;
  fitMode: MangaFitMode;
  cssFilter: string;
  paged?: boolean;
  viewportHeight?: number;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    setRetryCount(0);
  }, [uri]);

  const effectiveUri =
    retryCount > 0 ? `${uri}${uri.includes('?') ? '&' : '?'}r=${retryCount}` : uri;

  const imgStyle: Record<string, string | number> = {
    display: 'block',
    filter: cssFilter,
    transition: 'filter 0.2s ease',
    margin: '0 auto',
  };

  if (paged) {
    if (fitMode === 'contain') {
      imgStyle.maxWidth = '100%';
      imgStyle.maxHeight = `${Math.max(360, (viewportHeight || 720) - 96)}px`;
      imgStyle.width = 'auto';
      imgStyle.height = 'auto';
      imgStyle.objectFit = 'contain';
    } else if (fitMode === 'original') {
      imgStyle.width = 'auto';
      imgStyle.maxWidth = 'none';
      imgStyle.height = 'auto';
    } else {
      imgStyle.width = '100%';
      imgStyle.height = 'auto';
    }
  } else {
    imgStyle.width = fitMode === 'original' ? 'auto' : '100%';
    imgStyle.maxWidth = fitMode === 'original' ? '100%' : '100%';
    imgStyle.height = 'auto';
    if (fitMode === 'contain' && viewportHeight) {
      imgStyle.maxHeight = `${Math.max(420, viewportHeight - 60)}px`;
      imgStyle.objectFit = 'contain';
    }
  }

  return (
    <View style={[styles.pageWrap, { width: maxWidth, minHeight: loaded ? 0 : 240 }]}>
      {!loaded && !failed && (
        <View style={styles.pageLoader}>
          <ActivityIndicator size="small" color="#818cf8" />
          <Text style={styles.pageLoaderText}>Página {index + 1}</Text>
        </View>
      )}
      {failed ? (
        <TouchableOpacity
          style={styles.pageErrorBox}
          onPress={() => {
            setFailed(false);
            setLoaded(false);
            setRetryCount((c) => c + 1);
          }}
        >
          <Ionicons name="refresh-circle-outline" size={32} color="#818cf8" />
          <Text style={styles.pageErrorText}>
            No se pudo cargar la página {index + 1}. Toca para reintentar.
          </Text>
        </TouchableOpacity>
      ) : (
        React.createElement('img', {
          src: effectiveUri,
          alt: `Página ${index + 1}`,
          onLoad: () => {
            setLoaded(true);
            setFailed(false);
          },
          onError: () => setFailed(true),
          style: imgStyle,
        })
      )}
    </View>
  );
}

function buildMobileReaderHtml(
  imageUrls: string[],
  initialPrefs: MangaReaderPrefs,
  initialPage: number,
  hasNextChapter: boolean,
  nextChapterTitle?: string,
): string {
  const safeUrls = JSON.stringify(imageUrls);
  const safeMode = JSON.stringify(initialPrefs.readingMode);
  const safeFit = JSON.stringify(initialPrefs.fitMode);
  const safeFilter = JSON.stringify(getCssFilter(initialPrefs.themeMode, initialPrefs.brightness));
  const safeNextTitle = JSON.stringify(nextChapterTitle || 'Siguiente capítulo');
  const startPage = Math.max(1, Math.min(imageUrls.length || 1, initialPage));

  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, user-scalable=yes">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      background: #09090b;
      width: 100%;
      min-height: 100%;
      overflow-x: hidden;
      color: #cbd5e1;
      font-family: system-ui, -apple-system, sans-serif;
    }
    body.paged-mode {
      height: 100vh;
      overflow: hidden;
    }
    #continuous-root {
      width: 100%;
      padding-bottom: 36px;
    }
    body.paged-mode #continuous-root {
      display: none;
    }
    #paged-root {
      display: none;
      width: 100vw;
      height: 100vh;
      align-items: center;
      justify-content: center;
      overflow: auto;
      position: relative;
      background: #09090b;
    }
    body.paged-mode #paged-root {
      display: flex;
    }
    .page {
      width: 100%;
      min-height: 180px;
      position: relative;
      background: #09090b;
      display: flex;
      justify-content: center;
      align-items: center;
    }
    img.manga-img {
      display: block;
      image-rendering: auto;
      transition: filter 0.18s ease;
    }
    body.fit-width img.manga-img {
      width: 100%;
      height: auto;
    }
    body.fit-contain img.manga-img {
      max-width: 100vw;
      max-height: 100vh;
      width: auto;
      height: auto;
      object-fit: contain;
    }
    body.fit-original img.manga-img {
      width: auto;
      max-width: 100%;
      height: auto;
    }
    body.paged-mode.fit-width #paged-img {
      width: 100vw;
      height: auto;
      margin: auto;
    }
    body.paged-mode.fit-contain #paged-img {
      max-width: 100vw;
      max-height: 100vh;
      width: auto;
      height: auto;
      object-fit: contain;
    }
    .page-spinner {
      position: absolute;
      color: #94a3b8;
      font-size: 13px;
      font-weight: 600;
      padding: 10px 14px;
      background: rgba(15, 23, 42, 0.72);
      border-radius: 10px;
    }
    .retry-box {
      padding: 48px 16px;
      text-align: center;
      background: #13151d;
      border-bottom: 1px solid #272a38;
      width: 100%;
    }
    .retry-btn {
      margin-top: 10px;
      padding: 9px 18px;
      background: #6366f1;
      color: #fff;
      border: none;
      border-radius: 10px;
      font-weight: 700;
      font-size: 13px;
    }
    .end-card {
      margin: 22px 16px 64px;
      padding: 18px;
      background: #161926;
      border: 1px solid #2b3048;
      border-radius: 14px;
      text-align: center;
    }
    .end-title { color: #f8fafc; font-size: 15px; font-weight: 700; margin-bottom: 6px; }
    .end-sub { color: #94a3b8; font-size: 12.5px; margin-bottom: 14px; }
    .end-next-btn {
      width: 100%;
      padding: 12px 16px;
      background: #4f46e5;
      color: #fff;
      border: none;
      border-radius: 11px;
      font-weight: 700;
      font-size: 14px;
    }
    .page-toast {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      background: rgba(15, 23, 42, 0.88);
      color: #f8fafc;
      padding: 8px 16px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 700;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.2s ease;
      z-index: 50;
      border: 1px solid rgba(129, 140, 248, 0.45);
    }
    .page-toast.show { opacity: 1; }
  </style>
</head>
<body class="fit-${initialPrefs.fitMode}">
  <div id="continuous-root"></div>
  <div id="paged-root">
    <div id="paged-loader" class="page-spinner">Cargando página...</div>
    <img id="paged-img" class="manga-img" />
  </div>
  <div id="page-toast" class="page-toast"></div>
  <script>
    var URLS = ${safeUrls};
    var HAS_NEXT = ${hasNextChapter ? 'true' : 'false'};
    var NEXT_TITLE = ${safeNextTitle};
    var state = {
      mode: ${safeMode},
      fit: ${safeFit},
      filter: ${safeFilter},
      page: ${startPage},
      autoScrollSpeed: 0
    };

    var contRoot = document.getElementById('continuous-root');
    var pagedRoot = document.getElementById('paged-root');
    var pagedImg = document.getElementById('paged-img');
    var pagedLoader = document.getElementById('paged-loader');
    var toastEl = document.getElementById('page-toast');
    var toastTimer = null;
    var autoScrollRaf = null;
    var contBuilt = false;

    function post(obj) {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(obj));
    }

    function showToast(txt) {
      toastEl.textContent = txt;
      toastEl.classList.add('show');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function() { toastEl.classList.remove('show'); }, 800);
    }

    function applyFilter() {
      var imgs = document.querySelectorAll('img.manga-img');
      for (var i = 0; i < imgs.length; i++) {
        imgs[i].style.filter = state.filter;
      }
      document.body.style.background = state.filter !== 'none' ? '#050508' : '#09090b';
      pagedRoot.style.background = state.filter !== 'none' ? '#050508' : '#09090b';
    }

    function applyFit() {
      document.body.classList.remove('fit-width', 'fit-contain', 'fit-original');
      document.body.classList.add('fit-' + state.fit);
    }

    function handleImgErr(img, pageNum) {
      var tries = parseInt(img.getAttribute('data-tries') || '0', 10);
      var orig = img.getAttribute('data-orig') || img.src;
      if (tries < 2) {
        img.setAttribute('data-tries', String(tries + 1));
        setTimeout(function() {
          img.src = orig + (orig.indexOf('?') >= 0 ? '&' : '?') + 'r=' + (tries + 1);
        }, 650 * (tries + 1));
        return;
      }
      var parent = img.parentElement;
      if (!parent) return;
      parent.innerHTML = '<div class="retry-box"><div>Error al cargar página ' + pageNum + '</div><button class="retry-btn" onclick="reloadPage(this, ' + pageNum + ', \\'' + orig.replace(/'/g, "\\\\'") + '\\')">Reintentar</button></div>';
    }

    function reloadPage(btn, pageNum, orig) {
      var parent = btn.closest('.page');
      if (!parent) return;
      parent.innerHTML = '<img class="manga-img" src="' + orig + (orig.indexOf('?') >= 0 ? '&' : '?') + 'r=' + Date.now() + '" data-orig="' + orig + '" data-tries="0" style="filter:' + state.filter + '" onerror="handleImgErr(this, ' + pageNum + ')" />';
    }

    function buildContinuousDom() {
      if (contBuilt) return;
      contBuilt = true;
      var html = '';
      for (var i = 0; i < URLS.length; i++) {
        var u = URLS[i].replace(/"/g, '&quot;');
        html += '<div class="page" data-idx="' + (i + 1) + '">' +
          '<img class="manga-img" src="' + u + '" data-orig="' + u + '" loading="' + (i < 5 ? 'eager' : 'lazy') + '" decoding="async" style="filter:' + state.filter + '" onerror="handleImgErr(this, ' + (i + 1) + ')" />' +
          '</div>';
      }
      if (HAS_NEXT) {
        html += '<div class="end-card">' +
          '<div class="end-title">Fin del capítulo (' + URLS.length + ' páginas)</div>' +
          '<div class="end-sub">Continúa leyendo sin salir del lector</div>' +
          '<button class="end-next-btn" onclick="post({ type: \\'nextChapter\\' })">Siguiente: ' + NEXT_TITLE.replace(/</g, '&lt;') + ' →</button>' +
          '</div>';
      }
      contRoot.innerHTML = html;
    }

    function preloadAdjacent(idx) {
      for (var offset = 1; offset <= 2; offset++) {
        if (idx + offset < URLS.length) {
          var im = new Image();
          im.src = URLS[idx + offset];
        }
      }
      if (idx - 1 >= 0) {
        var prevIm = new Image();
        prevIm.src = URLS[idx - 1];
      }
    }

    function renderPaged() {
      if (URLS.length === 0) return;
      var clamped = Math.max(1, Math.min(URLS.length, state.page));
      state.page = clamped;
      var idx = clamped - 1;
      pagedLoader.style.display = 'block';
      pagedLoader.textContent = 'Página ' + clamped + ' / ' + URLS.length;
      pagedImg.style.opacity = '0.25';
      pagedImg.style.filter = state.filter;
      pagedImg.setAttribute('data-tries', '0');
      pagedImg.setAttribute('data-orig', URLS[idx]);
      pagedImg.onload = function() {
        pagedLoader.style.display = 'none';
        pagedImg.style.opacity = '1';
      };
      pagedImg.onerror = function() {
        var tries = parseInt(pagedImg.getAttribute('data-tries') || '0', 10);
        if (tries < 2) {
          pagedImg.setAttribute('data-tries', String(tries + 1));
          setTimeout(function() {
            pagedImg.src = URLS[idx] + (URLS[idx].indexOf('?') >= 0 ? '&' : '?') + 'r=' + (tries + 1);
          }, 600);
        } else {
          pagedLoader.textContent = 'Error cargando página ' + clamped + ' (toca para reintentar)';
        }
      };
      pagedImg.src = URLS[idx];
      pagedRoot.scrollTop = 0;
      preloadAdjacent(idx);
      var pct = URLS.length <= 1 ? 100 : Math.round(((clamped - 1) / (URLS.length - 1)) * 100);
      post({ type: 'scroll', percent: pct, page: clamped });
    }

    function stepPaged(delta) {
      var target = state.page + delta;
      if (target < 1) {
        post({ type: 'prevChapterBoundary' });
        showToast('Inicio del capítulo');
        return;
      }
      if (target > URLS.length) {
        if (HAS_NEXT) {
          post({ type: 'nextChapter' });
        } else {
          showToast('Última página');
        }
        return;
      }
      state.page = target;
      renderPaged();
    }

    window.__setReaderState = function(patch) {
      var modeChanged = patch.mode && patch.mode !== state.mode;
      if (patch.mode) state.mode = patch.mode;
      if (patch.fit) { state.fit = patch.fit; applyFit(); }
      if (typeof patch.filter === 'string') { state.filter = patch.filter; applyFilter(); }
      if (typeof patch.autoScrollSpeed === 'number') {
        state.autoScrollSpeed = patch.autoScrollSpeed;
        startAutoScrollLoop();
      }
      if (modeChanged) {
        applyMode();
      }
      if (typeof patch.jumpToPage === 'number') {
        jumpToPage(patch.jumpToPage);
      }
    };

    function jumpToPage(p) {
      var clamped = Math.max(1, Math.min(URLS.length || 1, Math.floor(p)));
      state.page = clamped;
      if (state.mode === 'continuous') {
        var el = document.querySelector('.page[data-idx="' + clamped + '"]');
        if (el) {
          el.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
        var pct = URLS.length <= 1 ? 100 : Math.round(((clamped - 1) / (URLS.length - 1)) * 100);
        post({ type: 'scroll', percent: pct, page: clamped });
      } else {
        renderPaged();
      }
    }

    function applyMode() {
      if (state.mode === 'continuous') {
        document.body.classList.remove('paged-mode');
        buildContinuousDom();
        setTimeout(function() {
          if (state.page > 1) jumpToPage(state.page);
        }, 80);
      } else {
        document.body.classList.add('paged-mode');
        state.autoScrollSpeed = 0;
        renderPaged();
      }
    }

    function startAutoScrollLoop() {
      if (autoScrollRaf) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = null;
      }
      if (state.mode !== 'continuous' || state.autoScrollSpeed <= 0) return;
      function tick() {
        if (state.mode !== 'continuous' || state.autoScrollSpeed <= 0) return;
        window.scrollBy(0, state.autoScrollSpeed);
        autoScrollRaf = requestAnimationFrame(tick);
      }
      autoScrollRaf = requestAnimationFrame(tick);
    }

    // Touch swipe support for paged modes
    var touchStartX = 0;
    var touchStartY = 0;
    var touchMoved = false;
    document.addEventListener('touchstart', function(e) {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchMoved = false;
    }, { passive: true });
    document.addEventListener('touchmove', function(e) {
      if (e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - touchStartX;
      var dy = e.touches[0].clientY - touchStartY;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) touchMoved = true;
    }, { passive: true });
    document.addEventListener('touchend', function(e) {
      if (state.mode === 'continuous' || !touchMoved || e.changedTouches.length !== 1) return;
      var dx = e.changedTouches[0].clientX - touchStartX;
      var dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        var forward = state.mode === 'paged-rtl' ? (dx > 0) : (dx < 0);
        stepPaged(forward ? 1 : -1);
      }
    }, { passive: true });

    // Smart tap zones:
    // - Continuous: tap anywhere toggles chrome
    // - Paged LTR: left 30% prev, center 40% toggle chrome, right 30% next
    // - Paged RTL (Manga): left 30% next, center 40% toggle chrome, right 30% prev
    var lastTap = 0;
    document.addEventListener('click', function(e) {
      if (e.target && e.target.tagName === 'BUTTON') return;
      var now = Date.now();
      if (now - lastTap < 200) return;
      lastTap = now;
      if (state.mode === 'continuous') {
        post({ type: 'tap' });
        return;
      }
      var ratio = e.clientX / Math.max(1, window.innerWidth);
      if (ratio < 0.30) {
        stepPaged(state.mode === 'paged-rtl' ? 1 : -1);
      } else if (ratio > 0.70) {
        stepPaged(state.mode === 'paged-rtl' ? -1 : 1);
      } else {
        post({ type: 'tap' });
      }
    });

    var scrollTimer = null;
    window.addEventListener('scroll', function() {
      if (state.mode !== 'continuous' || scrollTimer) return;
      scrollTimer = setTimeout(function() {
        scrollTimer = null;
        var docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        var pct = Math.min(100, Math.max(0, Math.round((window.scrollY / docH) * 100)));
        var pages = document.querySelectorAll('.page');
        var curPage = 1;
        var mid = window.scrollY + window.innerHeight * 0.35;
        for (var i = 0; i < pages.length; i++) {
          if (pages[i].offsetTop <= mid) curPage = i + 1;
          else break;
        }
        state.page = curPage;
        post({ type: 'scroll', percent: pct, page: curPage });
      }, 120);
    }, { passive: true });

    applyFit();
    applyMode();
  </script>
</body>
</html>`;
}

interface MangaReaderViewProps {
  title: string;
  images: MediaItem[];
  backendUrl: string;
  accessPin?: string;
  referer?: string;
  infoUrl?: string;
  chapters?: PageLink[];
  currentChapterUrl?: string;
  watchedUrls?: string[];
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onSelectChapter?: (chap: PageLink) => void;
  onOpenInfo?: () => void;
  onMarkRead?: () => void;
  onBack: () => void;
}

export function MangaReaderView({
  title,
  images,
  backendUrl,
  accessPin,
  referer,
  infoUrl,
  chapters = [],
  currentChapterUrl,
  watchedUrls = [],
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onSelectChapter,
  onOpenInfo,
  onMarkRead,
  onBack,
}: MangaReaderViewProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bottomInset = Platform.OS === 'web' ? 0 : Math.max(insets.bottom, 8);
  const webViewRef = useRef<React.ComponentRef<typeof WebView> | null>(null);
  const flatListRef = useRef<FlatList<string>>(null);
  const markedRef = useRef(false);
  const onMarkReadRef = useRef(onMarkRead);
  onMarkReadRef.current = onMarkRead;
  const pageSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [prefs, setPrefs] = useState<MangaReaderPrefs>(DEFAULT_MANGA_READER_PREFS);
  const [widthIdx, setWidthIdx] = useState(1);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [chapSearch, setChapSearch] = useState('');
  const [chapAsc, setChapAsc] = useState(false);
  const [autoScrollLevel, setAutoScrollLevel] = useState<0 | 1 | 2 | 3>(0);

  const [fetchedChapters, setFetchedChapters] = useState<PageLink[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(false);

  const [initialSavedPage, setInitialSavedPage] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [scrubberWidth, setScrubberWidth] = useState(1);

  // Merge provided chapters with auto-fetched chapters from infoUrl
  const effectiveChapters = useMemo(
    () => (chapters.length > 1 ? chapters : fetchedChapters.length > 0 ? fetchedChapters : chapters),
    [chapters, fetchedChapters],
  );

  // Compute prev/next chapter cleanly even if chapters came from infoUrl auto-fetch!
  const chapterNav = useMemo(() => {
    const idx = effectiveChapters.findIndex((c) => c.url === currentChapterUrl);
    if (idx < 0 || effectiveChapters.length < 2) {
      return {
        current: effectiveChapters[idx],
        prev: undefined as PageLink | undefined,
        next: undefined as PageLink | undefined,
      };
    }
    const numOf = (p: PageLink) => {
      const m = `${p.title} ${p.url}`.match(/(\d+(?:\.\d+)?)/);
      return m ? parseFloat(m[1]) : null;
    };
    const firstN = numOf(effectiveChapters[0]);
    const lastN = numOf(effectiveChapters[effectiveChapters.length - 1]);
    const isDesc = firstN !== null && lastN !== null && firstN > lastN;
    const prevIdx = isDesc ? idx + 1 : idx - 1;
    const nextIdx = isDesc ? idx - 1 : idx + 1;
    return {
      current: effectiveChapters[idx],
      prev: effectiveChapters[prevIdx],
      next: effectiveChapters[nextIdx],
    };
  }, [effectiveChapters, currentChapterUrl]);

  const effectiveHasPrev = Boolean(hasPrev || chapterNav.prev);
  const effectiveHasNext = Boolean(hasNext || chapterNav.next);

  const handleGoPrevChapter = useCallback(() => {
    if (onPrev && hasPrev) {
      onPrev();
    } else if (chapterNav.prev && onSelectChapter) {
      onSelectChapter(chapterNav.prev);
    }
  }, [onPrev, hasPrev, chapterNav.prev, onSelectChapter]);

  const handleGoNextChapter = useCallback(() => {
    if (onNext && hasNext) {
      onNext();
    } else if (chapterNav.next && onSelectChapter) {
      onSelectChapter(chapterNav.next);
    }
  }, [onNext, hasNext, chapterNav.next, onSelectChapter]);

  // Load saved reader preferences once
  useEffect(() => {
    void loadMangaReaderPrefs().then((loaded) => {
      setPrefs(loaded);
      setPrefsLoaded(true);
    });
  }, []);

  // Auto-fetch full chapter list from infoUrl when chapter page didn't embed the full list
  useEffect(() => {
    if (chapters.length > 1 || !infoUrl) {
      setFetchedChapters([]);
      return;
    }
    let cancelled = false;
    setLoadingChapters(true);
    void extractMediaFromUrl(backendUrl, infoUrl, { pin: accessPin })
      .then((res) => {
        if (!cancelled && (res.pages?.length ?? 0) > 0) {
          setFetchedChapters(res.pages ?? []);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingChapters(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chapters.length, infoUrl, backendUrl, accessPin]);

  // Restore saved page for current chapter
  useEffect(() => {
    setChromeVisible(true);
    setAutoScrollLevel(0);
    markedRef.current = false;
    if (!currentChapterUrl) {
      setInitialSavedPage(1);
      setCurrentPage(1);
      setScrollPercent(0);
      return;
    }
    let cancelled = false;
    void loadMangaPageProgress(currentChapterUrl).then((savedPage) => {
      if (cancelled) return;
      const clamped = Math.max(1, Math.min(images.length || 1, savedPage));
      setInitialSavedPage(clamped);
      setCurrentPage(clamped);
      const pct =
        images.length <= 1 ? 100 : Math.round(((clamped - 1) / Math.max(1, images.length - 1)) * 100);
      setScrollPercent(pct);
    });
    return () => {
      cancelled = true;
    };
  }, [currentChapterUrl, images.length]);

  const updatePrefs = (patch: Partial<MangaReaderPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      void saveMangaReaderPrefs(next);
      return next;
    });
  };

  const cssFilter = useMemo(
    () => getCssFilter(prefs.themeMode, prefs.brightness),
    [prefs.themeMode, prefs.brightness],
  );

  // Push live setting updates into mobile WebView without reloading the page!
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const speedPx =
      autoScrollLevel === 1 ? 1.0 : autoScrollLevel === 2 ? 2.2 : autoScrollLevel === 3 ? 3.8 : 0;
    const payload = JSON.stringify({
      mode: prefs.readingMode,
      fit: prefs.fitMode,
      filter: cssFilter,
      autoScrollSpeed: prefs.readingMode === 'continuous' ? speedPx : 0,
    });
    webViewRef.current?.injectJavaScript(
      `window.__setReaderState && window.__setReaderState(${payload}); true;`,
    );
  }, [prefs.readingMode, prefs.fitMode, cssFilter, autoScrollLevel]);

  const readerWidth =
    Platform.OS === 'web' ? Math.min(width, WIDTH_PRESETS[widthIdx]) : width;

  const standalone = isStandaloneBackend(backendUrl);
  const webViewBaseUrl = useMemo(() => {
    if (!standalone) return backendUrl;
    if (referer) return inferOriginSafe(referer);
    if (images[0]?.url) return inferOriginSafe(images[0].url);
    return 'https://www.leercapitulo.co/';
  }, [standalone, backendUrl, referer, images]);

  const proxiedUrls = useMemo(
    () => images.map((img) => buildProxyUrl(backendUrl, img.url, referer, accessPin)),
    [images, backendUrl, referer, accessPin],
  );

  // Only rebuild mobile HTML when chapter images change (live mode/filter/jump updates use JS bridge!)
  const mobileHtml = useMemo(() => {
    if (Platform.OS === 'web' || !prefsLoaded) return '';
    return buildMobileReaderHtml(
      proxiedUrls,
      prefs,
      initialSavedPage,
      effectiveHasNext,
      chapterNav.next?.title,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proxiedUrls, prefsLoaded, initialSavedPage, effectiveHasNext, chapterNav.next?.title]);

  const persistPageDebounced = useCallback(
    (page: number) => {
      if (!currentChapterUrl) return;
      if (pageSaveTimerRef.current) clearTimeout(pageSaveTimerRef.current);
      pageSaveTimerRef.current = setTimeout(() => {
        void saveMangaPageProgress(currentChapterUrl, page);
      }, 450);
    },
    [currentChapterUrl],
  );

  useEffect(() => {
    return () => {
      if (pageSaveTimerRef.current) clearTimeout(pageSaveTimerRef.current);
    };
  }, []);

  const updateProgress = useCallback(
    (pct: number, page: number) => {
      const clampedPage = Math.max(1, Math.min(images.length || 1, page));
      setScrollPercent(pct);
      setCurrentPage(clampedPage);
      persistPageDebounced(clampedPage);
      if (
        !markedRef.current &&
        (pct >= 80 || clampedPage >= Math.max(1, images.length - 1) || (images.length <= 2 && pct >= 40))
      ) {
        markedRef.current = true;
        onMarkReadRef.current?.();
      }
    },
    [images.length, persistPageDebounced],
  );

  const jumpToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(images.length || 1, Math.round(targetPage)));
      const pct =
        images.length <= 1 ? 100 : Math.round(((clamped - 1) / Math.max(1, images.length - 1)) * 100);
      updateProgress(pct, clamped);
      if (Platform.OS === 'web') {
        if (prefs.readingMode === 'continuous') {
          try {
            flatListRef.current?.scrollToIndex({ index: clamped - 1, animated: true });
          } catch {
            // fallback offset
          }
        }
      } else {
        webViewRef.current?.injectJavaScript(
          `window.__setReaderState && window.__setReaderState(${JSON.stringify({ jumpToPage: clamped })}); true;`,
        );
      }
    },
    [images.length, prefs.readingMode, updateProgress],
  );

  // Keyboard arrow navigation for Web paged modes
  useEffect(() => {
    if (Platform.OS !== 'web' || prefs.readingMode === 'continuous' || typeof globalThis.window === 'undefined') {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (chapterModalOpen || settingsModalOpen) return;
      const isRtl = prefs.readingMode === 'paged-rtl';
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        const delta = isRtl ? -1 : 1;
        const next = currentPage + delta;
        if (next > images.length && effectiveHasNext) handleGoNextChapter();
        else if (next >= 1 && next <= images.length) jumpToPage(next);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const delta = isRtl ? 1 : -1;
        const next = currentPage + delta;
        if (next < 1 && effectiveHasPrev) handleGoPrevChapter();
        else if (next >= 1 && next <= images.length) jumpToPage(next);
      }
    };
    globalThis.window.addEventListener('keydown', onKeyDown);
    return () => globalThis.window.removeEventListener('keydown', onKeyDown);
  }, [
    prefs.readingMode,
    currentPage,
    images.length,
    effectiveHasNext,
    effectiveHasPrev,
    handleGoNextChapter,
    handleGoPrevChapter,
    jumpToPage,
    chapterModalOpen,
    settingsModalOpen,
  ]);

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        percent?: number;
        page?: number;
      };
      if (msg.type === 'tap') {
        setChromeVisible((v) => !v);
      } else if (msg.type === 'scroll') {
        const pct = typeof msg.percent === 'number' ? msg.percent : scrollPercent;
        const pg = typeof msg.page === 'number' ? msg.page : currentPage;
        updateProgress(pct, pg);
      } else if (msg.type === 'nextChapter') {
        handleGoNextChapter();
      } else if (msg.type === 'prevChapterBoundary') {
        setChromeVisible(true);
      }
    } catch {
      // ignore malformed message
    }
  };

  const handleScrollToTop = () => {
    jumpToPage(1);
  };

  const filteredChapters = useMemo(() => {
    const base = chapAsc ? [...effectiveChapters].reverse() : effectiveChapters;
    const q = chapSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((c) => c.title.toLowerCase().includes(q));
  }, [effectiveChapters, chapAsc, chapSearch]);

  const shortChapterBadge = useMemo(
    () => extractShortChapterLabel(title, chapterNav.current),
    [title, chapterNav.current],
  );

  const modeBadgeLabel =
    prefs.readingMode === 'paged-rtl'
      ? 'Manga R→L'
      : prefs.readingMode === 'paged-ltr'
        ? 'Paginado'
        : 'Continuo';

  const isPagedWeb = Platform.OS === 'web' && prefs.readingMode !== 'continuous';
  const pageRatio =
    images.length <= 1 ? 1 : Math.min(1, Math.max(0, (currentPage - 1) / (images.length - 1)));

  return (
    <View style={styles.container}>
      {chromeVisible && (
        <View style={styles.topBar}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn} accessibilityLabel="Volver">
            <Ionicons name="arrow-back" size={22} color="#f8fafc" />
          </TouchableOpacity>

          <View style={styles.titleBlock}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.subTitle} numberOfLines={1}>
              Pág. {currentPage} de {images.length} ({scrollPercent}%) · {modeBadgeLabel}
            </Text>
          </View>

          {(effectiveChapters.length > 0 || loadingChapters) && (
            <TouchableOpacity
              onPress={() => setChapterModalOpen(true)}
              style={styles.chapterPillBtn}
              accessibilityLabel="Cambiar de capítulo"
            >
              {loadingChapters ? (
                <ActivityIndicator size="small" color="#c7d2fe" />
              ) : (
                <>
                  <Text style={styles.chapterPillText} numberOfLines={1}>
                    {shortChapterBadge}
                  </Text>
                  <Ionicons name="chevron-down" size={14} color="#c7d2fe" />
                </>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={() => setSettingsModalOpen(true)}
            style={styles.infoIconBtn}
            accessibilityLabel="Ajustes del lector"
          >
            <Ionicons name="options-outline" size={21} color="#e0e7ff" />
          </TouchableOpacity>

          {infoUrl && onOpenInfo && (
            <TouchableOpacity onPress={onOpenInfo} style={styles.infoIconBtn}>
              <Ionicons name="information-circle-outline" size={21} color="#cbd5e1" />
            </TouchableOpacity>
          )}
        </View>
      )}

      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            { width: `${Math.max(2, Math.round(pageRatio * 100))}%` },
          ]}
        />
      </View>

      {Platform.OS === 'web' ? (
        isPagedWeb ? (
          <View style={styles.webPagedBody}>
            <Pressable
              style={styles.webPagedStage}
              onPress={(e) => {
                const ratio = e.nativeEvent.locationX / Math.max(1, width);
                const isRtl = prefs.readingMode === 'paged-rtl';
                if (ratio < 0.3) {
                  const target = currentPage + (isRtl ? 1 : -1);
                  if (target > images.length && effectiveHasNext) handleGoNextChapter();
                  else if (target < 1 && effectiveHasPrev) handleGoPrevChapter();
                  else if (target >= 1 && target <= images.length) jumpToPage(target);
                } else if (ratio > 0.7) {
                  const target = currentPage + (isRtl ? -1 : 1);
                  if (target > images.length && effectiveHasNext) handleGoNextChapter();
                  else if (target < 1 && effectiveHasPrev) handleGoPrevChapter();
                  else if (target >= 1 && target <= images.length) jumpToPage(target);
                } else {
                  setChromeVisible((v) => !v);
                }
              }}
            >
              {proxiedUrls[currentPage - 1] ? (
                <MangaPageWebImage
                  uri={proxiedUrls[currentPage - 1]}
                  maxWidth={readerWidth}
                  index={currentPage - 1}
                  fitMode={prefs.fitMode}
                  cssFilter={cssFilter}
                  paged
                  viewportHeight={height}
                />
              ) : null}
            </Pressable>
          </View>
        ) : (
          <FlatList
            ref={flatListRef}
            data={proxiedUrls}
            keyExtractor={(uri, idx) => `${idx}-${uri}`}
            contentContainerStyle={styles.listContent}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              const maxScroll = Math.max(1, contentSize.height - layoutMeasurement.height);
              const pct = Math.min(100, Math.max(0, Math.round((contentOffset.y / maxScroll) * 100)));
              const approxPage = Math.min(
                images.length,
                Math.max(1, Math.round((pct / 100) * Math.max(1, images.length - 1)) + 1),
              );
              updateProgress(pct, approxPage);
            }}
            scrollEventThrottle={150}
            renderItem={({ item: uri, index }) => (
              <MangaPageWebImage
                uri={uri}
                maxWidth={readerWidth}
                index={index}
                fitMode={prefs.fitMode}
                cssFilter={cssFilter}
                viewportHeight={height}
              />
            )}
            ListFooterComponent={
              <View style={[styles.footerNav, { width: readerWidth }]}>
                <TouchableOpacity
                  style={[styles.navBtn, !effectiveHasPrev && styles.navBtnDisabled]}
                  disabled={!effectiveHasPrev}
                  onPress={handleGoPrevChapter}
                >
                  <Ionicons name="chevron-back" size={18} color="#f8fafc" />
                  <Text style={styles.navBtnText}>Cap. Anterior</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.navBtn,
                    styles.navBtnPrimary,
                    !effectiveHasNext && styles.navBtnDisabled,
                  ]}
                  disabled={!effectiveHasNext}
                  onPress={handleGoNextChapter}
                >
                  <Text style={styles.navBtnText}>Siguiente Cap.</Text>
                  <Ionicons name="chevron-forward" size={18} color="#f8fafc" />
                </TouchableOpacity>
              </View>
            }
          />
        )
      ) : (
        <View style={styles.mobileReaderBody}>
          {prefsLoaded && mobileHtml ? (
            <WebView
              ref={webViewRef}
              source={{ html: mobileHtml, baseUrl: webViewBaseUrl }}
              userAgent={MOBILE_READER_UA}
              style={styles.mobileWebView}
              originWhitelist={['*']}
              scalesPageToFit
              bounces={false}
              onMessage={handleWebViewMessage}
            />
          ) : (
            <View style={styles.pageLoader}>
              <ActivityIndicator size="large" color="#818cf8" />
              <Text style={styles.pageLoaderText}>Preparando lector...</Text>
            </View>
          )}
        </View>
      )}

      {/* Discreet always-on page pill when controls are hidden */}
      {!chromeVisible && prefs.showPageHud && (
        <TouchableOpacity
          style={[styles.floatingPagePill, { bottom: 14 + bottomInset }]}
          onPress={() => setChromeVisible(true)}
          activeOpacity={0.85}
        >
          <Text style={styles.floatingPageText}>
            Pág. {currentPage} / {images.length} · {scrollPercent}%
          </Text>
        </TouchableOpacity>
      )}

      {/* Bottom Interactive Dock: Page Scrubber + Quick Mode + Prev / Chapters / Next */}
      {chromeVisible && (
        <View style={[styles.readerBottomDock, { paddingBottom: 10 + bottomInset }]}>
          {/* Page Scrubber Row */}
          {images.length > 1 && (
            <View style={styles.scrubberRow}>
              <TouchableOpacity
                style={styles.scrubberStepBtn}
                onPress={() => jumpToPage(currentPage - 1)}
                disabled={currentPage <= 1}
              >
                <Ionicons
                  name="chevron-back"
                  size={16}
                  color={currentPage <= 1 ? '#52525b' : '#e2e8f0'}
                />
              </TouchableOpacity>

              <Pressable
                style={styles.scrubberHitArea}
                onLayout={(e) => setScrubberWidth(Math.max(1, e.nativeEvent.layout.width))}
                onPress={(e) => {
                  const ratio = Math.min(1, Math.max(0, e.nativeEvent.locationX / scrubberWidth));
                  const target = Math.round(ratio * (images.length - 1)) + 1;
                  jumpToPage(target);
                }}
              >
                <View style={styles.scrubberTrack}>
                  <View style={[styles.scrubberFill, { width: `${pageRatio * 100}%` }]} />
                </View>
                <View
                  pointerEvents="none"
                  style={[
                    styles.scrubberThumb,
                    {
                      left: Math.min(
                        Math.max(0, scrubberWidth - 16),
                        Math.max(0, pageRatio * scrubberWidth - 8),
                      ),
                    },
                  ]}
                />
              </Pressable>

              <TouchableOpacity
                style={styles.scrubberStepBtn}
                onPress={() => jumpToPage(currentPage + 1)}
                disabled={currentPage >= images.length}
              >
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={currentPage >= images.length ? '#52525b' : '#e2e8f0'}
                />
              </TouchableOpacity>

              <Text style={styles.scrubberCounter}>
                {currentPage}/{images.length}
              </Text>
            </View>
          )}

          {/* Chapter Navigation & Quick Controls Row */}
          <View style={styles.dockActionsRow}>
            <TouchableOpacity
              style={[styles.dockNavBtn, !effectiveHasPrev && styles.navBtnDisabled]}
              disabled={!effectiveHasPrev}
              onPress={handleGoPrevChapter}
            >
              <Ionicons name="play-skip-back" size={15} color="#f8fafc" />
              <Text style={styles.dockNavText}>Anterior</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.dockCenterBtn}
              onPress={() => {
                const order: MangaReadingMode[] = ['continuous', 'paged-ltr', 'paged-rtl'];
                const next = order[(order.indexOf(prefs.readingMode) + 1) % order.length];
                updatePrefs({ readingMode: next });
              }}
            >
              <Ionicons
                name={prefs.readingMode === 'continuous' ? 'albums-outline' : 'book-outline'}
                size={15}
                color="#a5b4fc"
              />
              <Text style={styles.dockCenterText}>{modeBadgeLabel}</Text>
            </TouchableOpacity>

            {effectiveChapters.length > 0 && (
              <TouchableOpacity
                style={styles.dockIconBtn}
                onPress={() => setChapterModalOpen(true)}
                accessibilityLabel="Lista de capítulos"
              >
                <Ionicons name="list" size={18} color="#e2e8f0" />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.dockIconBtn,
                prefs.themeMode !== 'normal' && styles.dockIconBtnActive,
              ]}
              onPress={() =>
                updatePrefs({
                  themeMode:
                    prefs.themeMode === 'normal'
                      ? 'night'
                      : prefs.themeMode === 'night'
                        ? 'dark'
                        : 'normal',
                })
              }
              accessibilityLabel="Cambiar modo noche"
            >
              <Ionicons
                name={prefs.themeMode === 'normal' ? 'moon-outline' : 'moon'}
                size={17}
                color={prefs.themeMode === 'night' ? '#fbbf24' : prefs.themeMode === 'dark' ? '#a5b4fc' : '#e2e8f0'}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.dockNavBtn,
                styles.dockNavBtnPrimary,
                !effectiveHasNext && styles.navBtnDisabled,
              ]}
              disabled={!effectiveHasNext}
              onPress={handleGoNextChapter}
            >
              <Text style={styles.dockNavText}>Siguiente</Text>
              <Ionicons name="play-skip-forward" size={15} color="#f8fafc" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {scrollPercent > 20 && chromeVisible && prefs.readingMode === 'continuous' && (
        <TouchableOpacity
          style={[styles.scrollTopFab, { bottom: 118 + bottomInset }]}
          onPress={handleScrollToTop}
          activeOpacity={0.85}
        >
          <Ionicons name="arrow-up" size={20} color="#ffffff" />
        </TouchableOpacity>
      )}

      {/* Chapters Picker Modal (searchable, sortable, shows read badges) */}
      <Modal
        visible={chapterModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setChapterModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.chapBackdrop}
          activeOpacity={1}
          onPress={() => setChapterModalOpen(false)}
        >
          <TouchableOpacity style={styles.chapSheet} activeOpacity={1} onPress={() => {}}>
            <View style={styles.chapHeader}>
              <Text style={styles.chapHeaderTitle}>
                Capítulos ({effectiveChapters.length})
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TouchableOpacity
                  style={styles.chapSortBtn}
                  onPress={() => setChapAsc((v) => !v)}
                >
                  <Ionicons
                    name={chapAsc ? 'arrow-up' : 'arrow-down'}
                    size={16}
                    color="#c7d2fe"
                  />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setChapterModalOpen(false)}>
                  <Ionicons name="close" size={22} color="#94a3b8" />
                </TouchableOpacity>
              </View>
            </View>

            {effectiveChapters.length > 8 && (
              <View style={styles.chapSearchWrap}>
                <Ionicons name="search" size={15} color="#64748b" />
                <TextInput
                  style={styles.chapSearchInput}
                  value={chapSearch}
                  onChangeText={setChapSearch}
                  placeholder="Buscar capítulo (ej. 120)..."
                  placeholderTextColor="#64748b"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {chapSearch.length > 0 && (
                  <TouchableOpacity onPress={() => setChapSearch('')}>
                    <Ionicons name="close-circle" size={16} color="#64748b" />
                  </TouchableOpacity>
                )}
              </View>
            )}

            <FlatList
              data={filteredChapters}
              keyExtractor={(c) => c.id}
              style={styles.chapList}
              renderItem={({ item }) => {
                const isCurrent = item.url === currentChapterUrl;
                const isRead = watchedUrls.includes(item.url);
                return (
                  <TouchableOpacity
                    style={[styles.chapRow, isCurrent && styles.chapRowActive]}
                    onPress={() => {
                      setChapterModalOpen(false);
                      if (!isCurrent) onSelectChapter?.(item);
                    }}
                  >
                    <Ionicons
                      name={
                        isCurrent
                          ? 'book'
                          : isRead
                            ? 'checkmark-circle'
                            : 'book-outline'
                      }
                      size={17}
                      color={isCurrent ? '#818cf8' : isRead ? '#4ade80' : '#94a3b8'}
                    />
                    <Text
                      style={[
                        styles.chapRowText,
                        isCurrent && styles.chapRowTextActive,
                        isRead && !isCurrent && styles.chapRowTextRead,
                      ]}
                      numberOfLines={1}
                    >
                      {item.title}
                    </Text>
                    {isCurrent && (
                      <View style={styles.chapCurrentPill}>
                        <Text style={styles.chapCurrentPillText}>Leyendo</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              }}
            />
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Pro Reader Settings Sheet */}
      <Modal
        visible={settingsModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSettingsModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.chapBackdrop}
          activeOpacity={1}
          onPress={() => setSettingsModalOpen(false)}
        >
          <TouchableOpacity style={styles.chapSheet} activeOpacity={1} onPress={() => {}}>
            <View style={styles.chapHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="options-outline" size={18} color="#818cf8" />
                <Text style={styles.chapHeaderTitle}>Ajustes del Lector</Text>
              </View>
              <TouchableOpacity onPress={() => setSettingsModalOpen(false)}>
                <Ionicons name="close" size={22} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
              {/* Reading Mode */}
              <View style={styles.settingBlock}>
                <Text style={styles.settingLabel}>Modo de lectura</Text>
                <View style={styles.settingRow}>
                  {(
                    [
                      { k: 'continuous', l: 'Continuo', icon: 'albums-outline' },
                      { k: 'paged-ltr', l: 'Paginado →', icon: 'book-outline' },
                      { k: 'paged-rtl', l: '← Manga', icon: 'swap-horizontal-outline' },
                    ] as const
                  ).map((m) => {
                    const active = prefs.readingMode === m.k;
                    return (
                      <TouchableOpacity
                        key={m.k}
                        style={[styles.settingChip, active && styles.settingChipActive]}
                        onPress={() => updatePrefs({ readingMode: m.k })}
                      >
                        <Ionicons
                          name={m.icon}
                          size={15}
                          color={active ? '#ffffff' : '#94a3b8'}
                        />
                        <Text
                          style={[styles.settingChipText, active && styles.settingChipTextActive]}
                        >
                          {m.l}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={styles.settingHint}>
                  {prefs.readingMode === 'continuous'
                    ? 'Desplazamiento vertical continuo estilo Webtoon.'
                    : prefs.readingMode === 'paged-rtl'
                      ? 'Estilo manga japonés: toca izquierda o desliza a la derecha para avanzar.'
                      : 'Página por página: toca derecha o desliza a la izquierda para avanzar.'}
                </Text>
              </View>

              {/* Image Fit */}
              <View style={styles.settingBlock}>
                <Text style={styles.settingLabel}>Ajuste de imagen</Text>
                <View style={styles.settingRow}>
                  {(
                    [
                      { k: 'width', l: 'Ancho' },
                      { k: 'contain', l: 'Pantalla' },
                      { k: 'original', l: 'Original' },
                    ] as const
                  ).map((f) => {
                    const active = prefs.fitMode === f.k;
                    return (
                      <TouchableOpacity
                        key={f.k}
                        style={[styles.settingChip, active && styles.settingChipActive]}
                        onPress={() => updatePrefs({ fitMode: f.k })}
                      >
                        <Text
                          style={[styles.settingChipText, active && styles.settingChipTextActive]}
                        >
                          {f.l}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Theme & Night Filter */}
              <View style={styles.settingBlock}>
                <Text style={styles.settingLabel}>Filtro visual / Modo noche</Text>
                <View style={styles.settingRow}>
                  {(
                    [
                      { k: 'normal', l: 'Normal' },
                      { k: 'night', l: '🌙 Cálido' },
                      { k: 'dark', l: 'Oscuro' },
                    ] as const
                  ).map((t) => {
                    const active = prefs.themeMode === t.k;
                    return (
                      <TouchableOpacity
                        key={t.k}
                        style={[styles.settingChip, active && styles.settingChipActive]}
                        onPress={() => updatePrefs({ themeMode: t.k })}
                      >
                        <Text
                          style={[styles.settingChipText, active && styles.settingChipTextActive]}
                        >
                          {t.l}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Brightness */}
              <View style={styles.settingBlock}>
                <Text style={styles.settingLabel}>
                  Brillo del lector ({Math.round(prefs.brightness * 100)}%)
                </Text>
                <View style={styles.settingRow}>
                  {BRIGHTNESS_STEPS.map((val) => {
                    const active = Math.abs(prefs.brightness - val) < 0.05;
                    return (
                      <TouchableOpacity
                        key={val}
                        style={[styles.settingChip, active && styles.settingChipActive]}
                        onPress={() => updatePrefs({ brightness: val })}
                      >
                        <Text
                          style={[styles.settingChipText, active && styles.settingChipTextActive]}
                        >
                          {Math.round(val * 100)}%
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Auto-Scroll (Continuous Mobile) */}
              {Platform.OS !== 'web' && prefs.readingMode === 'continuous' && (
                <View style={styles.settingBlock}>
                  <Text style={styles.settingLabel}>Auto-desplazamiento (Auto-scroll)</Text>
                  <View style={styles.settingRow}>
                    {(
                      [
                        { v: 0, l: 'Off' },
                        { v: 1, l: 'Lento' },
                        { v: 2, l: 'Medio' },
                        { v: 3, l: 'Rápido' },
                      ] as const
                    ).map((lvl) => {
                      const active = autoScrollLevel === lvl.v;
                      return (
                        <TouchableOpacity
                          key={lvl.v}
                          style={[styles.settingChip, active && styles.settingChipActive]}
                          onPress={() => setAutoScrollLevel(lvl.v)}
                        >
                          <Text
                            style={[
                              styles.settingChipText,
                              active && styles.settingChipTextActive,
                            ]}
                          >
                            {lvl.l}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Web Zoom Width */}
              {Platform.OS === 'web' && (
                <View style={styles.settingBlock}>
                  <Text style={styles.settingLabel}>Ancho de lectura (PC)</Text>
                  <View style={styles.settingRow}>
                    {['Compacto', 'Normal', 'Amplio'].map((lbl, i) => {
                      const active = widthIdx === i;
                      return (
                        <TouchableOpacity
                          key={lbl}
                          style={[styles.settingChip, active && styles.settingChipActive]}
                          onPress={() => setWidthIdx(i)}
                        >
                          <Text
                            style={[
                              styles.settingChipText,
                              active && styles.settingChipTextActive,
                            ]}
                          >
                            {lbl}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Floating Page Counter Toggle */}
              <TouchableOpacity
                style={styles.toggleRow}
                onPress={() => updatePrefs({ showPageHud: !prefs.showPageHud })}
              >
                <Text style={styles.settingLabel}>Mostrar número de página al ocultar menús</Text>
                <Ionicons
                  name={prefs.showPageHud ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={prefs.showPageHud ? '#818cf8' : '#64748b'}
                />
              </TouchableOpacity>
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#09090b',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: '#13151d',
    borderBottomWidth: 1,
    borderBottomColor: '#232634',
  },
  backBtn: {
    padding: 4,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: '#f8fafc',
    fontSize: 14,
    fontWeight: '700',
  },
  subTitle: {
    color: '#94a3b8',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 1,
  },
  chapterPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.45)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    maxWidth: 112,
  },
  chapterPillText: {
    color: '#e0e7ff',
    fontSize: 12,
    fontWeight: '700',
  },
  infoIconBtn: {
    padding: 5,
  },
  progressTrack: {
    height: 3,
    backgroundColor: '#1c1f2b',
    width: '100%',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#6366f1',
  },
  listContent: {
    alignItems: 'center',
    paddingBottom: 120,
  },
  webPagedBody: {
    flex: 1,
    backgroundColor: '#09090b',
  },
  webPagedStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageWrap: {
    backgroundColor: '#09090b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageLoader: {
    flex: 1,
    paddingVertical: 54,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pageLoaderText: {
    color: '#94a3b8',
    fontSize: 12.5,
    fontWeight: '600',
  },
  pageErrorBox: {
    width: '100%',
    paddingVertical: 46,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#13151d',
    borderBottomWidth: 1,
    borderBottomColor: '#232634',
  },
  pageErrorText: {
    color: '#cbd5e1',
    fontSize: 13,
    textAlign: 'center',
  },
  mobileReaderBody: {
    flex: 1,
    position: 'relative',
  },
  mobileWebView: {
    flex: 1,
    backgroundColor: '#09090b',
  },
  floatingPagePill: {
    position: 'absolute',
    right: 12,
    backgroundColor: 'rgba(15, 18, 30, 0.86)',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.45)',
  },
  floatingPageText: {
    color: '#e2e8f0',
    fontSize: 12,
    fontWeight: '700',
  },
  readerBottomDock: {
    backgroundColor: 'rgba(17, 19, 28, 0.96)',
    borderTopWidth: 1,
    borderTopColor: '#24283b',
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 8,
  },
  scrubberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scrubberStepBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#1d2130',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrubberHitArea: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
    position: 'relative',
  },
  scrubberTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#282d42',
    overflow: 'hidden',
  },
  scrubberFill: {
    height: '100%',
    backgroundColor: '#6366f1',
  },
  scrubberThumb: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#e0e7ff',
    borderWidth: 2,
    borderColor: '#6366f1',
  },
  scrubberCounter: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '700',
    minWidth: 42,
    textAlign: 'right',
  },
  dockActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dockNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#232738',
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
  },
  dockNavBtnPrimary: {
    backgroundColor: '#4f46e5',
  },
  dockNavText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  dockCenterBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#1b1f2e',
    borderWidth: 1,
    borderColor: '#2e344d',
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRadius: 10,
  },
  dockCenterText: {
    color: '#e0e7ff',
    fontSize: 12,
    fontWeight: '700',
  },
  dockIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#1b1f2e',
    borderWidth: 1,
    borderColor: '#2e344d',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockIconBtnActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: 'rgba(251, 191, 36, 0.45)',
  },
  footerNav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    padding: 16,
  },
  navBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#232634',
    paddingVertical: 13,
    borderRadius: 12,
  },
  navBtnPrimary: {
    backgroundColor: '#6366f1',
  },
  navBtnDisabled: {
    opacity: 0.35,
  },
  navBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  scrollTopFab: {
    position: 'absolute',
    right: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(99, 102, 241, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 5,
  },
  chapBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  chapSheet: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    backgroundColor: '#181a24',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#2c3044',
    gap: 10,
  },
  chapHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#272a38',
  },
  chapHeaderTitle: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: '700',
  },
  chapSortBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#23273a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chapSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#11131c',
    borderWidth: 1,
    borderColor: '#2a2e42',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  chapSearchInput: {
    flex: 1,
    color: '#f8fafc',
    fontSize: 13.5,
    padding: 0,
  },
  chapList: {
    maxHeight: 360,
  },
  chapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  chapRowActive: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
  },
  chapRowText: {
    flex: 1,
    color: '#cbd5e1',
    fontSize: 14,
    fontWeight: '500',
  },
  chapRowTextActive: {
    color: '#e0e7ff',
    fontWeight: '700',
  },
  chapRowTextRead: {
    color: '#86efac',
  },
  chapCurrentPill: {
    backgroundColor: 'rgba(99, 102, 241, 0.35)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  chapCurrentPillText: {
    color: '#e0e7ff',
    fontSize: 10.5,
    fontWeight: '700',
  },
  settingBlock: {
    gap: 7,
  },
  settingLabel: {
    color: '#e2e8f0',
    fontSize: 13,
    fontWeight: '700',
  },
  settingHint: {
    color: '#94a3b8',
    fontSize: 11.5,
    lineHeight: 16,
  },
  settingRow: {
    flexDirection: 'row',
    gap: 7,
  },
  settingChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#11131d',
    borderWidth: 1,
    borderColor: '#2c3147',
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  settingChipActive: {
    backgroundColor: '#4f46e5',
    borderColor: '#818cf8',
  },
  settingChipText: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '700',
  },
  settingChipTextActive: {
    color: '#ffffff',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#25293a',
  },
});
