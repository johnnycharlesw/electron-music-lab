const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');
const { TOOLS } = require('./launcher/tools');

const toolFolders = new Set(TOOLS.map((tool) => tool.folder));

// The webpack plugin normally ignores everything except .webpack, which would
// drop the tools themselves. Keep their runtime files plus the shared library,
// but leave build-only sources and dependencies out of the asar.
function isBuildOnly(filePath) {
  return /(^|\/)node_modules(\/|$)/.test(filePath)
    || /(^|\/)third_party(\/|$)/.test(filePath)
    || /(^|\/)src(\/|$)/.test(filePath)
    || /(^|\/)app(\/|$)/.test(filePath)
    || /(^|\/)style(\/|$)/.test(filePath)
    || /(^|\/)\.svn(\/|$)/.test(filePath)
    || /(^|\/)\.DS_Store$/.test(filePath)
    || /\.js\.map$/.test(filePath)
    || /(^|\/)(package(-lock)?\.json|README\.md|LICENSE\.md|webpack\.config\.js|gulpfile\.js)$/.test(filePath);
}

function ignoreFile(file) {
  if (!file) {
    return false;
  }

  const normalized = String(file).replace(/\\/g, '/').replace(/^\/+/, '');
  const topLevel = normalized.split('/')[0];

  if (topLevel === '.webpack' || normalized === 'package.json') {
    return false;
  }
  if (topLevel === 'shared') {
    return false;
  }
  if (toolFolders.has(topLevel)) {
    return isBuildOnly(normalized);
  }

  return true;
}

module.exports = {
  packagerConfig: {
    asar: true,
    ignore: ignoreFile,
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {},
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin'],
    },
    {
      name: '@electron-forge/maker-deb',
      config: {},
    },
    {
      name: '@electron-forge/maker-rpm',
      config: {},
    },
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-auto-unpack-natives',
      config: {},
    },
    {
      name: '@electron-forge/plugin-webpack',
      config: {
        mainConfig: './webpack.main.config.js',
        renderer: {
          config: './webpack.renderer.config.js',
          entryPoints: [
            {
              html: './launcher/index.html',
              js: './launcher/renderer.js',
              name: 'main_window',
              preload: {
                js: './launcher/preload.js',
              },
            },
          ],
        },
      },
    },
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
