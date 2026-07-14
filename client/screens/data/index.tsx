import React, { useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, Alert, StyleSheet, ScrollView,
  Modal, TextInput, FlatList, ActivityIndicator,
} from 'react-native';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/contexts/AuthContext';
import { apiRequest } from '@/utils/api';
import { useFocusEffect } from 'expo-router';
import { FontAwesome6 } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';

interface OrderInfo {
  id: number;
  name: string;
  created_at: string;
}

interface BarcodeStat {
  barcode: string;
  total_count: number;
  import_quantity: number;
  diff: number;
  has_diff: boolean;
}

interface BoxDetail {
  box_number: string;
  count: number;
}

export default function DataScreen() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'import' | 'stats'>('import');
  const [orders, setOrders] = useState<OrderInfo[]>([]);
  const [loading, setLoading] = useState(false);

  // Search states
  const [importSearch, setImportSearch] = useState('');
  const [statsSearch, setStatsSearch] = useState('');

  // Import state
  const [importedData, setImportedData] = useState<{ barcode: string; quantity: number }[]>([]);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [orderName, setOrderName] = useState('');
  const [showConflictModal, setShowConflictModal] = useState(false);

  // Rename state
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameOrder, setRenameOrder] = useState<OrderInfo | null>(null);
  const [newOrderName, setNewOrderName] = useState('');

  // Stats state
  const [selectedOrder, setSelectedOrder] = useState<OrderInfo | null>(null);
  const [stats, setStats] = useState<{
    import_total: number;
    import_quantity_total: number;
    import_barcode_count: number;
    scan_total: number;
    barcode_stats: BarcodeStat[];
  } | null>(null);
  const [showDiffOnly, setShowDiffOnly] = useState(false);
  const [expandedBarcode, setExpandedBarcode] = useState<string | null>(null);
  const [boxDetails, setBoxDetails] = useState<BoxDetail[]>([]);
  const [statsLoading, setStatsLoading] = useState(false);

  useFocusEffect(
    useCallback(() => {
      loadOrders();
    }, [])
  );

  const loadOrders = async () => {
    try {
      const res = await apiRequest<{ success: boolean; orders: OrderInfo[] }>('/orders');
      setOrders(res.orders);
    } catch {
      // ignore
    }
  };

  // Excel Import
  const handlePickExcel = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets?.[0]) return;

      const file = result.assets[0];
      const fileUri = file.uri;

      // Read file using expo-file-system (React Native compatible)
      const base64Data = await (FileSystem as any).readAsStringAsync(fileUri, {
        encoding: (FileSystem as any).EncodingType.Base64,
      });

      // Convert base64 to ArrayBuffer
      const binaryStr = atob(base64Data);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const arrayBuffer = bytes.buffer;

      const workbook = XLSX.read(arrayBuffer, { type: 'array' });

      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as unknown[][];

      // Parse A column (barcode) and B column (quantity)
      const parsed: { barcode: string; quantity: number }[] = [];
      for (let i = 0; i < jsonData.length; i++) {
        const row = jsonData[i];
        if (!row || row.length === 0) continue;
        const barcode = String(row[0] ?? '').trim();
        if (!barcode) continue;
        const quantity = Math.max(1, parseInt(String(row[1] ?? '1')) || 1);
        parsed.push({ barcode, quantity });
      }

      if (parsed.length === 0) {
        Alert.alert('提示', '未从Excel中读取到有效数据');
        return;
      }

      setImportedData(parsed);
      Alert.alert(
        '导入成功',
        `已读取 ${parsed.length} 条条码数据，是否保存？`,
        [
          { text: '取消', style: 'cancel', onPress: () => setImportedData([]) },
          { text: '保存', onPress: () => setShowSaveModal(true) },
        ]
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '导入失败';
      Alert.alert('错误', msg);
    }
  };

  const handleSaveImport = async (overwrite = false) => {
    if (!orderName.trim()) {
      Alert.alert('提示', '请输入货单名称');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; error?: string }>('/orders/import', {
        method: 'POST',
        body: JSON.stringify({
          order_name: orderName.trim(),
          items: importedData,
          created_by: user?.id,
          overwrite,
        }),
      });

      if (res.success) {
        setShowSaveModal(false);
        setShowConflictModal(false);
        setImportedData([]);
        setOrderName('');
        Alert.alert('保存成功', `货单"${orderName.trim()}"已保存 ${importedData.length} 条条码`);
        loadOrders();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('已存在') || msg.includes('409')) {
        setShowSaveModal(false);
        setShowConflictModal(true);
      } else {
        Alert.alert('错误', msg || '保存失败');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleConflictChoice = async (choice: 'overwrite' | 'new' | 'cancel') => {
    setShowConflictModal(false);
    if (choice === 'cancel') return;
    if (choice === 'overwrite') {
      await handleSaveImport(true);
    } else {
      setShowSaveModal(true);
    }
  };

  // Rename order
  const handleRename = async () => {
    if (!renameOrder || !newOrderName.trim()) return;
    try {
      await apiRequest(`/orders/${renameOrder.id}/rename`, {
        method: 'PUT',
        body: JSON.stringify({ name: newOrderName.trim() }),
      });
      Alert.alert('成功', '货单已重命名');
      setShowRenameModal(false);
      setRenameOrder(null);
      setNewOrderName('');
      loadOrders();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '重命名失败';
      Alert.alert('错误', msg);
    }
  };

  // Delete order
  const handleDeleteOrder = (order: OrderInfo) => {
    Alert.alert(
      '确认删除',
      `确定要删除货单"${order.name}"吗？\n此操作将同时删除该货单下的所有条码和扫码记录。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiRequest(`/orders/${order.id}`, { method: 'DELETE' });
              Alert.alert('成功', '货单已删除');
              loadOrders();
              if (selectedOrder?.id === order.id) {
                setSelectedOrder(null);
                setStats(null);
              }
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : '删除失败';
              Alert.alert('错误', msg);
            }
          },
        },
      ]
    );
  };

  // Statistics
  const handleLoadStats = async () => {
    if (!selectedOrder) {
      Alert.alert('提示', '请先选择货单');
      return;
    }
    setStatsLoading(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        import_total: number;
        import_quantity_total: number;
        import_barcode_count: number;
        scan_total: number;
        barcode_stats: BarcodeStat[];
      }>(`/stats/order/${selectedOrder.id}`);
      setStats(res);
      setExpandedBarcode(null);
      setBoxDetails([]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '查询失败';
      Alert.alert('错误', msg);
    } finally {
      setStatsLoading(false);
    }
  };

  const handleExpandBarcode = async (barcode: string) => {
    if (expandedBarcode === barcode) {
      setExpandedBarcode(null);
      setBoxDetails([]);
      return;
    }
    if (!selectedOrder) return;
    try {
      const res = await apiRequest<{ success: boolean; box_details: BoxDetail[] }>(
        `/stats/order/${selectedOrder.id}/barcode/${encodeURIComponent(barcode)}/boxes`
      );
      setBoxDetails(res.box_details);
      setExpandedBarcode(barcode);
    } catch {
      // ignore
    }
  };

  // Filter orders by search
  const filteredImportOrders = orders.filter(o =>
    o.name.toLowerCase().includes(importSearch.toLowerCase())
  );
  const filteredStatsOrders = orders.filter(o =>
    o.name.toLowerCase().includes(statsSearch.toLowerCase())
  );

  const displayStats = stats?.barcode_stats.filter(s => showDiffOnly ? s.has_diff : true) ?? [];

  return (
    <Screen safeAreaEdges={['left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>数据</Text>
      </View>

      {/* Sub Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'import' && styles.tabActive]}
          onPress={() => setActiveTab('import')}
        >
          <Text style={[styles.tabText, activeTab === 'import' && styles.tabTextActive]}>导入</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'stats' && styles.tabActive]}
          onPress={() => setActiveTab('stats')}
        >
          <Text style={[styles.tabText, activeTab === 'stats' && styles.tabTextActive]}>统计</Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'import' ? (
        <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
          {/* Import Section */}
          <View style={styles.importCard}>
            <View style={styles.importIcon}>
              <FontAwesome6 name="file-excel" size={32} color="#10B981" />
            </View>
            <Text style={styles.importTitle}>导入Excel条码数据</Text>
            <Text style={styles.importDesc}>A列为条码，B列为数量</Text>
            <TouchableOpacity style={styles.importBtn} onPress={handlePickExcel}>
              <FontAwesome6 name="upload" size={16} color="#FFF" />
              <Text style={styles.importBtnText}>选择文件</Text>
            </TouchableOpacity>
          </View>

          {importedData.length > 0 && (
            <View style={styles.previewCard}>
              <Text style={styles.previewTitle}>预览 ({importedData.length}条)</Text>
              {importedData.slice(0, 10).map((item, idx) => (
                <View key={idx} style={styles.previewRow}>
                  <Text style={styles.previewBarcode}>{item.barcode}</Text>
                  <Text style={styles.previewQty}>x{item.quantity}</Text>
                </View>
              ))}
              {importedData.length > 10 && (
                <Text style={styles.previewMore}>...还有 {importedData.length - 10} 条</Text>
              )}
            </View>
          )}

          {/* Order List with Search */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>已导入货单</Text>
            <TouchableOpacity onPress={loadOrders} style={styles.refreshBtn}>
              <FontAwesome6 name="arrows-rotate" size={14} color="#1E3A5F" />
            </TouchableOpacity>
          </View>
          <View style={styles.searchBox}>
            <FontAwesome6 name="magnifying-glass" size={14} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="搜索货单名称..."
              placeholderTextColor="#94A3B8"
              value={importSearch}
              onChangeText={setImportSearch}
            />
            {importSearch.length > 0 && (
              <TouchableOpacity onPress={() => setImportSearch('')}>
                <FontAwesome6 name="xmark" size={14} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          {filteredImportOrders.length === 0 ? (
            <View style={styles.emptyCard}>
              <FontAwesome6 name="inbox" size={32} color="#CBD5E1" />
              <Text style={styles.emptyText}>
                {orders.length === 0 ? '暂无货单数据' : '未找到匹配的货单'}
              </Text>
            </View>
          ) : (
            <ScrollView style={styles.orderListScroll} nestedScrollEnabled>
              {filteredImportOrders.map(order => (
                <View key={order.id} style={styles.orderCard}>
                  <View style={styles.orderInfo}>
                    <FontAwesome6 name="box" size={16} color="#1E3A5F" />
                    <Text style={styles.orderName}>{order.name}</Text>
                  </View>
                  <View style={styles.orderActions}>
                    <TouchableOpacity
                      style={styles.orderActionBtn}
                      onPress={() => {
                        setRenameOrder(order);
                        setNewOrderName(order.name);
                        setShowRenameModal(true);
                      }}
                    >
                      <FontAwesome6 name="pen" size={12} color="#1E3A5F" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.orderActionBtn, styles.deleteBtn]}
                      onPress={() => handleDeleteOrder(order)}
                    >
                      <FontAwesome6 name="trash" size={12} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </ScrollView>
      ) : (
        <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
          {/* Stats Section */}
          <View style={styles.statsSelector}>
            <View style={styles.sectionHeader}>
              <Text style={styles.selectorLabel}>选择货单</Text>
              <TouchableOpacity onPress={loadOrders} style={styles.refreshBtn}>
                <FontAwesome6 name="arrows-rotate" size={14} color="#1E3A5F" />
              </TouchableOpacity>
            </View>
            {/* Search Box */}
            <View style={styles.searchBox}>
              <FontAwesome6 name="magnifying-glass" size={14} color="#94A3B8" />
              <TextInput
                style={styles.searchInput}
                placeholder="搜索货单名称..."
                placeholderTextColor="#94A3B8"
                value={statsSearch}
                onChangeText={setStatsSearch}
              />
              {statsSearch.length > 0 && (
                <TouchableOpacity onPress={() => setStatsSearch('')}>
                  <FontAwesome6 name="xmark" size={14} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </View>
            {/* Order Chips */}
            <View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.orderChips}>
                {filteredStatsOrders.map(order => (
                  <TouchableOpacity
                    key={order.id}
                    style={[styles.chip, selectedOrder?.id === order.id && styles.chipActive]}
                    onPress={() => setSelectedOrder(order)}
                  >
                    <Text style={[styles.chipText, selectedOrder?.id === order.id && styles.chipTextActive]}>
                      {order.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
            <TouchableOpacity style={styles.statsBtn} onPress={handleLoadStats}>
              {statsLoading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <>
                  <FontAwesome6 name="chart-bar" size={16} color="#FFF" />
                  <Text style={styles.statsBtnText}>统计</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {stats && (
            <>
              {/* Summary - 3 cards */}
              <View style={styles.summaryRow}>
                <View style={styles.summaryCard}>
                  <Text style={styles.summaryLabel}>导入条码数</Text>
                  <Text style={styles.summaryValue}>{stats.import_barcode_count}</Text>
                </View>
                <View style={styles.summaryCard}>
                  <Text style={styles.summaryLabel}>总数量</Text>
                  <Text style={styles.summaryValue}>{stats.import_quantity_total || stats.import_total}</Text>
                </View>
                <View style={styles.summaryCard}>
                  <Text style={styles.summaryLabel}>扫描总数</Text>
                  <Text style={[styles.summaryValue, {
                    color: stats.scan_total !== (stats.import_quantity_total || stats.import_total) ? '#EF4444' : '#10B981'
                  }]}>
                    {stats.scan_total}
                  </Text>
                </View>
              </View>

              {/* Diff filter toggle */}
              <TouchableOpacity
                style={[styles.diffToggle, showDiffOnly && styles.diffToggleActive]}
                onPress={() => setShowDiffOnly(!showDiffOnly)}
              >
                <FontAwesome6 name="filter" size={14} color={showDiffOnly ? '#FFF' : '#F59E0B'} />
                <Text style={[styles.diffToggleText, showDiffOnly && styles.diffToggleTextActive]}>
                  {showDiffOnly ? '显示全部' : '只显示差异'}
                </Text>
              </TouchableOpacity>

              {/* Barcode Stats Table */}
              <View style={styles.tableHeader}>
                <Text style={[styles.tableHeaderText, { flex: 2.5 }]}>条码</Text>
                <Text style={[styles.tableHeaderText, { flex: 1 }]}>扫码数</Text>
                <Text style={[styles.tableHeaderText, { flex: 1 }]}>导入数</Text>
                <Text style={[styles.tableHeaderText, { flex: 1 }]}>差异</Text>
              </View>
              <FlatList
                data={displayStats}
                keyExtractor={(item) => item.barcode}
                renderItem={({ item }) => (
                  <View style={{ marginBottom: 8 }}>
                    <TouchableOpacity
                      style={[
                        styles.tableRow,
                        item.has_diff ? styles.tableRowDiff : styles.tableRowNormal
                      ]}
                      onPress={() => handleExpandBarcode(item.barcode)}
                    >
                      <Text style={[styles.tableCellText, { flex: 2.5, textAlign: 'left' }, item.has_diff && styles.diffText]}>
                        {item.barcode}
                      </Text>
                      <Text style={[styles.tableCellText, { flex: 1, textAlign: 'center' }, item.has_diff && styles.diffText]}>
                        {item.total_count}
                      </Text>
                      <Text style={[styles.tableCellText, { flex: 1, textAlign: 'center' }]}>
                        {item.import_quantity}
                      </Text>
                      <Text style={[styles.tableCellText, { flex: 1, textAlign: 'center' }, item.has_diff && styles.diffText]}>
                        {item.diff > 0 ? `+${item.diff}` : item.diff}
                      </Text>
                    </TouchableOpacity>
                    {expandedBarcode === item.barcode && boxDetails.length > 0 && (
                      <View style={styles.expandSection}>
                        <View style={styles.expandHeader}>
                          <Text style={styles.expandCell}>箱号</Text>
                          <Text style={styles.expandCell}>数量</Text>
                        </View>
                        {boxDetails.map((box, idx) => (
                          <View key={idx} style={styles.expandRow}>
                            <Text style={styles.expandCell}>{box.box_number}</Text>
                            <Text style={styles.expandCell}>{box.count}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                )}
                style={{ maxHeight: 400 }}
                nestedScrollEnabled
                scrollEnabled={displayStats.length > 5}
              />
            </>
          )}
        </ScrollView>
      )}

      {/* Save Modal */}
      <Modal visible={showSaveModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>保存货单</Text>
            <TextInput
              style={styles.modalInput}
              value={orderName}
              onChangeText={setOrderName}
              placeholder="请输入货单名称"
              placeholderTextColor="#94A3B8"
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowSaveModal(false)}>
                <Text style={styles.modalBtnCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalBtnSave}
                onPress={() => handleSaveImport(false)}
                disabled={loading}
              >
                {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.modalBtnSaveText}>保存</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Conflict Modal */}
      <Modal visible={showConflictModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>货单已存在</Text>
            <Text style={styles.conflictDesc}>货单&ldquo;{orderName}&rdquo;已存在，请选择操作方式：</Text>
            <View style={styles.conflictActions}>
              <TouchableOpacity style={styles.conflictBtn} onPress={() => handleConflictChoice('overwrite')}>
                <FontAwesome6 name="rotate" size={16} color="#EF4444" />
                <Text style={styles.conflictBtnText}>覆盖原有数据</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.conflictBtn} onPress={() => handleConflictChoice('new')}>
                <FontAwesome6 name="plus" size={16} color="#10B981" />
                <Text style={styles.conflictBtnText}>修改名称新建</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.conflictBtn} onPress={() => handleConflictChoice('cancel')}>
                <FontAwesome6 name="xmark" size={16} color="#64748B" />
                <Text style={styles.conflictBtnText}>取消</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Rename Modal */}
      <Modal visible={showRenameModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>重命名货单</Text>
            <TextInput
              style={styles.modalInput}
              value={newOrderName}
              onChangeText={setNewOrderName}
              placeholder="请输入新名称"
              placeholderTextColor="#94A3B8"
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowRenameModal(false)}>
                <Text style={styles.modalBtnCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtnSave} onPress={handleRename}>
                <Text style={styles.modalBtnSaveText}>确认</Text>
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
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 8,
    backgroundColor: '#F0F2F5',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1E293B',
  },
  tabBar: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 8,
    marginBottom: 16,
  },
  tab: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#E8EBF0',
  },
  tabActive: {
    backgroundColor: '#1E3A5F',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748B',
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 40,
  },
  // Import Section
  importCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    marginBottom: 20,
    shadowColor: '#1E3A5F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  importIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#ECFDF5',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  importTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 8,
  },
  importDesc: {
    fontSize: 13,
    color: '#94A3B8',
    marginBottom: 20,
  },
  importBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#10B981',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  importBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  previewCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
  },
  previewTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 12,
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  previewBarcode: {
    fontSize: 14,
    color: '#1E293B',
  },
  previewQty: {
    fontSize: 14,
    color: '#64748B',
  },
  previewMore: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 8,
    textAlign: 'center',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  refreshBtn: {
    padding: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
  },
  orderListScroll: {
    maxHeight: 300,
  },
  // Search Box
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: '#E8EBF0',
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#1E293B',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: '#94A3B8',
    marginTop: 12,
  },
  orderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 8,
    shadowColor: '#1E3A5F',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  orderInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  orderName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
  },
  orderActions: {
    flexDirection: 'row',
    gap: 8,
  },
  orderActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F0F7FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteBtn: {
    backgroundColor: '#FEF2F2',
  },
  // Stats Section
  statsSelector: {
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
  selectorLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 10,
  },
  orderChips: {
    maxHeight: 44,
    marginBottom: 12,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#F0F2F5',
    marginRight: 8,
  },
  chipActive: {
    backgroundColor: '#1E3A5F',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  statsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1E3A5F',
    borderRadius: 12,
    paddingVertical: 12,
  },
  statsBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  // Summary - 3 cards
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    shadowColor: '#1E3A5F',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  summaryLabel: {
    fontSize: 11,
    color: '#94A3B8',
    marginBottom: 6,
  },
  summaryValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#1E293B',
  },
  diffToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 16,
    alignSelf: 'flex-start',
  },
  diffToggleActive: {
    backgroundColor: '#F59E0B',
  },
  diffToggleText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#F59E0B',
  },
  diffToggleTextActive: {
    color: '#FFFFFF',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#1E3A5F',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    gap: 8,
  },
  tableHeaderText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  tableRow: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    gap: 8,
  },
  tableRowNormal: {
    backgroundColor: '#F8FAFC',
  },
  tableRowDiff: {
    backgroundColor: '#FEF2F2',
  },
  tableCellText: {
    fontSize: 14,
    color: '#1E293B',
    fontWeight: '500',
  },
  diffText: {
    color: '#EF4444',
    fontWeight: '600',
  },
  expandSection: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginLeft: 20,
    borderLeftWidth: 2,
    borderLeftColor: '#1E3A5F',
  },
  expandHeader: {
    flexDirection: 'row',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  expandCell: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  expandRow: {
    flexDirection: 'row',
    paddingVertical: 6,
  },
  // Modals
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 16,
    textAlign: 'center',
  },
  modalInput: {
    backgroundColor: '#F5F7FA',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 15,
    color: '#1E293B',
    marginBottom: 20,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
  },
  modalBtnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#F0F2F5',
    alignItems: 'center',
  },
  modalBtnCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#64748B',
  },
  modalBtnSave: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#1E3A5F',
    alignItems: 'center',
  },
  modalBtnSaveText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  conflictDesc: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 20,
  },
  conflictActions: {
    gap: 10,
  },
  conflictBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#F5F7FA',
  },
  conflictBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
  },
});
