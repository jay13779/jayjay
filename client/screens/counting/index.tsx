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
  const [orderBarcodes, setOrderBarcodes] = useState<Set<string>>(new Set());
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

  // Delete mode
  const [deleteMode, setDeleteMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const inputRef = useRef<TextInput>(null);
  const windowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    const barcode = rawInput.trim();
    if (!barcode) return;

    // If not locked, parse as order-box format
    // Smart matching: try different split points to find matching order
    // e.g. "A123-3-6" could be order="A123-3" box="6" or order="A123" box="3-6"
    if (!isLocked) {
      const dashIndex = barcode.indexOf('-');
      if (dashIndex === -1) {
        Alert.alert('格式错误', '货单条码格式为"货单-箱号"，例如 C302-6');
        setScannerInput('');
        return;
      }

      try {
        const res = await apiRequest<{ success: boolean; orders: OrderInfo[] }>('/orders');
        if (res.orders.length === 0) {
          Alert.alert('未找到货单', '暂无任何货单，请先导入数据');
          setScannerInput('');
          return;
        }

        // Try matching from longest possible order name to shortest
        let matchedOrder: OrderInfo | null = null;
        let matchedBoxNumber = '';

        // Find all dash positions
        const dashPositions: number[] = [];
        for (let i = 0; i < barcode.length; i++) {
          if (barcode[i] === '-') dashPositions.push(i);
        }

        // Try each dash position from right to left (longest order name first)
        for (let i = dashPositions.length - 1; i >= 0; i--) {
          const pos = dashPositions[i];
          const candidateName = barcode.substring(0, pos);
          const candidateBox = barcode.substring(pos + 1);

          const order = res.orders.find(
            (o: OrderInfo) => o.name.toLowerCase() === candidateName.toLowerCase()
          );
          if (order) {
            matchedOrder = order;
            matchedBoxNumber = candidateBox;
            break;
          }
        }

        if (!matchedOrder) {
          const availableNames = res.orders.map((o: OrderInfo) => o.name).join(', ');
          Alert.alert(
            '未找到货单',
            `无法匹配货单，请检查条码是否正确。\n已有货单: ${availableNames}`
          );
          setScannerInput('');
          return;
        }

        const order = matchedOrder;
        const boxNumber = matchedBoxNumber;

        // Load order barcodes
        const barcodeRes = await apiRequest<{ success: boolean; barcodes: { barcode: string }[] }>(
          `/orders/${order.id}/barcodes`
        );
        const barcodeSet = new Set(barcodeRes.barcodes.map((b: { barcode: string }) => b.barcode));

        setCurrentOrder(order);
        setCurrentBox(boxNumber);
        setOrderBarcodes(barcodeSet);
        setIsLocked(true);
        setScanItems([]);
        setScannerInput('');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '网络错误';
        Alert.alert('错误', msg);
        setScannerInput('');
      }
      return;
    }

    // Locked state - validate barcode
    if (!canScan()) {
      setScannerInput('');
      return;
    }

    const exists = orderBarcodes.has(barcode);
    if (exists) {
      // Success
      playSuccessBeep();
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
      playErrorAlarm();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('条码不存在', `条码"${barcode}"不在货单"${currentOrder?.name}"中`);
    }
    setScannerInput('');
  }, [isLocked, orderBarcodes, currentOrder, canScan, recordScan]);

  const handleSubmitEditing = () => {
    handleScan(scannerInput);
  };

  // Complete - save scan records
  const handleComplete = async () => {
    if (!currentOrder || !currentBox || scanItems.length === 0) {
      Alert.alert('提示', '没有扫码记录需要保存');
      return;
    }

    try {
      // Save each scan record
      for (const item of scanItems) {
        await apiRequest('/scans', {
          method: 'POST',
          body: JSON.stringify({
            order_id: currentOrder.id,
            order_name: currentOrder.name,
            box_number: currentBox,
            barcode: item.barcode,
            scanned_by: user?.id,
          }),
        });
      }

      Alert.alert(
        '保存成功',
        `货单: ${currentOrder.name}\n箱号: ${currentBox}\n共保存 ${scanItems.length} 条记录`,
        [{
          text: '确定',
          onPress: () => {
            // Reset for next cycle
            setIsLocked(false);
            setCurrentOrder(null);
            setCurrentBox('');
            setOrderBarcodes(new Set());
            setScanItems([]);
            setWindowCount(0);
            setIsWindowActive(false);
            inputRef.current?.focus();
          },
        }]
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '保存失败';
      Alert.alert('错误', msg);
    }
  };

  // Delete selected items
  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    setScanItems(prev => prev.filter(item => !selectedIds.has(item.id)));
    setSelectedIds(new Set());
    setDeleteMode(false);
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
          setSelectedIds(new Set());
          setDeleteMode(false);
        },
      },
    ]);
  };

  const toggleSelectItem = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
            <Text style={styles.scannerLabelText}>扫码输入（外接扫码枪）</Text>
          </View>
          <TextInput
            ref={inputRef}
            style={styles.scannerInput}
            value={scannerInput}
            onChangeText={setScannerInput}
            onSubmitEditing={handleSubmitEditing}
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

        {/* Action Buttons */}
        {isLocked && (
          <View style={styles.actionRow}>
            <TouchableOpacity style={styles.clearBtn} onPress={handleClearAll}>
              <FontAwesome6 name="trash" size={14} color="#EF4444" />
              <Text style={styles.clearBtnText}>清空</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.deleteBtn, deleteMode && styles.deleteBtnActive]}
              onPress={() => {
                if (deleteMode && selectedIds.size > 0) {
                  handleDeleteSelected();
                } else {
                  setDeleteMode(!deleteMode);
                  setSelectedIds(new Set());
                }
              }}
            >
              <FontAwesome6 name="circle-check" size={14} color={deleteMode ? '#FFF' : '#F59E0B'} />
              <Text style={[styles.deleteBtnText, deleteMode && styles.deleteBtnTextActive]}>
                {deleteMode ? (selectedIds.size > 0 ? `删除(${selectedIds.size})` : '选择后删除') : '删除'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Scan Records List */}
        {scanItems.length > 0 && (
          <View style={styles.recordsSection}>
            <Text style={styles.recordsTitle}>扫码记录</Text>
            <FlatList
              data={scanItems}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.recordItem, selectedIds.has(item.id) && styles.recordItemSelected]}
                  onPress={() => deleteMode && toggleSelectItem(item.id)}
                  disabled={!deleteMode}
                >
                  <Text style={styles.recordBarcode}>{item.barcode}</Text>
                  <Text style={styles.recordTime}>
                    {new Date(item.timestamp).toLocaleTimeString()}
                  </Text>
                </TouchableOpacity>
              )}
              style={styles.recordsList}
            />
          </View>
        )}

        {/* Complete Button */}
        {isLocked && (
          <TouchableOpacity style={styles.completeBtn} onPress={handleComplete}>
            <FontAwesome6 name="circle-check" size={24} color="#FFF" />
            <Text style={styles.completeBtnText}>完成点数</Text>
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
    paddingBottom: 16,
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
    backgroundColor: 'rgba(30,58,95,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: 20,
    paddingBottom: 120,
  },
  scannerArea: {
    marginBottom: 16,
  },
  scannerLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  scannerLabelText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  scannerInput: {
    backgroundColor: '#E8EBF0',
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 16,
    fontSize: 18,
    color: '#1E293B',
    fontWeight: '600',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
  },
  statusCard: {
    backgroundColor: '#F0F2F5',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#D1D9E6',
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 6,
    elevation: 4,
    borderWidth: 0.5,
    borderColor: 'rgba(255,255,255,0.5)',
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
    fontWeight: '700',
    color: '#1E293B',
    flex: 1,
  },
  statusInfo: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.06)',
  },
  statusInfoText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  limitInfo: {
    fontSize: 12,
    color: '#F59E0B',
    fontWeight: '600',
    marginTop: 4,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(239,68,68,0.08)',
  },
  clearBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#EF4444',
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(245,158,11,0.08)',
  },
  deleteBtnActive: {
    backgroundColor: '#F59E0B',
  },
  deleteBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#F59E0B',
  },
  deleteBtnTextActive: {
    color: '#FFF',
  },
  recordsSection: {
    marginBottom: 16,
  },
  recordsTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 12,
  },
  recordsList: {
    maxHeight: 300,
  },
  recordItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F0F2F5',
    borderRadius: 14,
    padding: 14,
    marginBottom: 8,
    shadowColor: '#D1D9E6',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 2,
  },
  recordItemSelected: {
    backgroundColor: 'rgba(245,158,11,0.15)',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
  },
  recordBarcode: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E293B',
  },
  recordTime: {
    fontSize: 12,
    color: '#94A3B8',
  },
  completeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#F59E0B',
    borderRadius: 20,
    paddingVertical: 20,
    marginTop: 8,
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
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
    backgroundColor: '#F0F2F5',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#1E293B',
  },
  modalBody: {
    gap: 12,
    marginBottom: 24,
  },
  settingLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748B',
  },
  settingInput: {
    backgroundColor: '#E8EBF0',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#1E293B',
    fontWeight: '600',
  },
  settingHint: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 4,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 12,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#E8EBF0',
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#64748B',
  },
  modalSaveBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#1E3A5F',
    alignItems: 'center',
  },
  modalSaveText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
