const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const config = getDefaultConfig(__dirname);
// Bundle the same public policy as Web without a network/authentication dependency.
config.watchFolders = [...config.watchFolders, path.resolve(__dirname, "../../lib/legal")];
module.exports = config;
