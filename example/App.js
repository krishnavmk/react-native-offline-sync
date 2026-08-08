import React, { useState } from 'react';
import { StyleSheet, Text, View, TextInput, Button, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useOfflineSync, useIsConnected, useSyncQueue } from '@krishnavm/react-native-offline-sync';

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
  const [todos, setTodos] = useState([]);
  
  const isConnected = useIsConnected();
  const queueLength = useSyncQueue();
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
        <Text style={styles.subtitle}>Pending Sync Queue: {queueLength} items</Text>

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
          renderItem={({ item }) => (
            <View style={styles.todoItem}>
              <Text style={styles.todoText}>{item.text}</Text>
            </View>
          )}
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
    backgroundColor: '#f9f9f9',
    borderBottomWidth: 1,
    borderColor: '#eee',
  },
  todoText: {
    fontSize: 16,
  },
});
