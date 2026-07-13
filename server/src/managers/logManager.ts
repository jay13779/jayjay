import { getSupabaseClient } from '../storage/database/supabase-client.js';

const client = getSupabaseClient();

export interface LogInfo {
  id: number;
  user_id: number;
  action: string;
  detail: string | null;
  created_at: string;
}

export async function createLog(userId: number, action: string, detail: string | null = null): Promise<void> {
  const { error } = await client
    .from('operation_logs')
    .insert({ user_id: userId, action, detail });
  if (error) throw new Error(`创建日志失败: ${error.message}`);
}

export async function getLogs(limit = 100): Promise<LogInfo[]> {
  const { data, error } = await client
    .from('operation_logs')
    .select('id, user_id, action, detail, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`查询日志失败: ${error.message}`);
  return (data as unknown as LogInfo[]) || [];
}
