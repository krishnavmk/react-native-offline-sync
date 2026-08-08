import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, FlatList, Alert, KeyboardAvoidingView, Platform, Keyboard } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SyncProvider, SyncEngine, useIsConnected, useSyncStatus, useSyncEngine } from '@krishnavm/react-native-offline-sync';
import { createMMKV } from 'react-native-mmkv';
import { StatusBar } from 'expo-status-bar';

const storage = createMMKV({ id: 'app.todos' });

// Simulated Remote API
export let isAppOffline = false;
const api = {
  todos: {},
  post: async (todo) => {
    await new Promise(r => setTimeout(r, 800)); // Network delay
    if (isAppOffline) throw new Error("Network request failed (Simulated Offline)");
    api.todos[todo.id] = todo;
  },
  delete: async (id) => {
    await new Promise(r => setTimeout(r, 800));
    if (isAppOffline) throw new Error("Network request failed (Simulated Offline)");
    delete api.todos[id];
  },
  get: async () => {
    await new Promise(r => setTimeout(r, 500));
    if (isAppOffline) throw new Error("Network request failed (Simulated Offline)");
    return Object.values(api.todos);
  }
};

// 1. Define EntitySyncConfig for Todos
const todoConfig = {
  entityName: 'todos',
  
  getPendingRecords: async () => {
    const saved = storage.getString('app.todos');
    const todos = saved ? JSON.parse(saved) : [];
    return todos.filter((t) => t.sync_status === 'pending');
  },
  getLocalRecord: async (id) => {
    const saved = storage.getString('app.todos');
    const todos = saved ? JSON.parse(saved) : [];
    return todos.find((t) => t.id === id) || null;
  },
  insertLocalRecord: async (data) => {
    const saved = storage.getString('app.todos');
    const todos = saved ? JSON.parse(saved) : [];
    storage.set('app.todos', JSON.stringify([...todos, data]));
  },
  updateLocalRecord: async (id, data) => {
    const saved = storage.getString('app.todos');
    let todos = saved ? JSON.parse(saved) : [];
    todos = todos.map((t) => t.id === id ? { ...t, ...data } : t);
    storage.set('app.todos', JSON.stringify(todos));
  },
  
  pushToRemote: async (records) => {
    const success = [];
    const failed = [];
    
    for (const record of records) {
      try {
        if (record.isDeleted) {
          console.log('☁️ API Call: Deleting Todo ->', record.id);
          await api.delete(record.id);
        } else {
          console.log('☁️ API Call: Creating/Updating Todo ->', record.text);
          await api.post(record);
        }
        success.push(record.id);
      } catch (e) {
        console.warn('☁️ API Call Failed ->', record.id);
        failed.push(record.id);
      }
    }
    
    return { success, failed };
  },
  
  pullFromRemote: async (since) => {
    return await api.get();
  }
};

// 2. Initialize Engine
const syncEngine = new SyncEngine([todoConfig]);

