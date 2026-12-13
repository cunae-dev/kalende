// Metro : l'app mobile réutilise le code commun du web (API, textes FR/EN, formats) depuis
// web/src/lib, sans copie. Ce dossier ne doit importer aucun module npm (ni Svelte ni navigateur).
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, '../web/src/lib')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

module.exports = config;
