// Learn more: https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// The puzzle bank ships as a read-only SQLite file inside the app.
config.resolver.assetExts.push('db');

module.exports = config;
