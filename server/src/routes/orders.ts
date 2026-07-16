import { Router } from 'express';
import * as orderManager from '../managers/orderManager.js';
import * as barcodeManager from '../managers/barcodeManager.js';
import * as logManager from '../managers/logManager.js';

const router = Router();

// GET /api/v1/orders - 获取所有货单
router.get('/', async (req, res) => {
  try {
    const orders = await orderManager.getAllOrders();
    res.json({ success: true, orders });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

// POST /api/v1/orders - 创建货单
router.post('/', async (req, res) => {
  try {
    const { name, created_by } = req.body;
    if (!name || !created_by) {
      return res.status(400).json({ error: '货单名称和创建人不能为空' });
    }
    const order = await orderManager.createOrder(name, created_by);
    await logManager.createLog(created_by, 'create_order', `创建货单: ${name}`);
    res.json({ success: true, order });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '创建失败';
    res.status(500).json({ error: msg });
  }
});

// POST /api/v1/orders/import - 导入条码到货单
router.post('/import', async (req, res) => {
  try {
    const { order_name, items, created_by, overwrite } = req.body;
    // items: [{ barcode: string, quantity: number }]
    if (!order_name || !Array.isArray(items)) {
      return res.status(400).json({ error: '参数不完整' });
    }

    // 校验货单名称长度
    if (order_name.trim().length > 100) {
      return res.status(400).json({ error: '货单名称不能超过100个字符' });
    }

    // 校验条码数据
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.barcode || typeof item.barcode !== 'string') {
        return res.status(400).json({ error: `第${i + 1}条条码数据无效` });
      }
      if (item.barcode.trim().length > 200) {
        return res.status(400).json({ error: `第${i + 1}条条码超过200字符限制，当前长度: ${item.barcode.length}` });
      }
      if (typeof item.quantity !== 'number' || item.quantity < 1) {
        return res.status(400).json({ error: `第${i + 1}条数量必须为正整数` });
      }
    }

    let order = await orderManager.getOrderByname(order_name);

    if (order && overwrite) {
      // 覆盖模式
      await barcodeManager.overwriteBarcodes(order.id, items);
      await logManager.createLog(created_by, 'import_overwrite', `覆盖导入货单: ${order_name}, 条码数: ${items.length}`);
      return res.json({ success: true, order, mode: 'overwrite' });
    } else if (order && !overwrite) {
      return res.status(409).json({ error: '货单已存在', order });
    }

    // 新建货单
    order = await orderManager.createOrder(order_name, created_by);
    await barcodeManager.importBarcodes(order.id, items);
    await logManager.createLog(created_by, 'import_new', `新建货单: ${order_name}, 条码数: ${items.length}`);
    res.json({ success: true, order, mode: 'new' });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '导入失败';
    // 细化常见数据库错误
    if (msg.includes('value too long')) {
      return res.status(400).json({ error: '条码数据超长，请检查是否有超过200字符的条码' });
    }
    if (msg.includes('foreign key constraint')) {
      return res.status(400).json({ error: '用户ID无效，请重新登录后重试' });
    }
    res.status(500).json({ error: msg });
  }
});

// GET /api/v1/orders/:id - 获取货单详情
router.get('/:id', async (req, res) => {
  try {
    const orderId = Number(req.params.id);
    const orders = await orderManager.getAllOrders();
    const order = orders.find((o: { id: number }) => o.id === orderId);
    if (!order) return res.status(404).json({ error: '货单不存在' });

    const barcodes = await barcodeManager.getBarcodesByOrderId(orderId);
    res.json({ success: true, order, barcodes });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

// GET /api/v1/orders/:id/barcodes - 获取货单下所有条码
router.get('/:id/barcodes', async (req, res) => {
  try {
    const orderId = Number(req.params.id);
    const barcodes = await barcodeManager.getBarcodesByOrderId(orderId);
    res.json({ success: true, barcodes });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

// PUT /api/v1/orders/:id/rename - 重命名货单
router.put('/:id/rename', async (req, res) => {
  try {
    const orderId = Number(req.params.id);
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: '新名称不能为空' });
    await orderManager.renameOrder(orderId, name);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '重命名失败';
    res.status(500).json({ error: msg });
  }
});

// DELETE /api/v1/orders/:id - 删除货单
router.delete('/:id', async (req, res) => {
  try {
    const orderId = Number(req.params.id);
    await orderManager.deleteOrder(orderId);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '删除失败';
    res.status(500).json({ error: msg });
  }
});

// GET /api/v1/orders/:id/barcodes - 获取货单下所有条码
router.get('/:id/barcodes', async (req, res) => {
  try {
    const orderId = Number(req.params.id);
    const barcodes = await barcodeManager.getBarcodesByOrderId(orderId);
    res.json({ success: true, barcodes });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

// POST /api/v1/orders/:id/check-barcode - 检查条码是否在货单中
router.post('/:id/check-barcode', async (req, res) => {
  try {
    const orderId = Number(req.params.id);
    const { barcode } = req.body;
    if (!barcode) return res.status(400).json({ error: '条码不能为空' });
    const exists = await barcodeManager.checkBarcodeInOrder(orderId, barcode);
    res.json({ success: true, exists });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

export default router;
