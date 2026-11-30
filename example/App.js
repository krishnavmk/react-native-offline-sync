import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  FlatList,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  SyncProvider,
  SyncEngine,
  useIsConnected,
  useSyncStatus,
  useSyncQueue,
  useSyncEngine,
  useSyncConflicts,
  syncRegistry,
  setLogger,
  setLogLevel,
} from '@krishnavm/react-native-offline-sync';
import { createMMKV } from 'react-native-mmkv';
import { StatusBar } from 'expo-status-bar';

// ─── Storage ───────────────────────────────────────────────────────────────────
const storage = createMMKV({ id: 'app.records' });

// ─── In-App Logger ─────────────────────────────────────────────────────────────
const logBuffer = [];
const logListeners = new Set();

function addLog(level, message) {
  const entry = {
    id: Date.now().toString() + Math.random().toString(36).slice(2, 5),
    level,
    message: typeof message === 'string' ? message : JSON.stringify(message),
    time: new Date().toLocaleTimeString(),
  };
  logBuffer.unshift(entry);
  if (logBuffer.length > 50) logBuffer.pop();
  logListeners.forEach((fn) => fn([...logBuffer]));
}

setLogger({
  debug: (msg, ...args) => addLog('DEBUG', `${msg} ${args.join(' ')}`),
  info: (msg, ...args) => addLog('INFO', `${msg} ${args.join(' ')}`),
  warn: (msg, ...args) => addLog('WARN', `${msg} ${args.join(' ')}`),
  error: (msg, ...args) => addLog('ERROR', `${msg} ${args.join(' ')}`),
});
setLogLevel('debug'); 

function useLogs() {
  const [logs, setLogs] = useState([...logBuffer]);
  useEffect(() => {
    logListeners.add(setLogs);
    return () => logListeners.delete(setLogs);
  }, []);
  return logs;
}

// ─── Simulated Remote API ──────────────────────────────────────────────────────
export let isAppOffline = false;
const remoteStore = {};

const api = {
  post: async (record) => {
    await new Promise((r) => setTimeout(r, 800));
    if (isAppOffline) throw new Error('Network request failed (Simulated Offline)');
    remoteStore[record.id] = { ...record };
  },
  delete: async (id) => {
    await new Promise((r) => setTimeout(r, 800));
    if (isAppOffline) throw new Error('Network request failed (Simulated Offline)');
    delete remoteStore[id];
  },
  getPaginated: async (since, cursor) => {
    await new Promise((r) => setTimeout(r, 500));
    if (isAppOffline) throw new Error('Network request failed (Simulated Offline)');

    const allRecords = Object.values(remoteStore);
    const startIdx = cursor ? parseInt(cursor, 10) : 0;
    const pageSize = 2;
    const page = allRecords.slice(startIdx, startIdx + pageSize);
    const nextCursor =
      startIdx + pageSize < allRecords.length ? String(startIdx + pageSize) : undefined;

    addLog('INFO', `📄 Pull page: cursor=${cursor || '0'}, got ${page.length} records`);
    return { records: page, nextCursor, serverTimestamp: new Date().toISOString() };
  },
};

// ─── Entity Sync Config ────────────────────────────────────────────────────────
const recordConfig = {
  entityName: 'records',

  getPendingRecords: async () => {
    const saved = storage.getString('app.records');
    const records = saved ? JSON.parse(saved) : [];
    return records.filter((t) => t.sync_status === 'pending');
  },
  getLocalRecord: async (id) => {
    const saved = storage.getString('app.records');
    const records = saved ? JSON.parse(saved) : [];
    return records.find((t) => t.id === id) || null;
  },
  insertLocalRecord: async (data) => {
    const saved = storage.getString('app.records');
    const records = saved ? JSON.parse(saved) : [];
    storage.set('app.records', JSON.stringify([...records, data]));
  },
  updateLocalRecord: async (id, data) => {
    const saved = storage.getString('app.records');
    let records = saved ? JSON.parse(saved) : [];
    records = records.map((t) => (t.id === id ? { ...t, ...data } : t));
    storage.set('app.records', JSON.stringify(records));
  },

  getConflictRecords: async () => {
    const saved = storage.getString('app.records');
    const records = saved ? JSON.parse(saved) : [];
    return records.filter((t) => t.sync_status === 'conflict');
  },

  pushToRemote: async (records) => {
    const success = [];
    const failed = [];

    for (const record of records) {
      try {
        addLog('INFO', `☁️ Pushing "${record.title}"`);
        if (record.isDeleted) {
          await api.delete(record.id);
        } else {
          await api.post(record);
        }
        success.push(record.id);
      } catch (e) {
        addLog('WARN', `☁️ Push failed: ${e.message}`);
        failed.push(record.id);
      }
    }

    return { success, failed };
  },

  pullFromRemote: async (since) => {
    return Object.values(remoteStore);
  },

  pullFromRemotePaginated: async (since, cursor, userId) => {
    return api.getPaginated(since, cursor);
  },

  retryConfig: {
    maxRetries: 3,
    baseDelayMs: 2000,
    maxDelayMs: 10000,
  },
};

