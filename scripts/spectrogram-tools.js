/**
 * Modern build for the legacy Spectrogram tool.
 *
 * Replaces the old gulp 2 / node-sass 3 / browserify chain with the shared
 * toolchain installed once at the repo root. Produces the same build/ layout
 * the checked-in HTML template expects.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const pug = require('pug');
const sass = require('sass');
const webpack = require('webpack');
const { SVGIcons2SVGFontStream } = require('svgicons2svgfont');
const svg2ttf = require('svg2ttf');
const ttf2woff = require('ttf2woff');
const ttf2eot = require('ttf2eot');

// Matches the code points already used by src/sass/fonts/_icons.scss.
const ICON_CODEPOINTS = {
  '808': 0xE001,
  bird: 0xE002,
  computer: 0xE003,
  draw: 0xE004,
  flute: 0xE005,
  guy: 0xE006,
  harp: 0xE007,
  mic: 0xE008,
  'piano-01-reverse-01': 0xE009,
  'piano-01': 0xE00A,
  trombone: 0xE00B,
  wave: 0xE00C,
  wine: 0xE00D,
};

const O3D_FILES = ['base.js', 'math.js', 'quaternions.js', 'shader.js'];

async function copyDir(src, dest) {
  await fsp.mkdir(dest, { recursive: true });
  for (const entry of await fsp.readdir(src, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || entry.name === '.svn') {
      continue;
    }
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fsp.copyFile(srcPath, destPath);
    }
  }
}

async function buildTemplate(toolPath, buildPath) {
  const html = pug.renderFile(path.join(toolPath, 'src', 'jade', 'index.jade'), {
    pretty: true,
  });
  await fsp.writeFile(path.join(buildPath, 'index.html'), html);
}

async function buildCss(toolPath, buildPath) {
  const sassDir = path.join(toolPath, 'src', 'sass');
  const cssDir = path.join(buildPath, 'css');
  await fsp.mkdir(cssDir, { recursive: true });

  const files = (await fsp.readdir(sassDir))
    .filter((name) => name.endsWith('.scss') && !name.startsWith('_'));
  for (const name of files) {
    const result = sass.compile(path.join(sassDir, name), {
      style: 'compressed',
      loadPaths: [sassDir],
      quietDeps: true,
      silenceDeprecations: ['import'],
    });
    await fsp.writeFile(
      path.join(cssDir, name.replace(/\.scss$/, '.css')),
      result.css,
    );
  }
}

function buildAppJs(toolPath, buildPath) {
  const jsDir = path.join(toolPath, 'src', 'javascripts');
  const config = {
    mode: 'production',
    context: jsDir,
    entry: path.join(jsDir, 'main.js'),
    output: {
      path: path.join(buildPath, 'js'),
      filename: 'app.js',
    },
    performance: { hints: false },
  };

  return new Promise((resolve, reject) => {
    webpack(config, (error, stats) => {
      if (error) {
        reject(error);
        return;
      }
      if (stats.hasErrors()) {
        reject(new Error(stats.toString({ all: false, errors: true })));
        return;
      }
      resolve();
    });
  });
}

async function buildBundleLibs(toolPath, buildPath) {
  const o3dDir = path.join(toolPath, 'src', 'javascripts', 'o3djs');
  const parts = [];
  for (const name of O3D_FILES) {
    parts.push(await fsp.readFile(path.join(o3dDir, name), 'utf8'));
  }
  await fsp.writeFile(
    path.join(buildPath, 'js', 'bundle.js'),
    parts.join('\n'),
  );
}

async function buildIconFont(toolPath, buildPath) {
  const iconsDir = path.join(toolPath, 'src', 'icons');
  const outDir = path.join(buildPath, 'bin', 'fonts', 'icons');
  await fsp.mkdir(outDir, { recursive: true });

  const svgFont = await new Promise((resolve, reject) => {
    const fontStream = new SVGIcons2SVGFontStream({
      fontName: 'icons',
      normalize: true,
      fontHeight: 1000,
    });
    const chunks = [];
    fontStream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    fontStream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    fontStream.on('error', reject);

    for (const name of Object.keys(ICON_CODEPOINTS)) {
      const svgPath = path.join(iconsDir, `${name}.svg`);
      if (!fs.existsSync(svgPath)) {
        continue;
      }
      const glyph = fs.createReadStream(svgPath);
      glyph.metadata = {
        name,
        unicode: [String.fromCodePoint(ICON_CODEPOINTS[name])],
      };
      fontStream.write(glyph);
    }
    fontStream.end();
  });

  await fsp.writeFile(path.join(outDir, 'icons.svg'), svgFont);
  const ttf = Buffer.from(svg2ttf(svgFont, { fontName: 'icons' }).buffer);
  await fsp.writeFile(path.join(outDir, 'icons.ttf'), ttf);
  await fsp.writeFile(path.join(outDir, 'icons.woff'), Buffer.from(ttf2woff(ttf)));
  await fsp.writeFile(path.join(outDir, 'icons.eot'), Buffer.from(ttf2eot(ttf)));
}

async function buildSpectrogramTool(tool, rootPath) {
  const toolPath = path.join(rootPath, tool.folder);
  const buildPath = path.join(toolPath, 'build');
  await fsp.mkdir(buildPath, { recursive: true });

  await buildTemplate(toolPath, buildPath);
  await buildCss(toolPath, buildPath);
  await buildAppJs(toolPath, buildPath);
  await buildBundleLibs(toolPath, buildPath);
  await copyDir(path.join(toolPath, 'src', 'images'), path.join(buildPath, 'img'));
  await copyDir(path.join(toolPath, 'src', 'bin'), path.join(buildPath, 'bin'));
  await buildIconFont(toolPath, buildPath);
}

module.exports = { buildSpectrogramTool };
