import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, TextInput, Button, FlatList, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useOfflineSync, useIsConnected, useSyncQueue, queryClient } from '@krishnavm/react-native-offline-sync';
import { createMMKV } from 'react-native-mmkv';

const storage = createMMKV({ id: 'app.todos' });

// Mock Sync Function that simulates an API call
const mockApiSync = async (mutations) => {
  console.log('Syncing mutations to the cloud:', mutations);

  // Simulate network delay
  await new Promise(resolve => setTimeout(resolve, 1500));

  console.log('Sync successful!');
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

  // Track which IDs are currently in the sync queue
  const [pendingIds, setPendingIds] = useState([]);

  useEffect(() => {
    const unsubscribe = queryClient.getMutationCache().subscribe(() => {
      const mutations = queryClient.getMutationCache().getAll();
      const pending = mutations.filter(m => m.state.status === 'pending' || m.state.isPaused);

      const ids = [];
      pending.forEach(m => {
        const payload = m.state.variables?.payload;
        if (payload?.id) ids.push(payload.id);
      });

      setPendingIds(prev => {
        const prevStr = prev.slice().sort().join(',');
        const newStr = ids.slice().sort().join(',');
        return prevStr === newStr ? prev : ids;
      });
    });
    return unsubscribe;
  }, []);

  const isConnected = useIsConnected();
  const { addMutation } = useOfflineSync(mockApiSync);

  const handleAddTodo = () => {
    if (!todoText) return;

    const newTodo = { id: Date.now().toString(), text: todoText };

    // Optimistic UI Update
    setTodos(prev => [...prev, newTodo]);

    // Add to Offline Sync Queue
    addMutation('CREATE_TODO', newTodo);

    setTodoText('');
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
      {/* Network Status Banner */}
      <View style={[styles.banner, { backgroundColor: isConnected ? '#4CAF50' : '#F44336' }]}>
        <Text style={styles.bannerText}>
          {isConnected ? '🟢 Online - Sync Active' : '🔴 Offline - Changes Queued'}
        </Text>
      </View>

      <View style={styles.content}>
        <Text style={styles.title}>React Native Offline Sync</Text>
        <Text style={styles.subtitle}>Pending Sync Queue: {todos.filter(todo => pendingIds.includes(todo.id)).length} items</Text>

        <View style={styles.inputContainer}>
          <TextInput
            style={styles.input}
            placeholder="What needs to be done?"
            value={todoText}
            onChangeText={setTodoText}
          />
          <Button title="Add" onPress={handleAddTodo} />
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
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  banner: {
    padding: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  content: {
    flex: 1,
    padding: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 5,
  },
  subtitle: {
    fontSize: 16,
    color: '#666',
    marginBottom: 20,
  },
  inputContainer: {
    flexDirection: 'row',
    marginBottom: 20,
  },
  input: {
    flex: 1,
    borderColor: '#ccc',
    borderWidth: 1,
    marginRight: 10,
    paddingHorizontal: 10,
    borderRadius: 5,
  },
  todoItem: {
    padding: 15,
    borderBottomWidth: 1,
    borderColor: '#eee',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pendingItem: {
    backgroundColor: '#fff3e0', // Light orange for pending
  },
  syncedItem: {
    backgroundColor: '#e8f5e9', // Light green for synced
  },
  statusIndicator: {
    marginRight: 10,
    justifyContent: 'center',
  },
  todoText: {
    fontSize: 16,
    flex: 1,
    marginRight: 10,
  },
  deleteButtonText: {
    fontSize: 18,
  },
});
