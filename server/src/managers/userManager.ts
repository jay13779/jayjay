import { getSupabaseClient } from '../storage/database/supabase-client.js';

const client = getSupabaseClient();

export interface UserInfo {
  id: number;
  username: string;
  role: string;
  created_at: string;
}

// 注册
export async function register(username: string, password: string): Promise<UserInfo> {
  const { data, error } = await client
    .from('users')
    .insert({ username, password, role: 'user' })
    .select('id, username, role, created_at')
    .single();
  if (error) throw new Error(`注册失败: ${error.message}`);
  return data as unknown as UserInfo;
}

// 登录
export async function login(username: string, password: string): Promise<UserInfo | null> {
  const { data, error } = await client
    .from('users')
    .select('id, username, role, created_at')
    .eq('username', username)
    .eq('password', password)
    .maybeSingle();
  if (error) throw new Error(`登录查询失败: ${error.message}`);
  return (data as unknown as UserInfo) || null;
}

// 获取所有用户
export async function getAllUsers(): Promise<UserInfo[]> {
  const { data, error } = await client
    .from('users')
    .select('id, username, role, created_at')
    .order('created_at', { ascending: false });
  if (error) throw new Error(`查询用户失败: ${error.message}`);
  return (data as unknown as UserInfo[]) || [];
}

// 删除用户（先删除关联数据）
export async function deleteUser(userId: number): Promise<void> {
  // 1. 删除用户的操作日志
  await client.from('operation_logs').delete().eq('user_id', userId);

  // 2. 删除用户创建的货单下的扫码记录
  const { data: orders } = await client
    .from('shipment_orders')
    .select('id')
    .eq('created_by', userId);
  if (orders && orders.length > 0) {
    const orderIds = orders.map((o: { id: number }) => o.id);
    await client.from('scan_records').delete().in('order_id', orderIds);
    await client.from('barcodes').delete().in('order_id', orderIds);
  }

  // 3. 删除用户的货单
  await client.from('shipment_orders').delete().eq('created_by', userId);

  // 4. 删除用户本身
  const { error } = await client.from('users').delete().eq('id', userId);
  if (error) throw new Error(`删除用户失败: ${error.message}`);
}

// 修改密码
export async function changePassword(userId: number, newPassword: string): Promise<void> {
  const { error } = await client.from('users').update({ password: newPassword }).eq('id', userId);
  if (error) throw new Error(`修改密码失败: ${error.message}`);
}

// 提升/降级角色
export async function updateRole(userId: number, role: string): Promise<void> {
  const { error } = await client.from('users').update({ role }).eq('id', userId);
  if (error) throw new Error(`修改角色失败: ${error.message}`);
}
