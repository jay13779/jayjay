import { getSupabaseClient } from '../storage/database/supabase-client.js';

const client = getSupabaseClient();

export interface ScanRecordInfo {
  id: number;
  order_id: number;
  order_name: string;
  box_number: string;
  barcode: string;
  scanned_by: number;
  scanned_at: string;
  synced: string;
}

// 创建扫码记录
export async function createScanRecord(
  orderId: number,
  orderName: string,
  boxNumber: string,
  barcode: string,
  scannedBy: number
): Promise<ScanRecordInfo> {
  const { data, error } = await client
    .from('scan_records')
    .insert({ order_id: orderId, order_name: orderName, box_number: boxNumber, barcode, scanned_by: scannedBy })
    .select()
    .single();
  if (error) throw new Error(`创建扫码记录失败: ${error.message}`);
  return data as unknown as ScanRecordInfo;
}

// 批量创建扫码记录（离线同步）
export async function batchCreateScanRecords(
  records: { order_id: number; order_name: string; box_number: string; barcode: string; scanned_by: number; scanned_at: string }[]
): Promise<void> {
  if (records.length === 0) return;
  const { error } = await client.from('scan_records').insert(records);
  if (error) throw new Error(`批量同步扫码记录失败: ${error.message}`);
}

// 查询指定货单+箱号的扫码记录
export async function getScanRecordsByOrderAndBox(orderId: number, boxNumber: string): Promise<ScanRecordInfo[]> {
  const all: ScanRecordInfo[] = [];
  let page = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await client
      .from('scan_records')
      .select('id, order_id, order_name, box_number, barcode, scanned_by, scanned_at, synced')
      .eq('order_id', orderId)
      .eq('box_number', boxNumber)
      .order('scanned_at', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (error) throw new Error(`查询扫码记录失败: ${error.message}`);
    if (!data?.length) break;
    all.push(...(data as unknown as ScanRecordInfo[]));
    if (data.length < pageSize) break;
    page++;
  }
  return all;
}

// 查询指定货单的所有扫码记录
export async function getScanRecordsByOrder(orderId: number): Promise<ScanRecordInfo[]> {
  const all: ScanRecordInfo[] = [];
  let page = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await client
      .from('scan_records')
      .select('id, order_id, order_name, box_number, barcode, scanned_by, scanned_at, synced')
      .eq('order_id', orderId)
      .order('scanned_at', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (error) throw new Error(`查询扫码记录失败: ${error.message}`);
    if (!data?.length) break;
    all.push(...(data as unknown as ScanRecordInfo[]));
    if (data.length < pageSize) break;
    page++;
  }
  return all;
}

// 删除扫码记录
export async function deleteScanRecord(recordId: number): Promise<void> {
  const { error } = await client.from('scan_records').delete().eq('id', recordId);
  if (error) throw new Error(`删除扫码记录失败: ${error.message}`);
}

// 批量删除扫码记录
export async function batchDeleteScanRecords(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await client.from('scan_records').delete().in('id', ids);
  if (error) throw new Error(`批量删除扫码记录失败: ${error.message}`);
}

// 清空指定货单+箱号的扫码记录
export async function clearBoxScanRecords(orderId: number, boxNumber: string): Promise<void> {
  const { error } = await client
    .from('scan_records')
    .delete()
    .eq('order_id', orderId)
    .eq('box_number', boxNumber);
  if (error) throw new Error(`清空扫码记录失败: ${error.message}`);
}

// 统计货单下扫码总数
export async function countScanRecordsByOrder(orderId: number): Promise<number> {
  const { count, error } = await client
    .from('scan_records')
    .select('*', { count: 'exact', head: true })
    .eq('order_id', orderId);
  if (error) throw new Error(`统计扫码记录失败: ${error.message}`);
  return count ?? 0;
}

// 按条码分组统计
export interface BarcodeStat {
  barcode: string;
  total_count: number;
}

export async function getBarcodeStatsByOrder(orderId: number): Promise<BarcodeStat[]> {
  const records = await getScanRecordsByOrder(orderId);
  const map = new Map<string, number>();
  for (const r of records) {
    map.set(r.barcode, (map.get(r.barcode) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([barcode, total_count]) => ({ barcode, total_count }))
    .sort((a, b) => a.barcode.localeCompare(b.barcode));
}

// 按条码+箱号分组统计
export interface BoxBarcodeStat {
  box_number: string;
  count: number;
}

export async function getBarcodeBoxDetail(orderId: number, barcode: string): Promise<BoxBarcodeStat[]> {
  const records = await getScanRecordsByOrder(orderId);
  const filtered = records.filter(r => r.barcode === barcode);
  const map = new Map<string, number>();
  for (const r of filtered) {
    map.set(r.box_number, (map.get(r.box_number) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([box_number, count]) => ({ box_number, count }))
    .sort((a, b) => Number(a.box_number) - Number(b.box_number));
}
