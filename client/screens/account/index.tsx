import React, { useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, Alert, StyleSheet, ScrollView,
  Modal, TextInput,
} from 'react-native';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/contexts/AuthContext';
import { apiRequest } from '@/utils/api';
import { useFocusEffect } from 'expo-router';
import { FontAwesome6 } from '@expo/vector-icons';

interface UserInfo {
  id: number;
  username: string;
  role: string;
  created_at: string;
}

export default function AccountScreen() {
  const { user, logout } = useAuth();
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('123456');
  const [newRole, setNewRole] = useState<'user' | 'admin'>('user');
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [editUser, setEditUser] = useState<UserInfo | null>(null);
  const [editPassword, setEditPassword] = useState('');

  const isAdmin = user?.role === 'admin';

  const loadUsers = async () => {
    try {
      const res = await apiRequest<{ success: boolean; users: UserInfo[] }>('/auth/users');
      setUsers(res.users);
    } catch {
      // ignore
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (isAdmin) loadUsers();
    }, [isAdmin])
  );

  const handleAddUser = async () => {
    if (!newUsername.trim()) {
      Alert.alert('提示', '请输入用户名');
      return;
    }
    try {
      await apiRequest('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username: newUsername.trim(), password: newPassword.trim() || '123456' }),
      });
      if (newRole === 'admin') {
        // After register, update role (need to get user id first)
        const res = await apiRequest<{ success: boolean; users: UserInfo[] }>('/auth/users');
        const newUser = res.users.find(u => u.username === newUsername.trim());
        if (newUser) {
          await apiRequest(`/auth/users/${newUser.id}/role`, {
            method: 'PUT',
            body: JSON.stringify({ role: 'admin' }),
          });
        }
      }
      setShowAddModal(false);
      setNewUsername('');
      setNewPassword('123456');
      setNewRole('user');
      Alert.alert('成功', '账号创建成功');
      loadUsers();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '创建失败';
      Alert.alert('错误', msg);
    }
  };

  const handleDeleteUser = (target: UserInfo) => {
    if (target.id === user?.id) {
      Alert.alert('提示', '不能删除当前登录账号');
      return;
    }
    Alert.alert('确认删除', `确定要删除账号"${target.username}"吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiRequest(`/auth/users/${target.id}`, { method: 'DELETE' });
            Alert.alert('成功', '账号已删除');
            loadUsers();
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : '删除失败';
            Alert.alert('错误', msg);
          }
        },
      },
    ]);
  };

  const handleChangePassword = async () => {
    if (!editUser || !editPassword.trim()) return;
    try {
      await apiRequest(`/auth/users/${editUser.id}/password`, {
        method: 'PUT',
        body: JSON.stringify({ password: editPassword.trim() }),
      });
      setShowPasswordModal(false);
      setEditPassword('');
      setEditUser(null);
      Alert.alert('成功', '密码已修改');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '修改失败';
      Alert.alert('错误', msg);
    }
  };

  const handleToggleRole = async (target: UserInfo) => {
    if (target.id === user?.id) {
      Alert.alert('提示', '不能修改当前登录账号的角色');
      return;
    }
    const newRoleVal = target.role === 'admin' ? 'user' : 'admin';
    try {
      await apiRequest(`/auth/users/${target.id}/role`, {
        method: 'PUT',
        body: JSON.stringify({ role: newRoleVal }),
      });
      loadUsers();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '修改失败';
      Alert.alert('错误', msg);
    }
  };

  return (
    <Screen safeAreaEdges={['left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>账号</Text>
        <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
          <FontAwesome6 name="right-from-bracket" size={18} color="#EF4444" />
          <Text style={styles.logoutText}>退出</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        {/* Current User Card */}
        <View style={styles.currentUserCard}>
          <View style={styles.avatarContainer}>
            <FontAwesome6 name="circle-user" size={40} color="#1E3A5F" />
          </View>
          <View style={styles.currentUserInfo}>
            <Text style={styles.currentUsername}>{user?.username}</Text>
            <View style={[styles.roleTag, user?.role === 'admin' && styles.roleTagAdmin]}>
              <Text style={[styles.roleTagText, user?.role === 'admin' && styles.roleTagTextAdmin]}>
                {user?.role === 'admin' ? '管理员' : '普通用户'}
              </Text>
            </View>
          </View>
        </View>

        {/* User List (Admin only) */}
        {isAdmin ? (
          <>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>所有账号 ({users.length})</Text>
              <TouchableOpacity style={styles.addBtn} onPress={() => setShowAddModal(true)}>
                <FontAwesome6 name="plus" size={14} color="#FFF" />
                <Text style={styles.addBtnText}>新增</Text>
              </TouchableOpacity>
            </View>

            {users.map(u => (
              <View key={u.id} style={styles.userCard}>
                <View style={styles.userCardLeft}>
                  <View style={[styles.roleTag, u.role === 'admin' && styles.roleTagAdmin]}>
                    <Text style={[styles.roleTagText, u.role === 'admin' && styles.roleTagTextAdmin]}>
                      {u.role === 'admin' ? '管理员' : '用户'}
                    </Text>
                  </View>
                  <Text style={styles.userCardName}>{u.username}</Text>
                </View>
                <View style={styles.userCardActions}>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => {
                      setEditUser(u);
                      setEditPassword('');
                      setShowPasswordModal(true);
                    }}
                  >
                    <FontAwesome6 name="key" size={14} color="#F59E0B" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => handleToggleRole(u)}
                  >
                    <FontAwesome6 name="shield" size={14} color="#1E3A5F" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => handleDeleteUser(u)}
                  >
                    <FontAwesome6 name="trash" size={14} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </>
        ) : (
          <View style={styles.noPermission}>
            <FontAwesome6 name="lock" size={32} color="#CBD5E1" />
            <Text style={styles.noPermissionText}>仅管理员可查看账号列表</Text>
          </View>
        )}
      </ScrollView>

      {/* Add User Modal */}
      <Modal visible={showAddModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>新增账号</Text>
            <TextInput
              style={styles.modalInput}
              value={newUsername}
              onChangeText={setNewUsername}
              placeholder="用户名"
              placeholderTextColor="#94A3B8"
              autoFocus
            />
            <TextInput
              style={styles.modalInput}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="密码（默认123456）"
              placeholderTextColor="#94A3B8"
            />
            <View style={styles.roleSelector}>
              <TouchableOpacity
                style={[styles.roleOption, newRole === 'user' && styles.roleOptionActive]}
                onPress={() => setNewRole('user')}
              >
                <Text style={[styles.roleOptionText, newRole === 'user' && styles.roleOptionTextActive]}>普通用户</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.roleOption, newRole === 'admin' && styles.roleOptionActive]}
                onPress={() => setNewRole('admin')}
              >
                <Text style={[styles.roleOptionText, newRole === 'admin' && styles.roleOptionTextActive]}>管理员</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowAddModal(false)}>
                <Text style={styles.modalBtnCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtnSave} onPress={handleAddUser}>
                <Text style={styles.modalBtnSaveText}>创建</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Change Password Modal */}
      <Modal visible={showPasswordModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>修改密码</Text>
            <Text style={styles.modalDesc}>修改 {editUser?.username} 的密码</Text>
            <TextInput
              style={styles.modalInput}
              value={editPassword}
              onChangeText={setEditPassword}
              placeholder="输入新密码"
              placeholderTextColor="#94A3B8"
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowPasswordModal(false)}>
                <Text style={styles.modalBtnCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtnSave} onPress={handleChangePassword}>
                <Text style={styles.modalBtnSaveText}>确认修改</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 16,
    backgroundColor: '#F0F2F5',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1E293B',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(239,68,68,0.08)',
  },
  logoutText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#EF4444',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: 20,
    paddingBottom: 120,
  },
  currentUserCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: '#F0F2F5',
    borderRadius: 20,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#D1D9E6',
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 6,
    elevation: 4,
  },
  avatarContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(30,58,95,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  currentUserInfo: {
    flex: 1,
  },
  currentUsername: {
    fontSize: 20,
    fontWeight: '800',
    color: '#1E293B',
    marginBottom: 6,
  },
  roleTag: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(30,58,95,0.08)',
    alignSelf: 'flex-start',
  },
  roleTagAdmin: {
    backgroundColor: 'rgba(245,158,11,0.12)',
  },
  roleTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E3A5F',
  },
  roleTagTextAdmin: {
    color: '#F59E0B',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1E3A5F',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  addBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  userCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F0F2F5',
    borderRadius: 16,
    padding: 16,
    marginBottom: 8,
    shadowColor: '#D1D9E6',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 2,
  },
  userCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  userCardName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E293B',
  },
  userCardActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#E8EBF0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  noPermission: {
    alignItems: 'center',
    padding: 40,
    gap: 12,
  },
  noPermissionText: {
    fontSize: 14,
    color: '#94A3B8',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  modalContent: {
    backgroundColor: '#F0F2F5',
    borderRadius: 24,
    padding: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#1E293B',
    marginBottom: 16,
    textAlign: 'center',
  },
  modalDesc: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 16,
  },
  modalInput: {
    backgroundColor: '#E8EBF0',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#1E293B',
    marginBottom: 12,
  },
  roleSelector: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  roleOption: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#E8EBF0',
    alignItems: 'center',
  },
  roleOptionActive: {
    backgroundColor: '#1E3A5F',
  },
  roleOptionText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748B',
  },
  roleOptionTextActive: {
    color: '#FFFFFF',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
  },
  modalBtnCancel: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#E8EBF0',
    alignItems: 'center',
  },
  modalBtnCancelText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#64748B',
  },
  modalBtnSave: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#1E3A5F',
    alignItems: 'center',
  },
  modalBtnSaveText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
