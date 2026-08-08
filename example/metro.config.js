const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);

// Watch the library source for live changes
config.watchFolders = [workspaceRoot];

// Only resolve node_modules from the example's own directory.
// The parent's node_modules should NOT be in the resolution path —
// it contains react-native@0.86.2 which is incompatible with the
// example's @react-native/codegen@0.83.10.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
];

// Escape special regex characters in a path string
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Block the ENTIRE parent's node_modules from Metro's resolution.
// Metro watches the workspace root for library source changes, but it also
// crawls the parent's node_modules and tries to resolve/transform files from
// there (e.g. react-native@0.86.2 which is incompatible with the example's
// @react-native/codegen@0.83.10). Blocking the whole directory is the only
// reliable fix.
const parentNodeModules = path.resolve(workspaceRoot, 'node_modules');
config.resolver.blockList = [
  new RegExp(`${escapeRegExp(parentNodeModules)}(/.*)?$`),
];

// Map the library and all its dependencies to the example's node_modules.
// Since the parent's node_modules is fully blocked, the library source files
// need these redirects to find their imports.
const exampleModules = path.resolve(projectRoot, 'node_modules');
config.resolver.extraNodeModules = {
  '@krishnavm/react-native-offline-sync': workspaceRoot,
  // Library dependencies — redirect to example's copies
  'react': path.resolve(exampleModules, 'react'),
  'react-native': path.resolve(exampleModules, 'react-native'),
  '@tanstack/react-query': path.resolve(exampleModules, '@tanstack/react-query'),
  '@tanstack/react-query-persist-client': path.resolve(exampleModules, '@tanstack/react-query-persist-client'),
  '@react-native-community/netinfo': path.resolve(exampleModules, '@react-native-community/netinfo'),
  'react-native-mmkv': path.resolve(exampleModules, 'react-native-mmkv'),
};

module.exports = config;
