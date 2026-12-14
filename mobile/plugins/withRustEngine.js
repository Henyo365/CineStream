const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const RUST_MODULE_KT = `package com.cinestream.app

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class RustEngineModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    @Volatile
    private var libraryLoaded = false

    init {
      try {
        System.loadLibrary("cinestream_jni")
        libraryLoaded = true
      } catch (_: Throwable) {
        libraryLoaded = false
      }
    }
  }

  private external fun nativeStartServer(preferredPort: Int, cacheDir: String): Int
  private external fun nativeGetPort(): Int

  override fun getName(): String = "RustEngine"

  @ReactMethod
  fun startServer(preferredPort: Int, promise: Promise) {
    if (!libraryLoaded) {
      promise.reject("RUST_LIB_MISSING", "libcinestream_jni.so no cargada")
      return
    }
    Thread {
      try {
        val cachePath = reactApplicationContext.cacheDir?.absolutePath ?: ""
        val port = nativeStartServer(preferredPort, cachePath)
        if (port > 0) {
          promise.resolve("http://127.0.0.1:\$port")
        } else {
          promise.reject("RUST_START_FAILED", "El motor Rust no pudo iniciar en loopback")
        }
      } catch (t: Throwable) {
        promise.reject("RUST_EXCEPTION", t.message ?: "Error iniciando motor Rust", t)
      }
    }.start()
  }

  @ReactMethod
  fun getRunningUrl(promise: Promise) {
    if (!libraryLoaded) {
      promise.resolve(null)
      return
    }
    val port = nativeGetPort()
    if (port > 0) {
      promise.resolve("http://127.0.0.1:\$port")
    } else {
      promise.resolve(null)
    }
  }
}
`;

const RUST_PACKAGE_KT = `package com.cinestream.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class RustEnginePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(RustEngineModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

function copyRustArtifacts(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const androidRoot = modConfig.modRequest.platformProjectRoot;

      // 1. Copy compiled native Rust .so libraries into android/app/src/main/jniLibs/<abi>/
      const srcJniDir = path.join(projectRoot, 'rust-jni');
      const dstJniDir = path.join(androidRoot, 'app', 'src', 'main', 'jniLibs');

      for (const abi of ['arm64-v8a', 'armeabi-v7a']) {
        const srcSo = path.join(srcJniDir, abi, 'libcinestream_jni.so');
        if (fs.existsSync(srcSo)) {
          const abiDstDir = path.join(dstJniDir, abi);
          fs.mkdirSync(abiDstDir, { recursive: true });
          fs.copyFileSync(srcSo, path.join(abiDstDir, 'libcinestream_jni.so'));
        }
      }

      // 2. Write Kotlin JNI bridge module & ReactPackage
      const pkgDir = path.join(androidRoot, 'app', 'src', 'main', 'java', 'com', 'cinestream', 'app');
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'RustEngineModule.kt'), RUST_MODULE_KT, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'RustEnginePackage.kt'), RUST_PACKAGE_KT, 'utf8');

      return modConfig;
    },
  ]);
}

function registerRustPackage(config) {
  return withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (contents.includes('RustEnginePackage()')) {
      return modConfig;
    }

    // Expo SDK 58 Kotlin MainApplication template uses PackageList(this).packages.apply { ... }
    if (contents.includes('PackageList(this).packages.apply {')) {
      contents = contents.replace(
        'PackageList(this).packages.apply {',
        'PackageList(this).packages.apply {\n              add(RustEnginePackage())',
      );
    } else if (contents.includes('val packages = PackageList(this).packages')) {
      contents = contents.replace(
        'val packages = PackageList(this).packages',
        'val packages = PackageList(this).packages\n        packages.add(RustEnginePackage())',
      );
    } else if (contents.includes('return PackageList(this).packages')) {
      contents = contents.replace(
        'return PackageList(this).packages',
        'return PackageList(this).packages.apply { add(RustEnginePackage()) }',
      );
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });
}

function enableLoopbackCleartext(config) {
  return withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults?.manifest?.application?.[0];
    if (app && app.$) {
      app.$['android:usesCleartextTraffic'] = 'true';
    }
    return modConfig;
  });
}

module.exports = function withRustEngine(config) {
  config = enableLoopbackCleartext(config);
  config = copyRustArtifacts(config);
  config = registerRustPackage(config);
  return config;
};
