const fs = require('node:fs');
const path = require('node:path');
const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');
const { TOOLS, getToolStatus } = require('./launcher/tools');

const rootPath = __dirname;

// Optional offline packaging override. When ELECTRON_ZIP_DIR points at a folder
// containing electron-v<version>-<platform>-<arch>.zip, Forge uses it instead
// of checking GitHub for the Electron runtime.
const electronZipDir = process.env.ELECTRON_ZIP_DIR
  && fs.existsSync(process.env.ELECTRON_ZIP_DIR)
  ? path.resolve(process.env.ELECTRON_ZIP_DIR)
  : null;

// A package must never be produced from an unbuilt source tree. The package
// scripts run build:tools first; this check also protects direct Forge runs.
for (const tool of TOOLS) {
  const status = getToolStatus(tool, rootPath, fs);
  if (!status.ready) {
    throw new Error(
      `Cannot package: ${tool.title} is missing ${status.missing.join(', ')}. `
      + 'Run npm run build:tools first.',
    );
  }
}

// The main process is bundled into app.asar. Tool runtime files are copied as
// siblings of the asar (see extraResource below), so they are real files and
// never resolve back into the development tree.
function ignoreFile(file) {
  if (!file) {
    return false;
  }

  const normalized = String(file).replace(/\\/g, '/').replace(/^\/+/, '');

  // Source maps and installed packages are build-time only.
  if (/\.js\.map$/.test(normalized) || /(^|\/)node_modules(\/|$)/.test(normalized)) {
    return true;
  }

  // Only the bundled main process and a small runtime manifest stay in asar.
  // The directory itself must be allowed or the packager skips its children.
  const isWebpack = normalized === '.webpack' || normalized.startsWith('.webpack/');
  return !(normalized === 'package.json' || isWebpack);
}

// Electron still needs a package.json inside the asar, but it does not need
// the development scripts or dependency lists once webpack has bundled them.
function writeRuntimeManifest(buildPath, electronVersion, platform, arch, callback) {
  try {
    const manifestPath = path.join(buildPath, 'package.json');
    const source = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const runtime = {
      name: source.name,
      productName: source.productName || source.name,
      version: source.version,
      description: source.description,
      main: source.main,
      author: source.author,
      license: source.license,
      private: true,
    };

    fs.writeFileSync(manifestPath, `${JSON.stringify(runtime, null, 2)}\n`);
    fs.rmSync(path.join(buildPath, 'node_modules'), { recursive: true, force: true });
    callback();
  } catch (error) {
    callback(error);
  }
}

module.exports = {
  packagerConfig: {
    asar: true,
    ignore: ignoreFile,
    afterCopy: [writeRuntimeManifest],
    extraResource: [
      ...TOOLS.map((tool) => tool.folder),
      'shared',
      'launcher/icon.png',
    ],
    // Extensionless name lets the packager pick icon.ico, icon.icns, or
    // icon.png for the current platform. All three are generated from the
    // same source image in launcher/icon.png.
    icon: 'launcher/icon',
    ...(electronZipDir ? { electronZipDir } : {}),
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {
        // Also brands the installer and its update.exe.
        setupIcon: 'launcher/icon.ico',
      },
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
