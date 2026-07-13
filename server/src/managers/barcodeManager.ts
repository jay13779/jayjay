import { getSupabaseClient } from '../storage/database/supabase-client.js';

const client = getSupabaseClient();

export interface BarcodeInfo {
  id: number;
  order_id: number;
  barcode: string;
  quantity: number;
  created_at: string;
}

// 批量导入条码
export async function importBarcodes(orderId: number, items: { barcode: string; quantity: number }[]): Promise<void> {
  if (items.length === 0) return;
  const rows = items.map(item => ({
    order_id: orderId,
    barcode: item.barcode,
    quantity: item.quantity,
  }));
  const { error } = await client.from('barcodes').insert(rows);
  if (error) throw new Error(`导入条码失败: ${error.message}`);
}

// 覆盖货单的条码数据
export async function overwriteBarcodes(orderId: number, items: { barcode: string; quantity: number }[]): Promise<void> {
  // 先删除旧数据
  const { error: delError } = await client.from('barcodes').delete().eq('order_id', orderId);
  if (delError) throw new Error(`清除旧条码失败: ${delError.message}`);
  // 再插入新数据
  if (items.length > 0) {
    await importBarcodes(orderId, items);
  }
}

// 查询货单下所有条码
export async function getBarcodesByOrderId(orderId: number): Promise<BarcodeInfo[]> {
  const all: BarcodeInfo[] = [];
  let page = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await client
      .from('barcodes')
      .select('id, order_id, barcode, quantity, created_at')
      .eq('order_id', orderId)
      .order('id')
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (error) throw new Error(`查询条码失败: ${error.message}`);
    if (!data?.length) break;
    all.push(...(data as unknown as BarcodeInfo[]));
    if (data.length < pageSize) break;
    page++;
  }
  return all;
}

// 检查条码是否在货单中
export async function checkBarcodeInOrder(orderId: number, barcode: string): Promise<boolean> {
  const { data, error } = await client
    .from('barcodes')
    .select('id')
    .eq('order_id', orderId)
    .eq('barcode', barcode)
    .limit(1);
  if (error) throw new Error(`查询条码失败: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

// 获取货单条码总数（导入时的总条数）
export async function getOrderBarcodeTotal(orderId: number): Promise<number> {
  const { count, error } = await client
    .from('barcodes')
    .select('*', { count: 'exact', head: true })
    .eq('order_id', orderId);
  if (error) throw new Error(`统计条码失败: ${error.message}`);
  return count ?? 0;
}

// 获取货单B列总数量（quantity字段总和）
export async function getOrderQuantityTotal(orderId: number): Promise<number> {
  const { data, error } = await client
    .from('barcodes')
    .select('quantity')
    .eq('order_id', orderId);
  if (error) throw new Error(`统计数量失败: ${error.message}`);
  if (!data || data.length === 0) return 0;
  return (data as unknown as { quantity: number }[]).reduce((sum, item) => sum + item.quantity, 0);
}
