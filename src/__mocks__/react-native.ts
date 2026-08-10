// Minimal react-native mock for unit tests
export const Platform = {
  OS: 'ios',
  select: jest.fn((obj: any) => obj.ios),
};

export const AppState = {
  currentState: 'active',
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
};
