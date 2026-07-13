import { Router } from 'express';
import * as userManager from '../managers/userManager.js';
import * as logManager from '../managers/logManager.js';

const router = Router();

// POST /api/v1/auth/register - 注册
router.post('/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: '用户名和密码不能为空' });
    }
    const user = await userManager.register(username, password);
    await logManager.createLog(user.id, 'register', `新用户注册: ${username}`);
    res.json({ success: true, user });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '注册失败';
    if (msg.includes('unique') || msg.includes('duplicate')) {
      return res.status(409).json({ error: '用户名已存在' });
    }
    res.status(500).json({ error: msg });
  }
});

// POST /api/v1/auth/login - 登录
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: '用户名和密码不能为空' });
    }
    const user = await userManager.login(username, password);
    if (!user) {
      return res.status(401).json({ error: '用户名或密码错误' });
    }
    await logManager.createLog(user.id, 'login', `用户登录: ${username}`);
    res.json({ success: true, user });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '登录失败';
    res.status(500).json({ error: msg });
  }
});

// GET /api/v1/auth/users - 获取所有用户（管理员）
router.get('/users', async (req, res) => {
  try {
    const users = await userManager.getAllUsers();
    res.json({ success: true, users });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '查询失败';
    res.status(500).json({ error: msg });
  }
});

// DELETE /api/v1/auth/users/:id - 删除用户（管理员）
router.delete('/users/:id', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    await userManager.deleteUser(userId);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '删除失败';
    res.status(500).json({ error: msg });
  }
});

// PUT /api/v1/auth/users/:id/password - 修改密码
router.put('/users/:id/password', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { password } = req.body;
    if (!password) return res.status(400).json({ error: '密码不能为空' });
    await userManager.changePassword(userId, password);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '修改失败';
    res.status(500).json({ error: msg });
  }
});

// PUT /api/v1/auth/users/:id/role - 修改角色
router.put('/users/:id/role', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { role } = req.body;
    if (!['admin', 'user'].includes(role)) {
      return res.status(400).json({ error: '无效角色' });
    }
    await userManager.updateRole(userId, role);
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '修改失败';
    res.status(500).json({ error: msg });
  }
});

export default router;
