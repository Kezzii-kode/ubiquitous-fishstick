const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);

// Share the platform-independent TypeScript core (lyrics, constellation, queue) with the desktop app.
// The core has no third-party imports, so Metro only needs to be able to find the folder.
const core = path.resolve(__dirname, "../src/core");
config.watchFolders = [...(config.watchFolders ?? []), core];
config.resolver.extraNodeModules = { ...(config.resolver.extraNodeModules ?? {}), "@sonora/core": core };

module.exports = config;
