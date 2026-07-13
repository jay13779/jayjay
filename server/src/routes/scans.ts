import { Router } from 'express';
import * as scanManager from '../managers/scanManager.js';

const router = Router();

// POST /api/v1/scans - 创建扫码记录
router.post('/', async (req, res) => {
  try {
    const { order_id, order_name, box_number, barcode, scanned_by } = req.body;
    if (!order_id || !order_name || !box_number || !barcode || !scanned_by) {
      return res.status(400).json({ error: '参数不完整' });
    }
    const record = await scanManager.createScanRecord(order_id, order_name, box_number, barcode, scanned_by);
    res.json({ success: true, record });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '创建失败';
    res.status(500).json({ error: msg });
  }
});

// POST /api/v1/scans/batch - 批量保存扫码记录（完成点数时调用）
router.post('/batch', async (req, res) => {
  try {
    const { order_id, order_name, box_number, scans } = req.body;
    if (!order_id || !order_name || !box_number || !scans || !Array.isArray(scans)) {
      return res.status(400).json({ error: '参数不完整' });
    }
    // Convert scans to records format
    const records = scans.map((scan: { barcode: string; scanned_by: number }) => ({
      order_id,
      order_name,
      box_number,
      barcode: scan.barcode,
      scanned_by: scan.scanned_by,
      scanned_at: new Date().toISOString(),
    }));
    await scanManager.batchCreateScanRecords(records);
    res.json({ success: true, count: records.length });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '保存失败';
    res.status(500).json({ error: msg });
  }
});

// GET /api/v1/scans/order/:orderId - 获取货单扫码记录
router.get('/order/:orderId', async (req, res) => {
  try {
    const orderId = Number(req.params.orderId);
    const records = await scanManager.getScanRecordsByOrder(orderId);
    res.json({ success: true, records });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

// GET /api/v1/scans/order/:orderId/box/:boxNumber - 获取指定箱号扫码记录
router.get('/order/:orderId/box/:boxNumber', async (req, res) => {
  try {
    const orderId = Number(req.params.orderId);
    const { boxNumber } = req.params;
    const records = await scanManager.getScanRecordsByOrderAndBox(orderId, boxNumber);
    res.json({ success: true, records });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

// DELETE /api/v1/scans/:id - 删除单条扫码记录
router.delete('/:id', async (req, res) => {
  try {
    const recordId = Number(req.params.id);
    await scanManager.deleteScanRecord(recordId);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '删除失败';
    res.status(500).json({ error: msg });
  }
});

// POST /api/v1/scans/batch-delete - 批量删除
router.post('/batch-delete', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids)) {
      return res.status(400).json({ error: '参数不完整' });
    }
    await scanManager.batchDeleteScanRecords(ids);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '删除失败';
    res.status(500).json({ error: msg });
  }
});

// DELETE /api/v1/scans/order/:orderId/box/:boxNumber - 清空箱号扫码记录
router.delete('/order/:orderId/box/:boxNumber', async (req, res) => {
  try {
    const orderId = Number(req.params.orderId);
    const { boxNumber } = req.params;
    await scanManager.clearBoxScanRecords(orderId, boxNumber);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '清空失败';
    res.status(500).json({ error: msg });
  }
});

export default router;