function TodoApp() {
  const [todoText, setTodoText] = useState('');
  const [todos, setTodos] = useState([]);
  
  // We manually sync the local state from MMKV just for the UI
  const loadTodos = () => {
    const saved = storage.getString('app.todos');
    setTodos(saved ? JSON.parse(saved) : []);
  };
  
  useEffect(() => {
    loadTodos();
    const interval = setInterval(loadTodos, 500);
    return () => clearInterval(interval);
  }, []);

  const isConnected = useIsConnected();
  
  useEffect(() => {
    isAppOffline = !isConnected;
  }, [isConnected]);

  const { isSyncing } = useSyncStatus();
  const { triggerSync } = useSyncEngine();

  const handleAddTodo = async () => {
    if (!todoText) return;
    const newTodo = { 
      id: Date.now().toString(), 
      text: todoText, 
      sync_status: 'pending',
      updatedAt: new Date().toISOString()
    };
    
    await todoConfig.insertLocalRecord(newTodo);
    loadTodos();
    triggerSync('manual'); // Trigger sync engine

    setTodoText('');
    Keyboard.dismiss();
  };

  const handleDeleteTodo = (id) => {
    Alert.alert("Delete Task", "Are you sure?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: async () => {
          await todoConfig.updateLocalRecord(id, { isDeleted: true, sync_status: 'pending', updatedAt: new Date().toISOString() });
          loadTodos();
          triggerSync('manual');
        }
      }
    ]);
  };

  const visibleTodos = todos.filter(t => !t.isDeleted);
  const pendingCount = todos.filter(t => t.sync_status === 'pending').length;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="auto" />
      <View style={[styles.banner, { backgroundColor: isConnected ? '#4CAF50' : '#F44336' }]}>
        <Text style={styles.bannerText}>
          {isConnected ? (isSyncing ? '🔄 Syncing...' : '🟢 Online - Synced') : '🔴 Offline'}
        </Text>
      </View>

      <KeyboardAvoidingView style={styles.content} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <Text style={styles.title}>Offline Sync v2</Text>
          <Text style={styles.subtitle}>Pending Queue: {pendingCount} items</Text>
        </View>

        <View style={styles.inputContainer}>
          <TextInput
            style={styles.input}
            placeholder="What needs to be done?"
            placeholderTextColor="#999"
            value={todoText}
            onChangeText={setTodoText}
          />
          <TouchableOpacity style={styles.addButton} onPress={handleAddTodo}>
            <Text style={styles.addButtonText}>Add</Text>
          </TouchableOpacity>
        </View>

        <FlatList
          data={visibleTodos}
          keyExtractor={item => item.id}
          renderItem={({ item }) => {
            const isPending = item.sync_status === 'pending';
            const isFailed = item.sync_status === 'failed';
            return (
              <View style={[styles.todoItem, isPending ? styles.pendingItem : (isFailed ? styles.failedItem : styles.syncedItem)]}>
                <View style={styles.statusIndicator}>
                  <Text style={{ fontSize: 12 }}>{isPending ? '⏳' : (isFailed ? '⚠️' : '✅')}</Text>
                </View>
                <Text style={[styles.todoText, isPending && { color: '#666' }]}>{item.text}</Text>
                <TouchableOpacity onPress={() => handleDeleteTodo(item.id)}>
                  <Text style={styles.deleteButtonText}>❌</Text>
                </TouchableOpacity>
              </View>
            );
          }}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// 3. Wrap app in Provider
export default function App() {
  return (
    <SyncProvider engine={syncEngine} userId="user1">
      <TodoApp />
    </SyncProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8f9fa' },
  banner: { padding: 12, alignItems: 'center', justifyContent: 'center', marginHorizontal: 10, borderRadius: 12 },
  bannerText: { color: '#fff', fontWeight: 'bold', fontSize: 14 },
  content: { flex: 1, padding: 20 },
  header: { marginBottom: 20 },
  title: { fontSize: 28, fontWeight: '800', color: '#1a1a1a', marginBottom: 6 },
  subtitle: { fontSize: 15, color: '#666', fontWeight: '500' },
  inputContainer: { flexDirection: 'row', marginBottom: 24, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 5, elevation: 2 },
  input: { flex: 1, backgroundColor: '#fff', borderColor: '#e2e8f0', borderWidth: 1, borderTopLeftRadius: 12, borderBottomLeftRadius: 12, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16, color: '#333' },
  addButton: { backgroundColor: '#007AFF', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, borderTopRightRadius: 12, borderBottomRightRadius: 12 },
  addButtonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  todoItem: { padding: 16, marginBottom: 12, borderRadius: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
  pendingItem: { backgroundColor: '#fffcf5', borderLeftWidth: 4, borderLeftColor: '#f5a623' },
  syncedItem: { backgroundColor: '#ffffff', borderLeftWidth: 4, borderLeftColor: '#4CAF50' },
  failedItem: { backgroundColor: '#fff0f0', borderLeftWidth: 4, borderLeftColor: '#F44336' },
  statusIndicator: { marginRight: 12, justifyContent: 'center' },
  todoText: { fontSize: 16, flex: 1, color: '#333', fontWeight: '500', marginRight: 10 },
  deleteButtonText: { fontSize: 18, opacity: 0.7 },
});
