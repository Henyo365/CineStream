import { Platform } from 'react-native';

const STYLE_ELEMENT_ID = 'cinestream-web-polish';

/**
 * Injects dark-mode native scrollbars, high-contrast keyboard focus rings,
 * hover card micro-interactions, and reduced-motion guards on Web / Desktop.
 */
export function injectWebPolishStyles(): void {
  if (Platform.OS !== 'web' || typeof globalThis.document === 'undefined') return;
  if (globalThis.document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = globalThis.document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
    :root {
      color-scheme: dark;
      --cs-bg: #10121b;
      --cs-surface: #181b28;
      --cs-border: #272c40;
      --cs-accent: #6366f1;
      --cs-accent-bright: #818cf8;
    }

    html, body {
      background-color: #10121b;
      color: #f1f5f9;
      scrollbar-color: #343b56 #10121b;
      scrollbar-width: thin;
    }

    /* Clean thin dark scrollbars for WebView2 / Chromium */
    ::-webkit-scrollbar {
      width: 8px;
      height: 8px;
    }
    ::-webkit-scrollbar-track {
      background: #10121b;
    }
    ::-webkit-scrollbar-thumb {
      background: #2f354e;
      border-radius: 999px;
      border: 2px solid #10121b;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: #475074;
    }

    /* High-contrast keyboard focus ring (WCAG 2.4.7) */
    :where(a, button, input, select, textarea, [role="button"], [tabindex]):focus-visible {
      outline: 2px solid #818cf8 !important;
      outline-offset: 2px !important;
    }

    /* Avoid ugly browser default focus outline on mouse click while keeping :focus-visible */
    input:focus:not(:focus-visible) {
      outline: none;
    }

    /* Subtle hover transitions on pointer devices */
    @media (hover: hover) {
      [role="button"] {
        cursor: pointer;
        transition: transform 140ms ease, background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
      }
      [data-cs-card="true"]:hover {
        transform: translateY(-3px);
      }
      [data-cs-card="true"]:hover img {
        filter: brightness(1.07);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      [role="button"], [data-cs-card="true"] {
        transition: none !important;
        transform: none !important;
      }
    }

    ::selection {
      background: rgba(99, 102, 241, 0.35);
      color: #ffffff;
    }
  `;
  globalThis.document.head.appendChild(style);
}
