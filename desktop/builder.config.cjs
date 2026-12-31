// Settings for electron-builder. Names come from brand.json.
const b = require('../brand.json');
module.exports = {
  appId: b.id, productName: b.name, executableName: b.slug, copyright: 'GPL-3.0-or-later', artifactName: `${b.name}-\${version}-\${os}-\${arch}.\${ext}`,
  directories: { output: 'out', buildResources: 'icons' }, files: ['main.mjs', 'store.mjs', 'preload.cjs', 'app/**', 'package.json'], extraResources: [{ from: '../LICENSE', to: 'LICENSE.txt' }, { from: '../licenses', to: 'licenses' }],
  icon: 'icons/icon.png', publish: null, npmRebuild: false, fileAssociations: [b.ext, ...b.oldExts].map(ext => ({ ext, name: `${b.name} project`, description: `${b.name} project`, mimeType: `application/x-${b.slug}`, role: 'Editor' })),
  electronLanguages: ['en', 'en-US', 'en-GB'], electronFuses: { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, onlyLoadAppFromAsar: true },
  linux: { target: ['AppImage', 'deb'], category: 'Graphics', syncDesktopName: true, synopsis: 'Parametric CAD', maintainer: `${b.name} <noreply@localhost>` },
  win: { target: ['nsis'] }, nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false },
  mac: { extraResources: [{ from: 'node_modules/electron/dist/LICENSE', to: 'LICENSE.electron.txt' }, { from: 'node_modules/electron/dist/LICENSES.chromium.html', to: 'LICENSES.chromium.html' }], /* Windows and Linux get these two by themselves */ target: ['dmg', 'zip'], category: 'public.app-category.graphics-design', identity: '-' },
};
