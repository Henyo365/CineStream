import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type { CatalogFilterValues, SourceFilterSchema } from '../types';

interface SearchFilterPanelProps {
  visible: boolean;
  loading: boolean;
  schema: SourceFilterSchema | null;
  values: CatalogFilterValues;
  accentColor: string;
  sourceName: string;
  isGlobalMode: boolean;
  onChange: (key: keyof CatalogFilterValues, value: string | undefined) => void;
  onApply: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

export function countActiveFilters(values: CatalogFilterValues): number {
  return Object.values(values).filter((v) => typeof v === 'string' && v.trim().length > 0).length;
}

export function SearchFilterPanel({
  visible,
  loading,
  schema,
  values,
  accentColor,
  sourceName,
  isGlobalMode,
  onChange,
  onApply,
  onClearAll,
  onClose,
}: SearchFilterPanelProps) {
  const activeCount = countActiveFilters(values);

  // Build readable active filter badges for quick 1-click removal even when drawer is collapsed
  const activeBadges: Array<{ key: keyof CatalogFilterValues; label: string }> = [];
  if (schema) {
    for (const grp of schema.groups) {
      const k = grp.key as keyof CatalogFilterValues;
      const val = values[k];
      if (!val) continue;
      const opt = grp.options.find((o) => o.value === val);
      activeBadges.push({
        key: k,
        label: `${grp.label}: ${opt?.label || val}`,
      });
    }
  } else {
    for (const [k, v] of Object.entries(values)) {
      if (v) {
        activeBadges.push({
          key: k as keyof CatalogFilterValues,
          label: `${k}: ${v}`,
        });
      }
    }
  }

  if (!visible && activeBadges.length === 0) {
    return null;
  }

  return (
    <View style={styles.wrapper}>
      {/* Active filter summary pills (always visible when filters are active) */}
      {activeBadges.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.activeStrip}
        >
          {activeBadges.map((b) => (
            <TouchableOpacity
              key={b.key}
              style={[styles.activePill, { borderColor: accentColor }]}
              onPress={() => onChange(b.key, undefined)}
              accessibilityRole="button"
              accessibilityLabel={`Quitar filtro ${b.label}`}
            >
              <Text style={styles.activePillText}>{b.label}</Text>
              <Ionicons name="close" size={13} color="#cbd5e1" />
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={styles.clearInlineBtn}
            onPress={onClearAll}
            accessibilityRole="button"
            accessibilityLabel="Limpiar todos los filtros"
          >
            <Text style={styles.clearInlineText}>Limpiar todo</Text>
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* Expandable Native Filter Drawer */}
      {visible && (
        <View style={styles.panel}>
          <View style={styles.panelHeader}>
            <View style={styles.panelTitleRow}>
              <Ionicons name="options-outline" size={16} color={accentColor} />
              <Text style={styles.panelTitle}>
                Filtros nativos · {isGlobalMode ? 'Todas las fuentes' : sourceName}
              </Text>
              {activeCount > 0 && (
                <View style={[styles.countBadge, { backgroundColor: accentColor }]}>
                  <Text style={styles.countBadgeText}>{activeCount}</Text>
                </View>
              )}
            </View>
            <View style={styles.panelHeaderActions}>
              {activeCount > 0 && (
                <TouchableOpacity onPress={onClearAll} style={styles.ghostBtn}>
                  <Text style={styles.ghostBtnText}>Restablecer</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={onClose}
                style={styles.closeIconBtn}
                accessibilityRole="button"
                accessibilityLabel="Cerrar panel de filtros"
              >
                <Ionicons name="chevron-up" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
          </View>

          {loading && !schema ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={accentColor} />
              <Text style={styles.loadingText}>Cargando filtros nativos...</Text>
            </View>
          ) : schema && schema.groups.length > 0 ? (
            <ScrollView
              style={styles.groupsScroll}
              contentContainerStyle={styles.groupsList}
              nestedScrollEnabled
              showsVerticalScrollIndicator
            >
              {schema.groups.map((grp) => {
                const key = grp.key as keyof CatalogFilterValues;
                const current = values[key];
                return (
                  <View key={grp.key} style={styles.groupRow}>
                    <Text style={styles.groupLabel}>{grp.label}</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.optionsStrip}
                    >
                      <TouchableOpacity
                        style={[
                          styles.optionChip,
                          !current && styles.optionChipSelected,
                          !current && { borderColor: accentColor },
                        ]}
                        onPress={() => onChange(key, undefined)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: !current }}
                      >
                        <Text
                          style={[
                            styles.optionChipText,
                            !current && styles.optionChipTextSelected,
                          ]}
                        >
                          Todos
                        </Text>
                      </TouchableOpacity>
                      {grp.options.map((opt) => {
                        const selected = current === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            style={[
                              styles.optionChip,
                              selected && styles.optionChipSelected,
                              selected && {
                                backgroundColor: accentColor,
                                borderColor: accentColor,
                              },
                            ]}
                            onPress={() => onChange(key, selected ? undefined : opt.value)}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                          >
                            <Text
                              style={[
                                styles.optionChipText,
                                selected && styles.optionChipTextOnAccent,
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                );
              })}
            </ScrollView>
          ) : (
            <Text style={styles.loadingText}>
              Esta fuente no expone filtros adicionales. Usa la barra de búsqueda superior.
            </Text>
          )}

          <View style={styles.panelFooter}>
            <Text style={styles.footerHint}>
              Combina género, tipo, estado, año y orden usando las rutas nativas del sitio.
            </Text>
            <TouchableOpacity
              style={[styles.applyBtn, { backgroundColor: '#4f46e5' }]}
              onPress={onApply}
              accessibilityRole="button"
            >
              <Ionicons name="funnel" size={14} color="#ffffff" />
              <Text style={styles.applyBtnText}>
                {activeCount > 0 ? `Aplicar (${activeCount})` : 'Explorar catálogo'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 8,
    marginBottom: 8,
  },
  activeStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 2,
  },
  activePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(99, 102, 241, 0.16)',
    borderWidth: 1,
  },
  activePillText: {
    color: '#e0e7ff',
    fontSize: 12,
    fontWeight: '600',
  },
  clearInlineBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  clearInlineText: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '600',
  },
  panel: {
    backgroundColor: '#161925',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#272c40',
    padding: 12,
    gap: 10,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  panelTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  panelTitle: {
    color: '#f1f5f9',
    fontSize: 13.5,
    fontWeight: '700',
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    color: '#09090b',
    fontSize: 11,
    fontWeight: '800',
  },
  panelHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ghostBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#222638',
  },
  ghostBtnText: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '600',
  },
  closeIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#222638',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  loadingText: {
    color: '#94a3b8',
    fontSize: 12.5,
  },
  groupsScroll: {
    maxHeight: Platform.OS === 'web' ? 320 : 250,
  },
  groupsList: {
    gap: 9,
  },
  groupRow: {
    gap: 5,
  },
  groupLabel: {
    color: '#94a3b8',
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  optionsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 2,
  },
  optionChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#1f2333',
    borderWidth: 1,
    borderColor: '#2c3248',
    minHeight: 30,
    justifyContent: 'center',
  },
  optionChipSelected: {
    backgroundColor: '#2b3048',
  },
  optionChipText: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '600',
  },
  optionChipTextSelected: {
    color: '#ffffff',
  },
  optionChipTextOnAccent: {
    color: '#09090b',
    fontWeight: '700',
  },
  panelFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#23273a',
    flexWrap: 'wrap',
  },
  footerHint: {
    color: '#64748b',
    fontSize: 11.5,
    flex: 1,
    minWidth: 180,
  },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    minHeight: 34,
  },
  applyBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
});
