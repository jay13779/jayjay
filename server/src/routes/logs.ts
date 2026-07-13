import { Router } from 'express';
import * as logManager from '../managers/logManager.js';

const router = Router();

// GET /api/v1/logs - 获取操作日志
router.get('/', async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 100;
    const logs = await logManager.getLogs(limit);
    res.json({ success: true, logs });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

export default router;
