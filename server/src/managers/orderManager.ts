import { getSupabaseClient } from '../storage/database/supabase-client.js';

const client = getSupabaseClient();

export interface OrderInfo {
  id: number;
  name: string;
  created_by: number;
  created_at: string;
  updated_at: string | null;
}

// 创建货单
export async function createOrder(name: string, createdBy: number): Promise<OrderInfo> {
  const { data, error } = await client
    .from('shipment_orders')
    .insert({ name, created_by: createdBy })
    .select()
    .single();
  if (error) throw new Error(`创建货单失败: ${error.message}`);
  return data as unknown as OrderInfo;
}

// 获取所有货单
export async function getAllOrders(): Promise<OrderInfo[]> {
  const { data, error } = await client
    .from('shipment_orders')
    .select('id, name, created_by, created_at, updated_at')
    .order('created_at', { ascending: false });
  if (error) throw new Error(`查询货单失败: ${error.message}`);
  return (data as unknown as OrderInfo[]) || [];
}

// 按名称查货单
export async function getOrderByname(name: string): Promise<OrderInfo | null> {
  const { data, error } = await client
    .from('shipment_orders')
    .select('id, name, created_by, created_at, updated_at')
    .eq('name', name)
    .maybeSingle();
  if (error) throw new Error(`查询货单失败: ${error.message}`);
  return (data as unknown as OrderInfo) || null;
}

// 重命名货单
export async function renameOrder(orderId: number, newName: string): Promise<void> {
  const { error } = await client
    .from('shipment_orders')
    .update({ name: newName, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  if (error) throw new Error(`重命名货单失败: ${error.message}`);
}

// 删除货单
export async function deleteOrder(orderId: number): Promise<void> {
  const { error } = await client.from('shipment_orders').delete().eq('id', orderId);
  if (error) throw new Error(`删除货单失败: ${error.message}`);
}
