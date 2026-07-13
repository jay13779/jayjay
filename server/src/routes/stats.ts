import { Router } from 'express';
import * as scanManager from '../managers/scanManager.js';
import * as barcodeManager from '../managers/barcodeManager.js';
import * as orderManager from '../managers/orderManager.js';

const router = Router();

// GET /api/v1/stats/order/:orderId - 获取货单统计
router.get('/order/:orderId', async (req, res) => {
  try {
    const orderId = Number(req.params.orderId);

    // 获取货单信息
    const orders = await orderManager.getAllOrders();
    const order = orders.find((o: { id: number }) => o.id === orderId);
    if (!order) return res.status(404).json({ error: '货单不存在' });

    // 导入条码总数（条数）
    const importTotal = await barcodeManager.getOrderBarcodeTotal(orderId);

    // 导入数量总数（B列quantity总和）
    const importQuantityTotal = await barcodeManager.getOrderQuantityTotal(orderId);

    // 扫码总数
    const scanTotal = await scanManager.countScanRecordsByOrder(orderId);

    // 按条码分组统计
    const barcodeStats = await scanManager.getBarcodeStatsByOrder(orderId);

    // 获取导入的条码列表（用于对比差异）
    const importedBarcodes = await barcodeManager.getBarcodesByOrderId(orderId);
    const importBarcodeMap = new Map<string, number>(importedBarcodes.map((b: { barcode: string; quantity: number }) => [b.barcode, b.quantity]));

    // 计算差异
    const statsWithDiff = barcodeStats.map((stat: { barcode: string; total_count: number }) => {
      const importQty = importBarcodeMap.get(stat.barcode) ?? 0;
      const diff = stat.total_count - importQty;
      return {
        ...stat,
        import_quantity: importQty,
        diff,
        has_diff: diff !== 0,
      };
    });

    // 也检查导入有但扫码没有的条码
    const scannedBarcodesSet = new Set(barcodeStats.map((s: { barcode: string }) => s.barcode));
    for (const [barcode, qty] of importBarcodeMap.entries()) {
      if (!scannedBarcodesSet.has(barcode)) {
        statsWithDiff.push({
          barcode,
          total_count: 0,
          import_quantity: qty,
          diff: 0 - qty,
          has_diff: true,
        });
      }
    }

    res.json({
      success: true,
      order,
      import_total: importTotal,
      import_quantity_total: importQuantityTotal,
      import_barcode_count: importedBarcodes.length,
      scan_total: scanTotal,
      barcode_stats: statsWithDiff.sort((a: { barcode: string }, b: { barcode: string }) => a.barcode.localeCompare(b.barcode)),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

// GET /api/v1/stats/order/:orderId/barcode/:barcode/boxes - 获取条码下各箱号明细
router.get('/order/:orderId/barcode/:barcode/boxes', async (req, res) => {
  try {
    const orderId = Number(req.params.orderId);
    const { barcode } = req.params;
    const boxDetails = await scanManager.getBarcodeBoxDetail(orderId, barcode);
    res.json({ success: true, barcode, box_details: boxDetails });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

export default router;
