import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { checkBackendHealth, type BackendHealthResult } from '../services/api';
import {
  DEFAULT_BACKEND_URL,
  ensureMobileRustEngine,
  exportLibraryBackup,
  getDesktopEmbeddedBackendUrl,
  getMobileEmbeddedRustUrl,
  importLibraryBackup,
  isLocalOnDeviceBackend,
  isMobileEmbeddedRustUrl,
  STANDALONE_BACKEND_URL,
} from '../services/storage';
import { verifyVaultCode } from '../sources';

interface SettingsModalProps {
  visible: boolean;
  currentUrl: string;
  currentPin?: string;
  vaultUnlocked?: boolean;
  onToggleVault?: (unlock: boolean) => void;
  onLibraryImported?: () => void;
  onSave: (newUrl: string, newPin: string) => void;
  onClose: () => void;
}

function normalizeInputUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  // Use http:// for local LAN/IP addresses, https:// for domains (like Railway)
  const isLocal = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(clean);
  return `${isLocal ? 'http' : 'https'}://${clean}`;
}

export function SettingsModal({
  visible,
  currentUrl,
  currentPin = '',
  vaultUnlocked = false,
  onToggleVault,
  onLibraryImported,
  onSave,
  onClose,
}: SettingsModalProps) {
  const [url, setUrl] = useState(currentUrl);
  const [mobileMode, setMobileMode] = useState<'local' | 'external'>(
    isLocalOnDeviceBackend(currentUrl) ? 'local' : 'external',
  );
  const [pin, setPin] = useState(currentPin);
  const [showPin, setShowPin] = useState(false);
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<BackendHealthResult | null>(null);
  const [secretTapCount, setSecretTapCount] = useState(0);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagInput, setDiagInput] = useState('');
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupJsonInput, setBackupJsonInput] = useState('');
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      const isLocal = isLocalOnDeviceBackend(currentUrl);
      setMobileMode(isLocal ? 'local' : 'external');
      setUrl(isLocal ? '' : currentUrl);
      setPin(currentPin);
      setShowPin(false);
      setHealth(null);
      setSecretTapCount(0);
      setDiagOpen(false);
      setDiagInput('');
      setBackupOpen(false);
      setBackupJsonInput('');
      setBackupMsg(null);
    }
  }, [visible, currentUrl, currentPin]);

  const handleExportBackup = async (asFile = false) => {
    try {
      const json = await exportLibraryBackup(vaultUnlocked);
      const fileName = `cinestream-backup-${new Date().toISOString().slice(0, 10)}.json`;
      if (Platform.OS === 'web' && typeof globalThis.document !== 'undefined') {
        const blob = new Blob([json], { type: 'application/json' });
        const dlUrl = URL.createObjectURL(blob);
        const a = globalThis.document.createElement('a');
        a.href = dlUrl;
        a.download = fileName;
        globalThis.document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          URL.revokeObjectURL(dlUrl);
          a.remove();
        }, 1200);
        setBackupMsg('Respaldo descargado (.json).');
      } else if (asFile) {
        const destFile = new File(Paths.cache, fileName);
        destFile.write(json);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(destFile.uri, {
            mimeType: 'application/json',
            dialogTitle: fileName,
          });
          setBackupMsg('Archivo .json listo para compartir o guardar.');
        } else {
          await Clipboard.setStringAsync(json);
          setBackupMsg('Respaldo copiado al portapapeles.');
        }
      } else {
        await Clipboard.setStringAsync(json);
        setBackupMsg('Respaldo copiado al portapapeles.');
      }
    } catch {
      setBackupMsg('No se pudo exportar el respaldo.');
    }
  };

  const handleImportBackup = async (raw?: string) => {
    try {
      const payload = (raw ?? backupJsonInput).trim();
      if (!payload) {
        setBackupMsg('Pega primero el JSON de tu respaldo.');
        return;
      }
      const res = await importLibraryBackup(payload);
      setBackupJsonInput('');
      setBackupMsg(`Importado: ${res.favoritesCount} favoritos y ${res.watchedCount} vistos.`);
      onLibraryImported?.();
    } catch {
      setBackupMsg('El texto no es un respaldo JSON válido de CineStream.');
    }
  };

  const handlePickWebBackupFile = () => {
    if (Platform.OS !== 'web' || typeof globalThis.document === 'undefined') return;
    const input = globalThis.document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void file.text().then((txt) => void handleImportBackup(txt));
    };
    input.click();
  };

  const handleHeaderSecretTap = () => {
    setSecretTapCount((prev) => {
      const next = prev + 1;
      if (next >= 7) {
        setDiagOpen(true);
        return 0;
      }
      return next;
    });
  };

  const handleDiagSubmit = () => {
    if (vaultUnlocked) {
      onToggleVault?.(false);
      setDiagOpen(false);
      setDiagInput('');
      onClose();
      return;
    }
    if (verifyVaultCode(diagInput)) {
      onToggleVault?.(true);
      setDiagOpen(false);
      setDiagInput('');
      onClose();
    } else {
      setDiagInput('');
    }
  };

  const isMobileNative = Platform.OS !== 'web';
  const hasMobileRust = Boolean(getMobileEmbeddedRustUrl() || isMobileEmbeddedRustUrl(currentUrl));
  const showExternalInputs = !isMobileNative || mobileMode === 'external';

  const handleTest = async () => {
    setTesting(true);
    setHealth(null);
    if (isMobileNative && mobileMode === 'local') {
      const rustUrl = getMobileEmbeddedRustUrl() || (await ensureMobileRustEngine());
      const res = await checkBackendHealth(rustUrl || STANDALONE_BACKEND_URL);
      setHealth(res);
      setTesting(false);
      return;
    }
    const normalized = normalizeInputUrl(url);
    setUrl(normalized);
    const res = await checkBackendHealth(normalized, pin);
    setHealth(res);
    setTesting(false);
  };

  const handleSave = async () => {
    if (isMobileNative && mobileMode === 'local') {
      const rustUrl = getMobileEmbeddedRustUrl() || (await ensureMobileRustEngine());
      onSave(rustUrl || STANDALONE_BACKEND_URL, '');
      onClose();
      return;
    }
    const normalized = normalizeInputUrl(url) || DEFAULT_BACKEND_URL;
    onSave(normalized, pin.trim());
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView
          style={styles.cardScroll}
          contentContainerStyle={styles.card}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.titleRow}
              activeOpacity={1}
              onPress={handleHeaderSecretTap}
            >
              <Ionicons
                name={isMobileNative ? 'flash-outline' : 'server-outline'}
                size={20}
                color={isMobileNative && mobileMode === 'local' ? '#4ade80' : '#818cf8'}
              />
              <Text style={styles.title}>
                {isMobileNative ? 'Conexión y Ajustes' : 'Configurar Backend'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color="#a1a1aa" />
            </TouchableOpacity>
          </View>

          {isMobileNative && (
            <View style={styles.modeSwitchRow}>
              <TouchableOpacity
                style={[
                  styles.modeSwitchBtn,
                  mobileMode === 'local' && styles.modeSwitchBtnActiveLocal,
                ]}
                onPress={() => {
                  setMobileMode('local');
                  setHealth(null);
                }}
              >
                <Ionicons
                  name="flash"
                  size={15}
                  color={mobileMode === 'local' ? '#4ade80' : '#94a3b8'}
                />
                <Text
                  style={[
                    styles.modeSwitchText,
                    mobileMode === 'local' && styles.modeSwitchTextActiveLocal,
                  ]}
                >
                  Modo Rust Local
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modeSwitchBtn,
                  mobileMode === 'external' && styles.modeSwitchBtnActiveExt,
                ]}
                onPress={() => {
                  setMobileMode('external');
                  setHealth(null);
                }}
              >
                <Ionicons
                  name="server-outline"
                  size={15}
                  color={mobileMode === 'external' ? '#a5b4fc' : '#94a3b8'}
                />
                <Text
                  style={[
                    styles.modeSwitchText,
                    mobileMode === 'external' && styles.modeSwitchTextActiveExt,
                  ]}
                >
                  Servidor Externo
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {isMobileNative && mobileMode === 'local' ? (
            <View style={styles.standaloneBox}>
              <View style={styles.standaloneHeader}>
                <View style={styles.titleRow}>
                  <Ionicons name="hardware-chip-outline" size={17} color="#4ade80" />
                  <Text style={styles.standaloneTitle}>
                    {hasMobileRust ? 'Motor Rust 100% Integrado' : 'Motor Directo en tu Celular'}
                  </Text>
                </View>
                <View style={styles.standaloneBadge}>
                  <Text style={styles.standaloneBadgeText}>
                    {hasMobileRust ? 'RUST LOCAL' : 'SIN SERVIDOR'}
                  </Text>
                </View>
              </View>
              <Text style={styles.standaloneBody}>
                {hasMobileRust
                  ? 'El motor nativo en Rust corre directamente dentro de tu teléfono (127.0.0.1) sin depender de ningún servidor externo. AnimeFLV, JKAnime, Hackstore, LeerCapitulo, búsqueda, filtros, caché de imágenes y descargas offline HLS/MP4 funcionan 100% en tu celular.'
                  : 'No necesitas configurar ninguna URL. AnimeFLV, JKAnime, Hackstore y LeerCapitulo se cargan y resuelven directo desde tu conexión, con búsqueda, filtros y reproductor nativo HD integrados.'}
              </Text>
              <Text style={styles.standaloneHint}>
                Igual que la app de escritorio, ya no necesitas poner ninguna URL de servidor.
              </Text>
            </View>
          ) : (
            <Text style={styles.help}>
              {getDesktopEmbeddedBackendUrl()
                ? 'Usando el motor local integrado en tu PC (JKAnime y descargas funcionan directo con tu conexión). También puedes cambiarlo si prefieres un servidor externo.'
                : isMobileNative
                  ? 'Opcional: conecta tu propio servidor en PC o Railway (ej. http://192.168.1.50:3001). Si el servidor cae, el celular usará automáticamente su motor directo.'
                  : 'Ingresa la URL de tu servidor en Railway (ej. https://cinestream.up.railway.app) o tu IP local (ej. http://192.168.1.50:3001).'}
            </Text>
          )}

          {showExternalInputs && (
            <>
              <View style={styles.inputGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>URL del servidor</Text>
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    {(() => {
                      const desktopUrl = getDesktopEmbeddedBackendUrl();
                      if (desktopUrl) {
                        return url !== desktopUrl ? (
                          <TouchableOpacity
                            onPress={() => {
                              setUrl(desktopUrl);
                              setHealth(null);
                            }}
                          >
                            <Text style={styles.resetLink}>Motor integrado (PC)</Text>
                          </TouchableOpacity>
                        ) : null;
                      }
                      return Platform.OS === 'web' && url !== 'http://localhost:3001' ? (
                        <TouchableOpacity
                          onPress={() => {
                            setUrl('http://localhost:3001');
                            setHealth(null);
                          }}
                        >
                          <Text style={styles.resetLink}>Motor PC (localhost)</Text>
                        </TouchableOpacity>
                      ) : null;
                    })()}
                    {!isMobileNative && url !== DEFAULT_BACKEND_URL && (
                      <TouchableOpacity
                        onPress={() => {
                          setUrl(DEFAULT_BACKEND_URL);
                          setHealth(null);
                        }}
                      >
                        <Text style={styles.resetLink}>Restablecer</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
                <TextInput
                  style={styles.input}
                  value={url}
                  onChangeText={(text) => {
                    setUrl(text);
                    setHealth(null);
                  }}
                  placeholder="https://tu-app.up.railway.app"
                  placeholderTextColor="#71717a"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>PIN de acceso (opcional)</Text>
                <View style={styles.pinInputWrap}>
                  <TextInput
                    style={styles.pinInput}
                    value={pin}
                    onChangeText={(text) => {
                      setPin(text);
                      setHealth(null);
                    }}
                    placeholder="Solo si configuraste ACCESS_PIN"
                    placeholderTextColor="#71717a"
                    secureTextEntry={!showPin}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPin((v) => !v)}
                    style={styles.eyeBtn}
                  >
                    <Ionicons
                      name={showPin ? 'eye-off-outline' : 'eye-outline'}
                      size={19}
                      color="#94a3b8"
                    />
                  </TouchableOpacity>
                </View>
              </View>
            </>
          )}

          {diagOpen && (
            <View style={styles.inputGroup}>
              <Text style={styles.label}>
                {vaultUnlocked ? 'Módulo adicional activo' : 'Código de diagnóstico'}
              </Text>
              {vaultUnlocked ? (
                <TouchableOpacity style={styles.testBtn} onPress={handleDiagSubmit}>
                  <Text style={styles.testBtnText}>Ocultar módulo ahora</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.pinInputWrap}>
                  <TextInput
                    style={styles.pinInput}
                    value={diagInput}
                    onChangeText={setDiagInput}
                    placeholder="Ingresa secuencia..."
                    placeholderTextColor="#71717a"
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={handleDiagSubmit}
                  />
                  <TouchableOpacity onPress={handleDiagSubmit} style={styles.eyeBtn}>
                    <Ionicons name="arrow-forward-circle" size={22} color="#818cf8" />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {health && (
            <View
              style={[
                styles.statusBox,
                health.ok && health.pinValid !== false
                  ? styles.statusBoxOk
                  : health.ok && health.pinValid === false
                    ? styles.statusBoxWarn
                    : styles.statusBoxFail,
              ]}
            >
              <Ionicons
                name={
                  health.ok && health.pinValid !== false
                    ? 'checkmark-circle'
                    : health.ok && health.pinValid === false
                      ? 'lock-closed'
                      : 'alert-circle'
                }
                size={18}
                color={
                  health.ok && health.pinValid !== false
                    ? '#4ade80'
                    : health.ok && health.pinValid === false
                      ? '#fbbf24'
                      : '#f87171'
                }
              />
              <Text
                style={[
                  styles.statusText,
                  health.ok && health.pinValid !== false
                    ? styles.statusOk
                    : health.ok && health.pinValid === false
                      ? styles.statusWarn
                      : styles.statusFail,
                ]}
              >
                {health.ok && health.pinValid !== false
                  ? health.engine === 'local'
                    ? `⚡ Motor autónomo listo en tu celular${health.version ? ` v${health.version}` : ''}`
                    : `Conectado${health.engine === 'rust' ? ' • ⚡ Motor Rust' : ''}${health.version ? ` v${health.version}` : ''}${health.latencyMs ? ` (${health.latencyMs} ms)` : ''}${health.requiresPin ? ' • PIN válido' : ''}`
                  : health.error || 'No se pudo conectar con el servidor.'}
              </Text>
            </View>
          )}

          {/* Library Backup & Sync */}
          <View style={styles.backupBox}>
            <TouchableOpacity
              style={styles.backupHeader}
              onPress={() => setBackupOpen((v) => !v)}
            >
              <View style={styles.titleRow}>
                <Ionicons name="cloud-download-outline" size={16} color="#a5b4fc" />
                <Text style={styles.label}>Respaldo de Favoritos y Progreso</Text>
              </View>
              <Ionicons
                name={backupOpen ? 'chevron-up' : 'chevron-down'}
                size={16}
                color="#94a3b8"
              />
            </TouchableOpacity>
            {backupOpen && (
              <View style={styles.backupBody}>
                <View style={styles.backupBtnRow}>
                  <TouchableOpacity
                    style={styles.backupActionBtn}
                    onPress={() => void handleExportBackup(Platform.OS !== 'web')}
                  >
                    <Ionicons
                      name={Platform.OS === 'web' ? 'download-outline' : 'share-outline'}
                      size={15}
                      color="#e0e7ff"
                    />
                    <Text style={styles.backupActionText}>
                      {Platform.OS === 'web' ? 'Exportar .json' : 'Exportar .json'}
                    </Text>
                  </TouchableOpacity>
                  {Platform.OS !== 'web' && (
                    <TouchableOpacity
                      style={styles.backupActionBtn}
                      onPress={() => void handleExportBackup(false)}
                    >
                      <Ionicons name="copy-outline" size={15} color="#e0e7ff" />
                      <Text style={styles.backupActionText}>Copiar JSON</Text>
                    </TouchableOpacity>
                  )}
                  {Platform.OS === 'web' ? (
                    <TouchableOpacity
                      style={styles.backupActionBtn}
                      onPress={handlePickWebBackupFile}
                    >
                      <Ionicons name="push-outline" size={15} color="#e0e7ff" />
                      <Text style={styles.backupActionText}>Importar .json</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.backupActionBtn}
                      onPress={() =>
                        void Clipboard.getStringAsync().then((t) => {
                          if (t) void handleImportBackup(t);
                        })
                      }
                    >
                      <Ionicons name="clipboard-outline" size={15} color="#e0e7ff" />
                      <Text style={styles.backupActionText}>Pegar e importar</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {Platform.OS !== 'web' && (
                  <View style={styles.pinInputWrap}>
                    <TextInput
                      style={styles.pinInput}
                      value={backupJsonInput}
                      onChangeText={setBackupJsonInput}
                      placeholder="O pega el JSON aquí..."
                      placeholderTextColor="#71717a"
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TouchableOpacity
                      onPress={() => void handleImportBackup()}
                      style={styles.eyeBtn}
                    >
                      <Ionicons name="checkmark-circle" size={20} color="#818cf8" />
                    </TouchableOpacity>
                  </View>
                )}
                {backupMsg && <Text style={styles.backupMsg}>{backupMsg}</Text>}
              </View>
            )}
          </View>

          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.testBtn}
              onPress={() => void handleTest()}
              disabled={testing}
            >
              {testing ? (
                <ActivityIndicator size="small" color="#e4e4e7" />
              ) : (
                <Text style={styles.testBtnText}>
                  {isMobileNative && mobileMode === 'local' ? 'Verificar Rust' : 'Probar conexión'}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={styles.saveBtn} onPress={() => void handleSave()}>
              <Text style={styles.saveBtnText}>
                {isMobileNative && mobileMode === 'local' ? 'Usar Motor Rust' : 'Guardar'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  cardScroll: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
  },
  card: {
    width: '100%',
    backgroundColor: '#181a24',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: '#2c3044',
    gap: 14,
  },
  backupBox: {
    backgroundColor: '#12141e',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#262a3d',
    padding: 12,
    gap: 10,
  },
  backupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backupBody: {
    gap: 8,
  },
  backupBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  backupActionBtn: {
    flex: 1,
    minWidth: '45%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#23273a',
    borderRadius: 9,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#323854',
  },
  backupActionText: {
    color: '#e0e7ff',
    fontSize: 12.5,
    fontWeight: '600',
  },
  backupMsg: {
    color: '#86efac',
    fontSize: 12,
    fontWeight: '600',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: '#f8fafc',
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  help: {
    color: '#94a3b8',
    fontSize: 12.5,
    lineHeight: 18,
  },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#10121b',
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#24283b',
  },
  modeSwitchBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 9,
  },
  modeSwitchBtnActiveLocal: {
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.35)',
  },
  modeSwitchBtnActiveExt: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.45)',
  },
  modeSwitchText: {
    color: '#94a3b8',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modeSwitchTextActiveLocal: {
    color: '#86efac',
  },
  modeSwitchTextActiveExt: {
    color: '#e0e7ff',
  },
  standaloneBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.28)',
    borderRadius: 12,
    padding: 13,
    gap: 8,
  },
  standaloneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  standaloneTitle: {
    color: '#ecfdf5',
    fontSize: 13.5,
    fontWeight: '700',
  },
  standaloneBadge: {
    backgroundColor: 'rgba(34, 197, 94, 0.2)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.35)',
  },
  standaloneBadgeText: {
    color: '#4ade80',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  standaloneBody: {
    color: '#cbd5e1',
    fontSize: 12.5,
    lineHeight: 18,
  },
  standaloneHint: {
    color: '#94a3b8',
    fontSize: 11.5,
    lineHeight: 16,
  },
  inputGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    color: '#cbd5e1',
    fontSize: 12.5,
    fontWeight: '600',
  },
  resetLink: {
    color: '#818cf8',
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#0e1017',
    borderWidth: 1,
    borderColor: '#32364a',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: '#f8fafc',
    fontSize: 14,
  },
  pinInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0e1017',
    borderWidth: 1,
    borderColor: '#32364a',
    borderRadius: 10,
    paddingLeft: 14,
    paddingRight: 8,
  },
  pinInput: {
    flex: 1,
    paddingVertical: 11,
    color: '#f8fafc',
    fontSize: 14,
  },
  eyeBtn: {
    padding: 6,
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  statusBoxOk: {
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
    borderColor: 'rgba(74, 222, 128, 0.3)',
  },
  statusBoxWarn: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderColor: 'rgba(251, 191, 36, 0.35)',
  },
  statusBoxFail: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: 'rgba(248, 113, 113, 0.3)',
  },
  statusText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
  statusOk: {
    color: '#4ade80',
  },
  statusWarn: {
    color: '#fbbf24',
  },
  statusFail: {
    color: '#f87171',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 4,
  },
  testBtn: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#252938',
    minWidth: 128,
    alignItems: 'center',
  },
  testBtnText: {
    color: '#e2e8f0',
    fontSize: 13.5,
    fontWeight: '600',
  },
  saveBtn: {
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#6366f1',
  },
  saveBtnText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '700',
  },
});
