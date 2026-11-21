/**
 * Shared registry of the tools shipped with this app.
 *
 * The main process uses this to describe each tool to the launcher, and the
 * build script uses the same `builder` / `buildSteps` to produce the files
 * listed in `assets`. Keep both in sync here rather than duplicating logic.
 */
const path = require('node:path');

const TOOLS = [
  {
    id: 'arpeggios',
    title: 'Arpeggios',
    description: 'Play notes in sequence and build shimmering arpeggio patterns.',
    folder: 'arpeggios',
    entry: 'index.html',
    assets: ['build/Main.js'],
    builder: 'webpack',
  },
  {
    id: 'chords',
    title: 'Chords',
    description: 'Explore how chords are built and hear how they work together.',
    folder: 'chords',
    entry: 'index.html',
    assets: ['build/Main.js'],
    builder: 'webpack',
  },
  {
    id: 'harmonics-strings',
    title: 'Harmonics & Strings',
    description: 'Pluck virtual strings and listen to harmonics and overtones.',
    folder: 'harmonics+strings',
    entry: 'index.html',
    assets: ['js/index.js', '../shared/Tone.min.js'],
    buildSteps: [],
  },
  {
    id: 'melodymaker',
    title: 'Melody Maker',
    description: 'Draw a melody on a grid and hear it played back.',
    folder: 'melodymaker',
    entry: 'index.html',
    assets: ['build/Main.js'],
    builder: 'webpack',
  },
  {
    id: 'songmaker',
    title: 'Song Maker',
    description: 'Stack notes into chords and build a repeating song pattern.',
    folder: 'songmaker',
    entry: 'index.html',
    assets: ['build/Main.js'],
    builder: 'webpack',
  },
  {
    id: 'pianoroll',
    title: 'Piano Roll',
    description: 'Paint notes on a piano roll and compose your own loop.',
    folder: 'pianoroll',
    entry: 'index.html',
    assets: ['build/PianoRoll.js'],
    builder: 'webpack',
    webpackEntry: 'PianoRoll',
  },
  {
    id: 'soundspinner',
    title: 'Sound Spinner',
    description: 'Spin and shape sound in a playful interactive toy.',
    folder: 'soundspinner',
    entry: 'index.html',
    assets: ['build/Main.js'],
    builder: 'webpack',
  },
  {
    id: 'soundwaves',
    title: 'Soundwaves',
    description: 'See how sound waves behave, from amplitude to frequency.',
    folder: 'soundwaves',
    entry: 'dist/index.html',
    assets: ['dist/bundle.js'],
    // The prebuilt dist is checked in; nothing to generate.
    buildSteps: [],
  },
  {
    id: 'spectrogram',
    title: 'Spectrogram',
    description: 'Draw sound and watch it appear as a spectrogram.',
    folder: 'spectrogram',
    entry: 'build/index.html',
    assets: ['build/js/app.js', '../shared/jquery.min.js'],
    builder: 'spectrogram',
  },
];

function findTool(id) {
  return TOOLS.find((tool) => tool.id === id) || null;
}

/**
 * Check which files a tool needs before it can run.
 * `rootPath` is normally app.getAppPath(), which also works inside asar.
 */
function getToolStatus(tool, rootPath, fs) {
  const required = [tool.entry, ...tool.assets];
  const missing = required.filter(
    (relativePath) => !fs.existsSync(path.join(rootPath, tool.folder, relativePath)),
  );

  return {
    ready: missing.length === 0,
    missing,
  };
}

function buildHintFor(tool) {
  if (tool.builder) {
    return `npm run build:tools -- --only ${tool.id}`;
  }
  if (!tool.buildSteps || tool.buildSteps.length === 0) {
    return null;
  }
  const commands = tool.buildSteps.map((step) => step.join(' ')).join(' && ');
  return `cd ${tool.folder} && ${commands}`;
}

/** Strip filesystem paths and build details before sending data to the renderer. */
function toRendererTool(tool, rootPath, fs) {
  const status = getToolStatus(tool, rootPath, fs);
  return {
    id: tool.id,
    title: tool.title,
    description: tool.description,
    folder: tool.folder,
    note: tool.note || null,
    buildHint: buildHintFor(tool),
    ready: status.ready,
    missing: status.missing,
  };
}

module.exports = { TOOLS, findTool, getToolStatus, buildHintFor, toRendererTool };

