import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, Alert, StyleSheet,
  ScrollView, Modal, FlatList,
} from 'react-native';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/contexts/AuthContext';
import { apiRequest } from '@/utils/api';
import { playSuccessBeep, playErrorAlarm, initSounds } from '@/utils/sounds';
import { FontAwesome6 } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface ScanItem {
  id: string;
  barcode: string;
  timestamp: number;
}

interface OrderInfo {
  id: number;
  name: string;
}

export default function CountingScreen() {
  const { user } = useAuth();
  const [scannerInput, setScannerInput] = useState('');
  const [currentOrder, setCurrentOrder] = useState<OrderInfo | null>(null);
  const [currentBox, setCurrentBox] = useState('');
  const [orderBarcodes, setOrderBarcodes] = useState<Map<string, number>>(new Map()); // 货单条码及数量
  const [scanItems, setScanItems] = useState<ScanItem[]>([]);
  const [isLocked, setIsLocked] = useState(false);

  // Time/count limit settings
  const [timeLimit, setTimeLimit] = useState(0); // seconds, 0 = no limit
  const [countLimit, setCountLimit] = useState(0); // count, 0 = no limit
  const [windowCount, setWindowCount] = useState(0);
  const [windowStart, setWindowStart] = useState(0);
  const [isWindowActive, setIsWindowActive] = useState(false);

  // Settings modal
  const [showSettings, setShowSettings] = useState(false);
  const [tempTime, setTempTime] = useState('0');
  const [tempCount, setTempCount] = useState('0');

  // Sound settings
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Saving state
  const [isSaving, setIsSaving] = useState(false);

  // 超限条码集合（用户已选"增加"的条码，后续不再弹窗）
  const [exceededBarcodes, setExceededBarcodes] = useState<Set<string>>(new Set());

  const inputRef = useRef<TextInput>(null);
  const windowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSubmitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastInputRef = useRef('');
  const isProcessingRef = useRef(false); // Prevent duplicate processing

  useEffect(() => {
    initSounds();
    AsyncStorage.getItem('@yunnuo_sound_enabled').then((val) => {
      setSoundEnabled(val !== 'false');
    });
    // Auto-focus scanner input
    const timer = setTimeout(() => inputRef.current?.focus(), 500);
    return () => clearTimeout(timer);
  }, []);

  const toggleSound = async () => {
    const newVal = !soundEnabled;
    setSoundEnabled(newVal);
    await AsyncStorage.setItem('@yunnuo_sound_enabled', String(newVal));
  };

  // Reset time window
  const resetWindow = useCallback(() => {
    setWindowCount(0);
    setWindowStart(Date.now());
    setIsWindowActive(true);
    if (windowTimerRef.current) clearTimeout(windowTimerRef.current);
    if (timeLimit > 0) {
      windowTimerRef.current = setTimeout(() => {
        setIsWindowActive(false);
        setWindowCount(0);
      }, timeLimit * 1000);
    }
  }, [timeLimit]);

  // Check if scan is allowed by time/count limit
  const canScan = useCallback(() => {
    if (timeLimit === 0 && countLimit === 0) return true; // no limits
    if (timeLimit === 0) {
      // Only count limit
      return countLimit === 0 || windowCount < countLimit;
    }
    if (countLimit === 0) {
      // Only time limit - always allow within time
      return true;
    }
    // Both limits active
    if (!isWindowActive || Date.now() - windowStart >= timeLimit * 1000) {
      resetWindow();
      return true;
    }
    return windowCount < countLimit;
  }, [timeLimit, countLimit, windowCount, isWindowActive, windowStart, resetWindow]);

  const recordScan = useCallback(() => {
    if (timeLimit > 0 || countLimit > 0) {
      if (!isWindowActive || Date.now() - windowStart >= timeLimit * 1000) {
        resetWindow();
      }
      setWindowCount(prev => prev + 1);
    }
  }, [timeLimit, countLimit, isWindowActive, windowStart, resetWindow]);

  // Handle scanner input
  const handleScan = useCallback(async (rawInput: string) => {
    // Set processing flag to prevent duplicate processing
    isProcessingRef.current = true;

    const barcode = rawInput.trim();
    if (!barcode) {
      isProcessingRef.current = false;
      return;
    }

    // If not locked, parse as order-barcode format
    if (!isLocked) {
      const parts = barcode.split('-');
      if (parts.length < 2) {
        Alert.alert('格式错误', '货单条码格式为"货单-箱号"，例如 C302-6');
        setScannerInput('');
        // Keep focus for next scan
        setTimeout(() => {
          inputRef.current?.focus();
          isProcessingRef.current = false;
        }, 200);
        return;
      }
      const orderName = parts[0];
      const boxNumber = parts.slice(1).join('-');

      // Find order from backend
      try {
        const res = await apiRequest<{ success: boolean; orders: OrderInfo[] }>('/orders');
        // Case-insensitive match for order name
        const order = res.orders.find(
          (o: OrderInfo) => o.name.toLowerCase() === orderName.toLowerCase()
        );
        if (!order) {
          const availableNames = res.orders.map((o: OrderInfo) => o.name).join(', ');
          Alert.alert(
            '未找到货单',
            `货单"${orderName}"不存在，请先导入数据。\n${res.orders.length > 0 ? `已有货单: ${availableNames}` : '暂无任何货单'}`
          );
          setScannerInput('');
          setTimeout(() => {
            inputRef.current?.focus();
            isProcessingRef.current = false;
          }, 200);
          return;
        }

        // Load order barcodes
        const barcodeRes = await apiRequest<{ success: boolean; barcodes: { barcode: string; quantity: number }[] }>(
          `/orders/${order.id}/barcodes`
        );
        const barcodeMap = new Map<string, number>();
        barcodeRes.barcodes.forEach((b: { barcode: string; quantity: number }) => {
          barcodeMap.set(b.barcode, b.quantity);
        });

        setCurrentOrder(order);
        setCurrentBox(boxNumber);
        setOrderBarcodes(barcodeMap);
        setIsLocked(true);
        setScanItems([]);
        setExceededBarcodes(new Set()); // 重置超限标记
        setScannerInput('');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        // Keep focus for next scan
        setTimeout(() => {
          inputRef.current?.focus();
          isProcessingRef.current = false;
        }, 200);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '网络错误';
        Alert.alert('错误', msg);
        setScannerInput('');
        setTimeout(() => {
          inputRef.current?.focus();
          isProcessingRef.current = false;
        }, 200);
      }
      return;
    }

    // Locked state - validate barcode
    if (!canScan()) {
      setScannerInput('');
      setTimeout(() => {
        inputRef.current?.focus();
        isProcessingRef.current = false;
      }, 200);
      return;
    }

    const exists = orderBarcodes.has(barcode);
    if (exists) {
      // Check if barcode quantity exceeds limit
      const maxQuantity = orderBarcodes.get(barcode) || 0;
      const scannedCount = scanItems.filter(item => item.barcode === barcode).length;

      if (maxQuantity > 0 && scannedCount >= maxQuantity) {
        // 已超出货单数量，判断是否首次超限
        if (!exceededBarcodes.has(barcode)) {
          // 首次超限，弹出提示
          Alert.alert(
            '数量已够',
            `条码"${barcode}"已达到总数量${maxQuantity}条，是否继续增加？`,
            [
              {
                text: '取消',
                style: 'cancel',
                onPress: () => {
                  setScannerInput('');
                  setTimeout(() => {
                    inputRef.current?.focus();
                    isProcessingRef.current = false;
                  }, 200);
                },
              },
              {
                text: '增加',
                style: 'default',
                onPress: () => {
                  // 保存条码并标记该条码已超限
                  if (soundEnabled) playSuccessBeep();
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  const newItem: ScanItem = {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    barcode,
                    timestamp: Date.now(),
                  };
                  setScanItems(prev => [...prev, newItem]);
                  setExceededBarcodes(prev => new Set(prev).add(barcode));
                  recordScan();
                  setScannerInput('');
                  setTimeout(() => {
                    inputRef.current?.focus();
                    isProcessingRef.current = false;
                  }, 200);
                },
              },
            ]
          );
          return;
        }
        // 已在超限集合中，直接记录
      }

      // Success
      if (soundEnabled) playSuccessBeep();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const newItem: ScanItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        barcode,
        timestamp: Date.now(),
      };
      setScanItems(prev => [...prev, newItem]);
      recordScan();
    } else {
      // Error
      if (soundEnabled) playErrorAlarm();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('条码不存在', `条码"${barcode}"不在货单"${currentOrder?.name}"中`);
    }
    setScannerInput('');
    // Keep focus for next scan
    // Delay resetting isProcessingRef to prevent duplicate scan from onChangeText('')
    setTimeout(() => {
      inputRef.current?.focus();
      isProcessingRef.current = false;
    }, 200);
  }, [isLocked, orderBarcodes, currentOrder, canScan, recordScan, soundEnabled, exceededBarcodes]);

  // Handle text change with auto-submit (100ms debounce for scanner gun)
  const handleTextChange = (text: string) => {
    // Ignore if currently processing a scan
    if (isProcessingRef.current) {
      return;
    }

    // Ignore empty string changes (caused by clearing input after scan)
    if (text === '' && scannerInput === '') {
      return;
    }

    setScannerInput(text);
    lastInputRef.current = text;

    // Clear previous timer
    if (autoSubmitTimerRef.current) {
      clearTimeout(autoSubmitTimerRef.current);
    }

    // Set new timer for auto-submit (100ms for scanner gun)
    if (text.length > 0) {
      autoSubmitTimerRef.current = setTimeout(() => {
        // Only submit if input hasn't changed
        if (lastInputRef.current === text) {
          handleScan(text);
        }
      }, 100);
    }
  };

  // Complete - save scan records (check quantity limit first)
  const handleComplete = async () => {
    if (!currentOrder || !currentBox || scanItems.length === 0) {
      Alert.alert('提示', '没有扫码记录需要保存');
      return;
    }

    // 检查是否有条码超出货单数量
    const exceededList: { barcode: string; scanned: number; limit: number }[] = [];
    scanItems.forEach(item => {
      const maxQty = orderBarcodes.get(item.barcode) || 0;
      if (maxQty > 0) {
        const count = scanItems.filter(s => s.barcode === item.barcode).length;
        if (count > maxQty) {
          const existing = exceededList.find(e => e.barcode === item.barcode);
          if (!existing) {
            exceededList.push({ barcode: item.barcode, scanned: count, limit: maxQty });
          }
        }
      }
    });

    if (exceededList.length > 0) {
      // 重置超限标记，下次扫码重新计算
      setExceededBarcodes(new Set());
      const detail = exceededList.map(e => `• ${e.barcode}: 已扫${e.scanned}条, 货单${e.limit}条`).join('\n');
      Alert.alert(
        '数量超出',
        `以下条码超出货单数量：\n${detail}\n\n是否确定保存？`,
        [
          {
            text: '取消',
            style: 'cancel',
            onPress: () => {
              // 显式重置超限标记，下次扫码重新弹提示
              setExceededBarcodes(new Set());
              setScannerInput('');
              setTimeout(() => {
                inputRef.current?.focus();
                isProcessingRef.current = false;
              }, 200);
            },
          },
          {
            text: '保存',
            style: 'destructive',
            onPress: () => doSave(),
          },
        ]
      );
      return;
    }

    // 未超限，直接保存
    doSave();
  };

  const doSave = async () => {
    if (!currentOrder || !currentBox || scanItems.length === 0) return;

    setIsSaving(true);
    try {
      // Batch save all scan records in one request
      await apiRequest('/scans/batch', {
        method: 'POST',
        body: JSON.stringify({
          order_id: currentOrder.id,
          order_name: currentOrder.name,
          box_number: currentBox,
          scans: scanItems.map(item => ({
            barcode: item.barcode,
            scanned_by: user?.id,
          })),
        }),
      });

      const savedCount = scanItems.length;
      const orderName = currentOrder.name;
      const boxNumber = currentBox;

      // Reset for next cycle immediately
      setIsLocked(false);
      setCurrentOrder(null);
      setCurrentBox('');
      setOrderBarcodes(new Map());
      setScanItems([]);
      setExceededBarcodes(new Set());
      setWindowCount(0);
      setIsWindowActive(false);
      setScannerInput('');

      Alert.alert(
        '保存成功',
        `货单: ${orderName}\n箱号: ${boxNumber}\n共保存 ${savedCount} 条记录`
      );

      // Keep focus for next scan
      setTimeout(() => inputRef.current?.focus(), 50);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '保存失败';
      Alert.alert('错误', msg);
    } finally {
      setIsSaving(false);
    }
  };

  // Delete single item
  const handleDeleteItem = (id: string) => {
    setScanItems(prev => prev.filter(item => item.id !== id));
  };

  // Clear all records for current box
  const handleClearAll = () => {
    Alert.alert('确认清空', '确定要清空当前箱号的所有扫码记录吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: () => {
          setScanItems([]);
          setExceededBarcodes(new Set());
        },
      },
    ]);
  };

  const openSettings = () => {
    setTempTime(String(timeLimit));
    setTempCount(String(countLimit));
    setShowSettings(true);
  };

  const saveSettings = () => {
    const t = Math.max(0, parseInt(tempTime) || 0);
    const c = Math.max(0, parseInt(tempCount) || 0);
    setTimeLimit(t);
    setCountLimit(c);
    setWindowCount(0);
    setIsWindowActive(false);
    setShowSettings(false);
  };

  return (
    <Screen safeAreaEdges={['left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>点数</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity onPress={toggleSound} style={styles.headerBtn}>
            <FontAwesome6
              name={soundEnabled ? 'volume-high' : 'volume-xmark'}
              size={20}
              color={soundEnabled ? '#1E3A5F' : '#94A3B8'}
            />
          </TouchableOpacity>
          <TouchableOpacity onPress={openSettings} style={styles.headerBtn}>
            <FontAwesome6 name="gear" size={20} color="#1E3A5F" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        {/* Scanner Input Area */}
        <View style={styles.scannerArea}>
          <View style={styles.scannerLabel}>
            <FontAwesome6 name="barcode" size={16} color="#64748B" />
            <Text style={styles.scannerLabelText}>扫码输入（外接扫码枪，自动提交）</Text>
          </View>
          <TextInput
            ref={inputRef}
            style={styles.scannerInput}
            value={scannerInput}
            onChangeText={handleTextChange}
            placeholder="扫描货单条码或条码..."
            placeholderTextColor="#94A3B8"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
          />
        </View>

        {/* Status Card */}
        <View style={styles.statusCard}>
          <View style={styles.statusRow}>
            <View style={[styles.statusDot, { backgroundColor: isLocked ? '#10B981' : '#94A3B8' }]} />
            <Text style={styles.statusText}>
              {isLocked ? `货单: ${currentOrder?.name} | 箱号: ${currentBox}` : '等待扫描货单条码'}
            </Text>
          </View>
          {isLocked && (
            <View style={styles.statusInfo}>
              <Text style={styles.statusInfoText}>
                已扫: {scanItems.length} 条 | 条码库: {orderBarcodes.size} 种
              </Text>
              {(timeLimit > 0 || countLimit > 0) && (
                <Text style={styles.limitInfo}>
                  限速: {timeLimit > 0 ? `${timeLimit}秒` : '无'} / {countLimit > 0 ? `${countLimit}条` : '无'}
                  {isWindowActive && ` | 当前窗口: ${windowCount}/${countLimit || '∞'}`}
                </Text>
              )}
            </View>
          )}
        </View>

        {/* Scan Records List */}
        {scanItems.length > 0 && (
          <View style={styles.recordsSection}>
            <View style={styles.recordsHeader}>
              <Text style={styles.recordsTitle}>扫码记录</Text>
              {isLocked && (
                <TouchableOpacity style={styles.clearBtn} onPress={handleClearAll}>
                  <FontAwesome6 name="trash" size={14} color="#EF4444" />
                  <Text style={styles.clearBtnText}>清空</Text>
                </TouchableOpacity>
              )}
            </View>
            <FlatList
              data={scanItems}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <View style={styles.recordItem}>
                  <View style={styles.recordInfo}>
                    <Text style={styles.recordBarcode}>{item.barcode}</Text>
                    <Text style={styles.recordTime}>
                      {new Date(item.timestamp).toLocaleTimeString()}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.deleteItemBtn}
                    onPress={() => handleDeleteItem(item.id)}
                  >
                    <FontAwesome6 name="xmark" size={14} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              )}
              style={styles.recordsList}
              nestedScrollEnabled
              scrollEnabled={scanItems.length > 5}
            />
          </View>
        )}

        {/* Complete Button */}
        {isLocked && (
          <TouchableOpacity
            style={[styles.completeBtn, isSaving && styles.completeBtnDisabled]}
            onPress={handleComplete}
            disabled={isSaving}
          >
            <FontAwesome6 name="circle-check" size={24} color="#FFF" />
            <Text style={styles.completeBtnText}>
              {isSaving ? '保存中...' : '完成点数'}
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* Settings Modal */}
      <Modal visible={showSettings} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>限速设置</Text>
              <TouchableOpacity onPress={() => setShowSettings(false)}>
                <FontAwesome6 name="xmark" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>
            <View style={styles.modalBody}>
              <Text style={styles.settingLabel}>时间窗口（秒）- 0表示不限制</Text>
              <TextInput
                style={styles.settingInput}
                value={tempTime}
                onChangeText={setTempTime}
                keyboardType="number-pad"
                placeholder="0"
              />
              <Text style={styles.settingLabel}>扫描数上限 - 0表示不限制</Text>
              <TextInput
                style={styles.settingInput}
                value={tempCount}
                onChangeText={setTempCount}
                keyboardType="number-pad"
                placeholder="0"
              />
              <Text style={styles.settingHint}>
                例：时间=3秒，扫描数=2，则3秒内最多添加2条条码
              </Text>
            </View>
            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowSettings(false)}>
                <Text style={styles.modalCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={saveSettings}>
                <Text style={styles.modalSaveText}>保存</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 12,
    backgroundColor: '#F0F2F5',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1E293B',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 12,
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#E8EBF0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 40,
  },
  scannerArea: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#1E3A5F',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  scannerLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  scannerLabelText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  scannerInput: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1E293B',
    backgroundColor: '#F5F7FA',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  statusCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#1E3A5F',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  statusText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
    flex: 1,
  },
  statusInfo: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F0F2F5',
  },
  statusInfoText: {
    fontSize: 13,
    color: '#64748B',
  },
  limitInfo: {
    fontSize: 12,
    color: '#F59E0B',
    marginTop: 4,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 16,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
  },
  clearBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#EF4444',
  },
  recordsSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#1E3A5F',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  recordsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  recordsTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E293B',
  },
  recordsList: {
    maxHeight: 300,
  },
  recordItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F2F5',
  },
  recordInfo: {
    flex: 1,
  },
  recordBarcode: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
  },
  recordTime: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
  },
  deleteItemBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FEF2F2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  completeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#10B981',
    borderRadius: 16,
    paddingVertical: 20,
    marginTop: 8,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  completeBtnDisabled: {
    backgroundColor: '#94A3B8',
  },
  completeBtnText: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1E293B',
  },
  modalBody: {
    marginBottom: 24,
  },
  settingLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 8,
    marginTop: 12,
  },
  settingInput: {
    fontSize: 16,
    backgroundColor: '#F5F7FA',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: '#1E293B',
  },
  settingHint: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 12,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 12,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#F0F2F5',
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#64748B',
  },
  modalSaveBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#1E3A5F',
    alignItems: 'center',
  },
  modalSaveText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
