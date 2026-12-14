import { NativeModules, Platform } from 'react-native';

interface RustEngineNativeModule {
  startServer(preferredPort: number): Promise<string>;
  getRunningUrl(): Promise<string | null>;
}

const PREFERRED_MOBILE_RUST_PORT = 17421;

let embeddedRustUrl: string | null = null;
let startPromise: Promise<string | null> | null = null;

function getNativeModule(): RustEngineNativeModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules.RustEngine as RustEngineNativeModule | undefined;
  if (!mod || typeof mod.startServer !== 'function') return null;
  return mod;
}

export function getMobileEmbeddedRustUrl(): string | null {
  return embeddedRustUrl;
}

export function isMobileEmbeddedRustUrl(url: string | undefined): boolean {
  if (!url) return false;
  if (embeddedRustUrl && url.replace(/\/+$/, '') === embeddedRustUrl) return true;
  return Platform.OS === 'android' && /^http:\/\/127\.0\.0\.1:\d+\/?$/i.test(url.trim());
}

export async function ensureMobileRustEngine(): Promise<string | null> {
  if (Platform.OS !== 'android') return null;
  if (embeddedRustUrl) return embeddedRustUrl;
  if (startPromise) return startPromise;

  const mod = getNativeModule();
  if (!mod) return null;

  startPromise = (async () => {
    try {
      const url = await mod.startServer(PREFERRED_MOBILE_RUST_PORT);
      if (!url || !url.startsWith('http://127.0.0.1:')) {
        return null;
      }
      const clean = url.replace(/\/+$/, '');
      // Wait briefly until embedded Axum loopback listener answers /health
      for (let i = 0; i < 8; i++) {
        try {
          const res = await fetch(`${clean}/health`);
          if (res.ok) {
            embeddedRustUrl = clean;
            return clean;
          }
        } catch {
          // retry shortly
        }
        await new Promise((r) => setTimeout(r, 75));
      }
      embeddedRustUrl = clean;
      return clean;
    } catch {
      return null;
    } finally {
      startPromise = null;
    }
  })();

  return startPromise;
}
