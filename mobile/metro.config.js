const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

const rootOrigin = path.join(__dirname, 'package.json');
const originalResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@invertase/react-native-apple-authentication') {
    return { type: 'empty' };
  }
  if (moduleName === '@react-native-async-storage/async-storage') {
    const rootContext = { ...context, originModulePath: rootOrigin };
    if (originalResolveRequest) {
      return originalResolveRequest(rootContext, moduleName, platform);
    }
    return rootContext.resolveRequest(rootContext, moduleName, platform);
  }
  if (originalResolveRequest) {
    return originalResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