// ─── Sync Engine ───────────────────────────────────────────────────────────────
const syncEngine = new SyncEngine([recordConfig]);

// ─── Components ────────────────────────────────────────────────────────────────

function LogPanel() {
  const logs = useLogs();
  const [expanded, setExpanded] = useState(false);

  const levelColors = {
    DEBUG: '#888',
    INFO: '#007AFF',
    WARN: '#F5A623',
    ERROR: '#F44336',
  };

  return (
    <View style={styles.logPanel}>
      <TouchableOpacity
        style={styles.logHeader}
        onPress={() => setExpanded(!expanded)}
      >
        <Text style={styles.logHeaderText}>
          🔌 Sync Logs ({logs.length}) {expanded ? '▼' : '▶'}
        </Text>
      </TouchableOpacity>
      {expanded && (
        <ScrollView style={styles.logScroll} nestedScrollEnabled>
          {logs.map((log) => (
            <View key={log.id} style={styles.logEntry}>
              <Text style={[styles.logLevel, { color: levelColors[log.level] || '#333' }]}>
                [{log.level}]
              </Text>
              <Text style={styles.logTime}>{log.time}</Text>
              <Text style={styles.logMessage} numberOfLines={2}>
                {log.message}
              </Text>
            </View>
          ))}
          {logs.length === 0 && (
            <Text style={styles.logEmpty}>No logs yet.</Text>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function MainApp() {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [type, setType] = useState('milk');
  const [records, setRecords] = useState([]);

  const loadRecords = useCallback(() => {
    const saved = storage.getString('app.records');
    setRecords(saved ? JSON.parse(saved) : []);
  }, []);

  useEffect(() => {
    loadRecords();
    return syncRegistry.registerInvalidator('records', loadRecords);
  }, [loadRecords]);

  const isConnected = useIsConnected();

  useEffect(() => {
    isAppOffline = !isConnected;
  }, [isConnected]);

  const { isSyncing } = useSyncStatus();
  const { queueLength } = useSyncQueue();
  const { triggerSync } = useSyncEngine();

  const handleAddRecord = async () => {
    if (!title || !subtitle) return;
    const now = new Date().toISOString();
    const newRecord = {
      id: Date.now().toString(),
      title,
      subtitle,
      type,
      sync_status: 'pending',
      updatedAt: now,
      fieldTimestamps: {
        title: now,
        subtitle: now,
        type: now,
        updatedAt: now,
      },
    };

    await recordConfig.insertLocalRecord(newRecord);
    loadRecords();
    triggerSync('manual');

    setTitle('');
    setSubtitle('');
    Keyboard.dismiss();
  };

  const handleDeleteRecord = (id) => {
    Alert.alert('Delete Entry', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const now = new Date().toISOString();
          await recordConfig.updateLocalRecord(id, {
            isDeleted: true,
            sync_status: 'pending',
            updatedAt: now,
            fieldTimestamps: { isDeleted: now, updatedAt: now },
          });
          loadRecords();
          triggerSync('manual');
        },
      },
    ]);
  };

  const visibleRecords = records.filter((t) => !t.isDeleted);
  const pendingCount = queueLength || records.filter((t) => t.sync_status === 'pending').length;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="auto" />

      {/* Network Status Banner */}
      <View
        style={[
          styles.banner,
          { backgroundColor: isConnected ? '#388E3C' : '#E53935' },
        ]}
      >
        <Text style={styles.bannerTitle}>
          {isConnected ? (isSyncing ? '🔄 Syncing...' : '✅ Online - Synced') : '📡 Offline'}
        </Text>
        <Text style={styles.bannerSubtitle}>
          {isConnected ? 'All changes are up to date' : "Changes will sync when you're back online"}
        </Text>
      </View>

      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Offline Sync v2</Text>
          <Text style={styles.subtitle}>
            Pending Queue: <Text style={{ color: pendingCount > 0 ? '#E53935' : '#388E3C', fontWeight: 'bold' }}>{pendingCount} items</Text>
          </Text>
        </View>

        {/* Multi-Value Input Form */}
        <View style={styles.formContainer}>
          <View style={styles.typeSelector}>
            <TouchableOpacity 
              style={[styles.typeBtn, type === 'milk' && styles.typeBtnActive]} 
              onPress={() => setType('milk')}
            >
              <Text style={[styles.typeBtnText, type === 'milk' && styles.typeBtnTextActive]}>🥛 Milk</Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={[styles.typeBtn, type === 'cattle' && styles.typeBtnActive]} 
              onPress={() => setType('cattle')}
            >
              <Text style={[styles.typeBtnText, type === 'cattle' && styles.typeBtnTextActive]}>🐄 Cattle</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.input}
            placeholder="Title (e.g., Milk Collection)"
            placeholderTextColor="#999"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={styles.input}
            placeholder="Details (e.g., Today, 06:30 AM • 45.2 L)"
            placeholderTextColor="#999"
            value={subtitle}
            onChangeText={setSubtitle}
            returnKeyType="done"
            onSubmitEditing={handleAddRecord}
          />
          <TouchableOpacity style={styles.addButton} onPress={handleAddRecord}>
            <Text style={styles.addButtonText}>Add Entry</Text>
          </TouchableOpacity>
        </View>

        {/* Records List */}
        <FlatList
          data={visibleRecords}
          keyExtractor={(item) => item.id}
          style={styles.list}
          contentContainerStyle={{ paddingBottom: 20 }}
          renderItem={({ item }) => {
            const isPending = item.sync_status === 'pending';
            return (
              <View
                style={[
                  styles.recordCard,
                  isPending ? styles.pendingCard : styles.syncedCard,
                ]}
              >
                <View style={styles.iconContainer}>
                  <Text style={styles.iconText}>
                    {item.type === 'milk' ? '🥛' : '🐄'}
                  </Text>
                </View>
                
                <View style={styles.recordBody}>
                  <Text style={styles.recordTitle}>{item.title}</Text>
                  <Text style={styles.recordSubtitle}>{item.subtitle}</Text>
                  <Text style={[styles.statusText, isPending ? styles.statusTextPending : styles.statusTextSynced]}>
                    {isPending ? 'Pending upload' : 'Synced'}
                  </Text>
                </View>
                
                <TouchableOpacity onPress={() => handleDeleteRecord(item.id)} style={styles.actionIcon}>
                  <Text style={styles.actionIconText}>
                    {isPending ? '❌' : '✅'}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyText}>No entries yet.</Text>
            </View>
          }
        />

        {/* Sync Log Panel */}
        <LogPanel />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── Root ──────────────────────────────────────────────────────────────────────
export default function App() {
  return (
    <SyncProvider engine={syncEngine} userId="user1">
      <MainApp />
    </SyncProvider>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAFAFA' },
  
  // Banner
  banner: {
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 16,
  },
  bannerTitle: { color: '#fff', fontWeight: 'bold', fontSize: 16, marginBottom: 4 },
  bannerSubtitle: { color: '#fff', fontSize: 12, opacity: 0.9 },
  
  content: { flex: 1, paddingHorizontal: 16 },
  
  // Header
  header: { marginVertical: 20 },
  title: { fontSize: 32, fontWeight: '800', color: '#111827', marginBottom: 4 },
  subtitle: { fontSize: 14, color: '#6B7280', fontWeight: '500' },

  // Form
  formContainer: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
    marginBottom: 24,
  },
  typeSelector: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    padding: 4,
    marginBottom: 12,
  },
  typeBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
  },
  typeBtnActive: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  typeBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  typeBtnTextActive: {
    color: '#111827',
  },
  input: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 15,
    color: '#111827',
    marginBottom: 12,
  },
  addButton: {
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 8,
  },
  addButtonText: { color: '#fff', fontWeight: '700', fontSize: 15 },

  // List
  list: { flex: 1 },
  recordCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  pendingCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#F59E0B',
  },
  syncedCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#10B981',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  iconText: {
    fontSize: 24,
  },
  recordBody: {
    flex: 1,
  },
  recordTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 4,
  },
  recordSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 6,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '500',
  },
  statusTextPending: {
    color: '#EF4444',
  },
  statusTextSynced: {
    color: '#10B981',
  },
  actionIcon: {
    padding: 8,
  },
  actionIconText: {
    fontSize: 18,
  },
  emptyState: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 15, color: '#9CA3AF' },

  // Log panel
  logPanel: {
    marginTop: 8,
    backgroundColor: '#1F2937',
    borderRadius: 12,
    overflow: 'hidden',
    maxHeight: 200,
  },
  logHeader: {
    padding: 12,
    backgroundColor: '#111827',
  },
  logHeaderText: { color: '#E5E7EB', fontWeight: '600', fontSize: 13 },
  logScroll: { paddingHorizontal: 12, paddingBottom: 12 },
  logEntry: {
    flexDirection: 'row',
    paddingVertical: 4,
  },
  logLevel: {
    fontSize: 10,
    fontWeight: '700',
    width: 50,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  logTime: {
    fontSize: 10,
    color: '#9CA3AF',
    width: 70,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  logMessage: {
    fontSize: 10,
    color: '#D1D5DB',
    flex: 1,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  logEmpty: { color: '#9CA3AF', fontSize: 11, padding: 8 },
});
