/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'json'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: { jsx: 'react' } }],
  },
  collectCoverageFrom: [
    'src/core/**/*.ts',
    '!src/core/NetworkObserver.ts',
    '!src/core/SyncLifecycle.ts',
    '!src/**/__tests__/**',
  ],
  moduleNameMapper: {
    '^@react-native-community/netinfo$': '<rootDir>/src/__mocks__/@react-native-community/netinfo.ts',
    '^react-native$': '<rootDir>/src/__mocks__/react-native.ts',
  },
};
