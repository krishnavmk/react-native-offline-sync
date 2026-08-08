import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, FlatList, Alert, KeyboardAvoidingView, Platform, Keyboard } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useOfflineSync, useIsConnected, useSyncQueue } from '@krishnavm/react-native-offline-sync';
import { createMMKV } from 'react-native-mmkv';
import { StatusBar } from 'expo-status-bar';

const storage = createMMKV({ id: 'app.todos' });

const storageAdapter = {
  getItem: (key) => storage.getString(key) || null,
  setItem: (key, value) => storage.set(key, value)
};

// Mock Sync Function that simulates an API call
const mockApiSync = async (mutations) => {
  for (const mutation of mutations) {
    switch (mutation.type) {
      case 'CREATE_TODO':
        console.log('☁️ API Call: Creating Todo ->', mutation.payload);
        break;
      case 'DELETE_TODO':
        console.log('☁️ API Call: Deleting Todo ->', mutation.payload.id);
        break;
    }
  }

  // Simulate network delay
  await new Promise(resolve => setTimeout(resolve, 1500));

  console.log('✅ Sync successful!');
  return true; // Return true to clear the queue
};

export default function App() {
  const [todoText, setTodoText] = useState('');
  const [todos, setTodos] = useState(() => {
    const saved = storage.getString('app.todos');
    return saved ? JSON.parse(saved) : [];
  });

  useEffect(() => {
    storage.set('app.todos', JSON.stringify(todos));
  }, [todos]);

  const { pendingIds } = useSyncQueue();

  const isConnected = useIsConnected();
  const { addMutation } = useOfflineSync(mockApiSync, { storage: storageAdapter });

  const handleAddTodo = () => {
    if (!todoText) return;

    const newTodo = { id: Date.now().toString(), text: todoText };

    // Optimistic UI Update
    setTodos(prev => [...prev, newTodo]);

    // Add to Offline Sync Queue
    addMutation('CREATE_TODO', newTodo);

    setTodoText('');
    Keyboard.dismiss();
  };

  const handleDeleteTodo = (id) => {
    Alert.alert(
      "Delete Task",
      "Are you sure you want to delete this task?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setTodos(prev => prev.filter(todo => todo.id !== id));
            addMutation('DELETE_TODO', { id });
          }
        }
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="auto" />
      {/* Network Status Banner */}
      <View style={[styles.banner, { backgroundColor: isConnected ? '#4CAF50' : '#F44336' }]}>
        <Text style={styles.bannerText}>
          {isConnected ? '🟢 Online - Sync Active' : '🔴 Offline - Changes Queued'}
        </Text>
      </View>

      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <Text style={styles.title}>React Native Offline Sync</Text>
          <Text style={styles.subtitle}>Pending Sync Queue: {todos.filter(todo => pendingIds.includes(todo.id)).length} items</Text>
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
          data={todos}
          keyExtractor={item => item.id}
          renderItem={({ item }) => {
            const isPending = pendingIds.includes(item.id);
            return (
              <View style={[styles.todoItem, isPending ? styles.pendingItem : styles.syncedItem]}>
                <View style={styles.statusIndicator}>
                  <Text style={{ fontSize: 12 }}>{isPending ? '⏳' : '✅'}</Text>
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  banner: {
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 10,
    borderRadius: 12,
  },
  bannerText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  content: {
    flex: 1,
    padding: 20,
  },
  header: {
    marginBottom: 20,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: '#1a1a1a',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 15,
    color: '#666',
    fontWeight: '500',
  },
  inputContainer: {
    flexDirection: 'row',
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  input: {
    flex: 1,
    backgroundColor: '#fff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#333',
  },
  addButton: {
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    borderTopRightRadius: 12,
    borderBottomRightRadius: 12,
  },
  addButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  todoItem: {
    padding: 16,
    marginBottom: 12,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  pendingItem: {
    backgroundColor: '#fffcf5', // Very light orange
    borderLeftWidth: 4,
    borderLeftColor: '#f5a623',
  },
  syncedItem: {
    backgroundColor: '#ffffff', // Clean white
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
  },
  statusIndicator: {
    marginRight: 12,
    justifyContent: 'center',
  },
  todoText: {
    fontSize: 16,
    flex: 1,
    color: '#333',
    fontWeight: '500',
    marginRight: 10,
  },
  deleteButtonText: {
    fontSize: 18,
    opacity: 0.7,
  },
});
