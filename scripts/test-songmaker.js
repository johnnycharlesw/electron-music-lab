/**
 * Lightweight verification harness for Song Maker's settings and chord logic.
 *
 * The tool's AMD modules were written for the browser, so this script loads
 * them in a VM with small stubs for the browser/Tone.js dependencies. It does
 * not need Electron or a display:
 *
 *   node scripts/test-songmaker.js
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appDir = path.join(__dirname, '..', 'songmaker', 'app');
let failures = 0;

function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${JSON.stringify(actual)}`);
  if (!ok) {
    console.log(`     expected ${JSON.stringify(expected)}`);
    failures++;
  }
}

function read(relativePath) {
  return fs.readFileSync(path.join(appDir, relativePath), 'utf8');
}

// ---------------------------------------------------------------------------
// Config: defaults, requested values, and clamping
// ---------------------------------------------------------------------------
console.log('--- Config defaults ---');
const configContext = vm.createContext({ console, Math, parseInt, isNaN, String });
configContext.define = function (factory) {
  configContext.Config = factory();
};
vm.runInContext(read('data/Config.js'), configContext);
const Config = configContext.Config;

check('bars', Config.settings.bars, 4);
check('beatsPerBar', Config.settings.beatsPerBar, 4);
check('subdivisions', Config.settings.subdivisions, 2);
check('scale', Config.settings.scale, 'major');
check('startNote (Middle C)', Config.settings.startNote, 'C4');
check('octaves', Config.settings.octaves, 2);
check('instrument defaults to Marimba', Config.settings.instrument, 'marimba');
check('grid width', Config.gridWidth, 32);
check('grid height', Config.gridHeight, 14);
check('lowest pitch', Config.pitches[0], 'C4');
check('highest pitch', Config.pitches[Config.pitches.length - 1], 'B5');
check('subdivision', Config.subdivision, '8n');
check('visible columns (4 bars)', Config.visibleColumns, 32);
check('noteToMidi C4 (middle C)', Config.noteToMidi('C4'), 60);
check('noteToMidi A4', Config.noteToMidi('A4'), 69);
check('noteToMidi C3', Config.noteToMidi('C3'), 48);
check('noteToMidi F#5', Config.noteToMidi('F#5'), 78);
check('noteToMidi Bb3', Config.noteToMidi('Bb3'), 58);

console.log('--- Config maximum values ---');
Config.applySettings({
  bars: 16, beatsPerBar: 7, subdivisions: 4,
  scale: 'chromatic', startNote: 'C3', octaves: 3,
});
check('grid width', Config.gridWidth, 448);
check('visible columns stay at 4 bars', Config.visibleColumns, 32);
check('grid height', Config.gridHeight, 36);
check('subdivision', Config.subdivision, '16n');
check('lowest pitch', Config.pitches[0], 'C3');
check('highest pitch', Config.pitches[Config.pitches.length - 1], 'B5');

console.log('--- Config pentatonic / single octave ---');
Config.applySettings({
  bars: 1, beatsPerBar: 2, subdivisions: 1,
  scale: 'pentatonic', startNote: 'C5', octaves: 1,
});
check('grid width', Config.gridWidth, 2);
check('grid height', Config.gridHeight, 5);
check('pitches', Config.pitches, ['C5', 'D5', 'E5', 'G5', 'A5']);
check('subdivision', Config.subdivision, '4n');

console.log('--- Config clamping ---');
Config.applySettings({
  bars: 99, beatsPerBar: 1, subdivisions: 3,
  octaves: 9, scale: 'unknown', startNote: 'unknown',
});
check('bars clamped', Config.settings.bars, 16);
check('beatsPerBar clamped', Config.settings.beatsPerBar, 2);
check('subdivisions fallback', Config.settings.subdivisions, 2);
check('octaves clamped', Config.settings.octaves, 3);
check('scale fallback', Config.settings.scale, 'major');
check('startNote fallback', Config.settings.startNote, 'C4');

console.log('--- Instruments ---');
const instrumentsContext = vm.createContext({ console });
instrumentsContext.define = function (names, factory) {
  if (typeof names === 'function') {
    factory = names;
    names = [];
  }
  instrumentsContext.Instruments = factory.apply(null, names.map((name) => {
    const match = /([^/\\]+)-c\.wav$/.exec(name);
    return match ? `data:audio/wav;base64,${match[1]}` : undefined;
  }));
};
vm.runInContext(read('data/Instruments.js'), instrumentsContext);
const Instruments = instrumentsContext.Instruments;
check('instrument choices', Instruments.LIST.map((item) => item.id), [
  'marimba', 'piano', 'strings', 'woodwind', 'synth', 'cml', 'custom',
]);
check('instrument default', Instruments.DEFAULT_ID, 'marimba');
check('CML voice preserved', Instruments.find('cml').tone.oscillator.type, 'triangle17');
check('sample instruments', ['marimba', 'piano', 'strings', 'woodwind', 'synth']
  .map((id) => Instruments.find(id).kind),
  ['sample', 'sample', 'sample', 'sample', 'sample']);
check('bundled sample root notes', ['marimba', 'piano', 'strings', 'woodwind', 'synth']
  .map((id) => Instruments.find(id).samples[0].midi), [48, 48, 48, 48, 48]);
check('marimba sample URL', Instruments.find('marimba').samples[0].url,
  'data:audio/wav;base64,marimba');
check('piano sample URL', Instruments.find('piano').samples[0].url,
  'data:audio/wav;base64,piano');
check('strings sample URL', Instruments.find('strings').samples[0].url,
  'data:audio/wav;base64,strings');
check('woodwind sample URL', Instruments.find('woodwind').samples[0].url,
  'data:audio/wav;base64,woodwind');
check('synth sample URL', Instruments.find('synth').samples[0].url,
  'data:audio/wav;base64,synth');
Config.applySettings(Object.assign({}, Config.DEFAULTS, { instrument: 'strings' }));
check('instrument setting', Config.settings.instrument, 'strings');
Config.applySettings(Config.DEFAULTS);

console.log('--- Custom samples ---');
const customContext = vm.createContext({ console, parseInt, Math });
customContext.define = function (factory) {
  customContext.CustomSamples = factory();
};
vm.runInContext(read('data/CustomSamples.js'), customContext);
const CustomSamples = customContext.CustomSamples;
check('parse C4 sample', CustomSamples.parseName('C4.wav'), { note: 'C4', midi: 60 });
check('parse sharp sample', CustomSamples.parseName('C#4.mp3'), { note: 'C#4', midi: 61 });
check('parse flat sample', CustomSamples.parseName('Db4.ogg'), { note: 'C#4', midi: 61 });
check('parse s accidental', CustomSamples.parseName('Cs4.wav'), { note: 'C#4', midi: 61 });
check('ignore unlabeled sample', CustomSamples.parseName('kick.wav'), null);
const parsedSamples = CustomSamples.fromFiles([
  { name: 'D4.wav', data: 'QUJD' },
  { name: 'drum.wav', data: 'REVG' },
  { name: 'C4.wav', data: 'AAAA' },
]);
check('sample notes sorted', parsedSamples.samples.map((sample) => sample.note), ['C4', 'D4']);
check('sample skipped', parsedSamples.skipped, ['drum.wav']);
check('sample data URL', parsedSamples.samples[0].url, 'data:audio/wav;base64,AAAA');
check('closest sample', CustomSamples.closest(parsedSamples.samples, 62).note, 'D4');

console.log('--- Native save location ---');
const { musicDirectory } = require('../launcher/save-location');
const fakeHome = path.join('C:', 'Users', 'Test User');
check('plain Music folder', musicDirectory({
  home: fakeHome,
  platform: 'win32',
  exists: () => false,
}), path.join(fakeHome, 'Music'));
check('OneDrive Music folder when present', musicDirectory({
  home: fakeHome,
  platform: 'win32',
  exists: (candidate) => candidate === path.join(fakeHome, 'OneDrive', 'Music'),
}), path.join(fakeHome, 'OneDrive', 'Music'));
check('non-Windows ignores OneDrive', musicDirectory({
  home: fakeHome,
  platform: 'linux',
  exists: () => true,
}), path.join(fakeHome, 'Music'));

// ---------------------------------------------------------------------------
// Grid: multiple notes in one column
// ---------------------------------------------------------------------------
console.log('--- Grid chords ---');
const gridConfig = {
  gridWidth: 8,
  visibleColumns: 8,
  gridHeight: 14,
  tileMargin: 2,
  notes: Config.DEFAULTS ? Array(14).fill('C') : [],
  pitches: Array(14).fill('C4'),
  activeTime: 200,
};
const gridDeps = {
  'style/grid.scss': {},
  'data/Config': gridConfig,
  'data/Colors': {},
  'grid/Tile': function Tile(x, y, hover) {
    this.x = x;
    this.y = y;
    this._hovered = !!hover;
    this.draw = function () {};
    this.hover = function () { this._hovered = true; };
    this.unhover = function () { this._hovered = false; };
    this.isHovered = function () { return this._hovered; };
  },
  'grid/AI': function AI(tile) {
    this.tile = tile;
    this.dispose = function () {};
    this.isInColumn = function () { return false; };
    this.getRow = function () { return tile.y; };
    this.draw = function () {};
    this.move = function () {};
  },
  'tween.js': {
    Tween: function () {
      this.to = function () { return this; };
      this.onUpdate = function () { return this; };
      this.easing = function () { return this; };
      this.start = function () { return this; };
      this.stop = function () {};
    },
  },
};
function makeCanvasStub() {
  const context2d = {
    canvas: { width: 0, height: 0 },
    clearRect() {}, fillRect() {}, beginPath() {}, strokeRect() {},
    save() {}, restore() {}, translate() {},
    set fillStyle(value) {}, set strokeStyle(value) {}, set lineWidth(value) {},
    set globalAlpha(value) {},
  };
  return {
    style: {},
    scrollLeft: 0,
    getContext() { return context2d; },
    addEventListener() {},
    appendChild(child) { child.parentNode = this; },
    getBoundingClientRect() { return { left: 0, top: 0 }; },
    get offsetWidth() { return 400; },
    get offsetHeight() { return 400; },
  };
}
const gridContext = vm.createContext({
  console,
  Math,
  parseFloat,
  document: {
    createElement() { return makeCanvasStub(); },
  },
  window: { addEventListener() {} },
  requestAnimationFrame() {},
});
gridContext.define = function (names, factory) {
  gridContext.Grid = factory.apply(null, names.map((name) => gridDeps[name]));
};
vm.runInContext(read('grid/Grid.js'), gridContext);
const grid = new gridContext.Grid({ appendChild() {} });
grid.onNote = function () {};
check('scrollbar is outside note overlay', grid.scrollbar.parentNode, grid.element);
check('scrollbar hidden for short song', grid.scrollbar.style.display, 'none');
grid._addTile(2, 3);
grid._addTile(2, 7);
check('two notes in one column', grid.select(2).melody, [3, 7]);
grid._addTile(2, 3);
check('toggling one note off', grid.select(2).melody, [7]);
grid._addTile(2, 3); // one note that fits after shrinking, one that doesn't

console.log('--- Grid rebuild ---');
gridConfig.gridWidth = 16;
gridConfig.gridHeight = 5;
grid.rebuild();
check('columns after rebuild', grid._tiles.length, 16);
check('kept tiles that still fit', grid.select(2).melody, [3]); // row 7 no longer fits
gridConfig.gridWidth = 8;
gridConfig.gridHeight = 14;
grid.rebuild();

console.log('--- Horizontal scrolling ---');
gridConfig.gridWidth = 64;
gridConfig.visibleColumns = 32;
grid.rebuild();
check('scroll content width', grid.scrollContent.style.width, '800px');
check('tile CSS width', grid._tileCssWidth, 12.5);
check('scrollbar visible for long song', grid.scrollbar.style.display, 'block');
check('scrollbar thumb width', grid.thumb.style.width, '200px');
grid.scroller.scrollLeft = 200;
grid._onScroll();
check('scrollbar thumb follows scroll', grid.thumb.style.left, '100px');
const notesBeforeScrollbar = grid.serialize().flat().length;
grid._scrollbarDown({ clientX: 50, preventDefault() {}, stopPropagation() {} });
grid._scrollbarUp();
check('scrollbar does not place a note', grid.serialize().flat().length, notesBeforeScrollbar);
grid.scroller.scrollLeft = 50;
grid._onScroll();
check('click past scroll offset maps to column', grid._tileAtPosition(150, 0).x, 16);
grid.select(40);
check('playback scrolls into view', grid.scroller.scrollLeft > 0, true);
const scrolledTo = grid.scroller.scrollLeft;
grid.select(-1);
check('clearing highlight keeps scroll position', grid.scroller.scrollLeft, scrolledTo);
gridConfig.gridWidth = 8;
gridConfig.visibleColumns = 8;
grid.rebuild();
check('scrollbar hidden again', grid.scrollbar.style.display, 'none');

console.log('--- Sticky drag behavior ---');
grid._tiles.forEach((column) => { column.length = 0; });
grid._ai = [];
function eventAt(column, row, type) {
  return {
    type: type || 'mousedown',
    clientX: column * grid._tileCssWidth + grid._tileCssWidth / 2,
    clientY: row * (grid.tileHeight / 2) + (grid.tileHeight / 2) / 2,
    preventDefault() {},
  };
}
grid._addTile(1, 1);
grid._addTile(2, 1);
grid._addTile(3, 3);
grid._clicked(eventAt(1, 1));
check('drag starting on a note removes', grid._dragAction, 'remove');
grid._hover(eventAt(2, 1, 'mousemove'));
grid._hover(eventAt(3, 3, 'mousemove'));
check('remove drag clears every cell crossed', [1, 2, 3].map((c) => grid.select(c).melody.length), [0, 0, 0]);
grid._mouseUp({ preventDefault() {} });
check('drag action reset on mouseup', grid._dragAction, null);

grid._addTile(7, 2);
grid._clicked(eventAt(4, 2));
check('drag starting on empty cell adds', grid._dragAction, 'add');
grid._hover(eventAt(5, 2, 'mousemove'));
grid._hover(eventAt(6, 2, 'mousemove'));
grid._hover(eventAt(7, 2, 'mousemove'));
check('add drag fills empty cells', [4, 5, 6].map((c) => grid.select(c).melody), [[2], [2], [2]]);
check('add drag leaves existing notes alone', grid.select(7).melody, [2]);
grid._mouseUp({ preventDefault() {} });

console.log('--- Grid serialization ---');
grid._addTile(0, 0);
grid._addTile(0, 2);
grid._ai.push({
  tile: { y: 11 },
  isInColumn: function (column) { return column === 0; },
  getRow: function () { return 11; },
  dispose: function () {},
});
check('select includes ghost harmony', grid.select(0).harmony, [11]);
check('serialize keeps only placed rows', grid.serialize()[0], [0, 2]);
check('serialize ignores ghost harmony', grid.serialize()[0].indexOf(11), -1);
check('serialize has a column per step', grid.serialize().length, 8);
check('serialize keeps empty columns', grid.serialize()[1], []);

console.log('--- Grid load from imported MIDI ---');
const loadedTiles = grid.load([[0, 2], [], [7]]);
check('loaded tile count', loadedTiles, 3);
check('loaded columns', grid.serialize().slice(0, 3), [[0, 2], [], [7]]);
check('loaded ghosts', grid._ai.length, 3);
check('load resets direction', grid._direction, 'none');

// ---------------------------------------------------------------------------
// Player: chord playback and voice resizing
// ---------------------------------------------------------------------------
console.log('--- Player chords and rebuild ---');
const triggers = [];
const disposed = [];
const samplerAttacks = [];
function FakeSampler(urls, options) {
  this.urls = urls;
  this.options = options;
  this.pitch = 0;
}
FakeSampler.prototype.triggerAttack = function (name, time, velocity) {
  samplerAttacks.push({ name, pitch: this.pitch, time, velocity });
  return this;
};
FakeSampler.prototype.dispose = function () {};
function FakePolySynth(polyphony, voice) {
  this.polyphony = polyphony;
  this.voice = voice;
  this.set = function () { return this; };
  this.toMaster = function () { return this; };
  this.dispose = function () { disposed.push(polyphony); };
  this.triggerAttackRelease = function (note, duration) {
    triggers.push({ note, duration });
  };
}
const playerConfig = {
  gridHeight: 14,
  subdivision: '8n',
  noteToMidi: Config.noteToMidi,
  pitches: Array.from({ length: 14 }, (_, i) => `note${i}`),
};
const playerDeps = {
  'Tone/instrument/SimpleSynth': function () {},
  'Tone/core/Master': {},
  'data/Config': playerConfig,
  'Tone/core/Transport': { state: 'stopped' },
  'Tone/instrument/PolySynth': FakePolySynth,
  'data/Instruments': Instruments,
  'data/CustomSamples': CustomSamples,
  'Tone/instrument/Sampler': FakeSampler,
};
const playerContext = vm.createContext({ console, Math });
playerContext.define = function (names, factory) {
  playerContext.Player = factory.apply(null, names.map((name) => playerDeps[name]));
};
vm.runInContext(read('sound/Player.js'), playerContext);
const player = new playerContext.Player();
check('initial voice count', player.melodyPlayer.polyphony, 14);

player.play({ melody: [0, 4, 7], harmony: [2, 9] }, 0);
check('all notes in chord triggered', triggers.length, 5);
check('note durations', [...new Set(triggers.map((t) => t.duration))], ['8n']);

playerConfig.gridHeight = 36;
playerConfig.subdivision = '16n';
playerConfig.pitches = Array.from({ length: 36 }, (_, i) => `note${i}`);
player.rebuild();
check('disposed old synths', disposed, [14, 14]);
check('rebuilt melody voices', player.melodyPlayer.polyphony, 36);
check('rebuilt harmony voices', player.harmonyPlayer.polyphony, 36);

triggers.length = 0;
player.play({ melody: [0, 4, 7], harmony: [2, 9] }, 0);
check('chord still triggers every note', triggers.length, 5);
check('durations follow new subdivision', [...new Set(triggers.map((t) => t.duration))], ['16n']);

console.log('--- Player instrument selection ---');
playerConfig.instrument = 'strings';
player.rebuild();
check('preset keeps voice count', player.melodyPlayer.polyphony, 36);

playerConfig.instrument = 'custom';
playerConfig.customSamples = parsedSamples.samples;
player.rebuild();
check('custom player uses sampler voices', typeof player.melodyPlayer.voice, 'function');
samplerAttacks.length = 0;
const customVoice = new player.melodyPlayer.voice();
customVoice.triggerAttack({ note: 'E4', midi: 64 }, 0, 1);
check('custom sample repitch', samplerAttacks[0], {
  name: 'D4', pitch: 2, time: 0, velocity: 1,
});

playerConfig.instrument = 'marimba';
player.rebuild();
check('marimba player uses sampler voices', typeof player.melodyPlayer.voice, 'function');
samplerAttacks.length = 0;
const marimbaVoice = new player.melodyPlayer.voice();
marimbaVoice.triggerAttack({ note: 'C4', midi: 60 }, 0, 1);
check('marimba sample root', samplerAttacks[0].name, 'C3');
check('marimba sample repitch', samplerAttacks[0].pitch, 12);

playerConfig.instrument = 'cml';
playerConfig.customSamples = [];
player.rebuild();

// ---------------------------------------------------------------------------
// Exporter: MIDI bytes, WAV encoding, and base64
// ---------------------------------------------------------------------------
console.log('--- Exporter note events ---');
const exporterConfig = {
  noteToMidi: Config.noteToMidi,
};
const scheduled = [];
const sampleStarts = [];
function FakeOscillator() {
  this.type = '';
  this.frequency = { value: 0 };
  this.connect = function () {};
  this.start = function (time) {
    scheduled.push({ kind: 'start', time, freq: this.frequency.value, type: this.type });
  };
  this.stop = function (time) { scheduled.push({ kind: 'stop', time }); };
}
function FakeGain() {
  this.gain = {
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  };
  this.connect = function () {};
}
function FakeOfflineAudioContext(channels, frames, rate) {
  this.channels = channels;
  this.frames = frames;
  this.rate = rate;
  this.destination = {};
}
FakeOfflineAudioContext.prototype.createOscillator = function () { return new FakeOscillator(); };
FakeOfflineAudioContext.prototype.createGain = function () { return new FakeGain(); };
FakeOfflineAudioContext.prototype.decodeAudioData = function (data, success) {
  success({
    length: 1,
    numberOfChannels: 1,
    sampleRate: this.rate,
    getChannelData: function () { return new Float32Array(1); },
  });
};
FakeOfflineAudioContext.prototype.createBufferSource = function () {
  return {
    buffer: null,
    playbackRate: { value: 1 },
    connect: function () {},
    start: function (time) {
      sampleStarts.push({ time, rate: this.playbackRate.value });
    },
    stop: function () {},
  };
};
FakeOfflineAudioContext.prototype.startRendering = function () {
  return Promise.resolve({
    numberOfChannels: this.channels,
    sampleRate: this.rate,
    length: this.frames,
    getChannelData: function () { return new Float32Array(this.frames); }.bind(this),
  });
};
const exporterContext = vm.createContext({
  console, Math, Promise,
  btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
  atob: (str) => Buffer.from(str, 'base64').toString('binary'),
  OfflineAudioContext: FakeOfflineAudioContext,
});
exporterContext.define = function (names, factory) {
  exporterContext.Exporter = factory.apply(null, names.map((name) => {
    if (name === 'data/Config') return exporterConfig;
    if (name === 'data/Instruments') return Instruments;
    if (name === 'data/CustomSamples') return CustomSamples;
    return undefined;
  }));
};
vm.runInContext(read('sound/Exporter.js'), exporterContext);
const Exporter = exporterContext.Exporter;

// Eight pitches from C4 (row 7) to C5 (row 0).
const exportSettings = {
  bars: 1,
  beatsPerBar: 4,
  subdivisions: 2,
  pitches: ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'],
};
const exportColumns = [[0, 2], [], [7], []];
const notes = Exporter.getNotes(exportColumns, exportSettings, 120);
check('exported note count', notes.length, 3);
check('top row maps to C5', notes[0].midi, 72);
check('row 2 maps to A4', notes[1].midi, 69);
check('bottom row maps to C4', notes[2].midi, 60);
check('step duration at 120 BPM', notes[0].duration, 0.25);
check('step 2 start time', notes[2].start, 0.5);
check('A4 frequency', Math.round(Exporter.midiToFrequency(69)), 440);

function read16(bytes, offset) { return (bytes[offset] << 8) | bytes[offset + 1]; }
function read32(bytes, offset) {
  return (bytes[offset] * 0x1000000) + (bytes[offset + 1] << 16)
    + (bytes[offset + 2] << 8) + bytes[offset + 3];
}
function readInt16(bytes, offset) {
  const value = read16(bytes, offset);
  return value >= 0x8000 ? value - 0x10000 : value;
}
function read16le(bytes, offset) { return bytes[offset] | (bytes[offset + 1] << 8); }
function read32le(bytes, offset) {
  return bytes[offset] + (bytes[offset + 1] << 8)
    + (bytes[offset + 2] << 16) + (bytes[offset + 3] * 0x1000000);
}
function readInt16le(bytes, offset) {
  const value = read16le(bytes, offset);
  return value >= 0x8000 ? value - 0x10000 : value;
}
function asAscii(bytes, offset, length) {
  return bytes.slice(offset, offset + length).map((code) => String.fromCharCode(code)).join('');
}
function parseMidi(bytes) {
  let pos = 22;
  let tick = 0;
  const events = [];
  function readVlq() {
    let value = 0;
    let byte;
    do {
      byte = bytes[pos++];
      value = (value << 7) | (byte & 0x7f);
    } while (byte & 0x80);
    return value;
  }
  while (pos < bytes.length) {
    tick += readVlq();
    const status = bytes[pos++];
    if (status === 0xff) {
      const type = bytes[pos++];
      const length = readVlq();
      events.push({ tick, status, type, data: bytes.slice(pos, pos + length) });
      pos += length;
    } else {
      events.push({ tick, status, data: [bytes[pos++], bytes[pos++]] });
    }
  }
  return events;
}

console.log('--- Exporter MIDI file ---');
const midi = Array.from(Exporter.writeMidi(exportColumns, exportSettings, 120));
check('MIDI header', asAscii(midi, 0, 4), 'MThd');
check('MIDI header length', read32(midi, 4), 6);
check('MIDI format 0', read16(midi, 8), 0);
check('MIDI track count', read16(midi, 10), 1);
check('MIDI ticks per quarter', read16(midi, 12), 480);
check('MIDI track header', asAscii(midi, 14, 4), 'MTrk');
check('MIDI track length', read32(midi, 18), midi.length - 22);

const midiEvents = parseMidi(midi);
const tempoEvent = midiEvents.find((event) => event.type === 0x51);
check('tempo meta event', Array.from(tempoEvent.data), [0x07, 0xa1, 0x20]);
const timeSignatureEvent = midiEvents.find((event) => event.type === 0x58);
check('time signature meta event', Array.from(timeSignatureEvent.data), [4, 2, 24, 8]);
const noteOns = midiEvents.filter((event) => event.status === 0x90);
const noteOffs = midiEvents.filter((event) => event.status === 0x80);
check('MIDI note-on pitches', noteOns.map((event) => event.data[0]), [72, 69, 60]);
check('MIDI note-on ticks', noteOns.map((event) => event.tick), [0, 0, 480]);
check('MIDI note-off ticks', noteOffs.map((event) => event.tick), [240, 240, 720]);
check('MIDI end of track', midiEvents[midiEvents.length - 1].type, 0x2f);

const longColumns = Array.from({ length: 100 }, () => []);
longColumns[80] = [0];
const longNoteOn = parseMidi(Array.from(Exporter.writeMidi(longColumns, exportSettings, 120)))
  .find((event) => event.status === 0x90);
check('multi-byte delta time', longNoteOn.tick, 80 * 240);

console.log('--- Exporter WAV file ---');
const fakeAudioBuffer = {
  numberOfChannels: 1,
  sampleRate: 44100,
  length: 4,
  getChannelData: function () { return new Float32Array([0, 0.5, -0.5, 1]); },
};
const wav = Array.from(Exporter.encodeWav(fakeAudioBuffer));
check('WAV RIFF header', asAscii(wav, 0, 4), 'RIFF');
check('WAV type', asAscii(wav, 8, 4), 'WAVE');
check('WAV fmt chunk', asAscii(wav, 12, 4), 'fmt ');
check('WAV data chunk', asAscii(wav, 36, 4), 'data');
check('WAV PCM format', read16le(wav, 20), 1);
check('WAV channel count', read16le(wav, 22), 1);
check('WAV sample rate', read32le(wav, 24), 44100);
check('WAV bits per sample', read16le(wav, 34), 16);
check('WAV data size', read32le(wav, 40), 8);
check('WAV total length', wav.length, 52);
check('WAV first sample', readInt16le(wav, 44), 0);
check('WAV loudest sample', readInt16le(wav, 44 + 6), 32767);

console.log('--- Exporter offline rendering ---');
// The default is Marimba (sample path), so ask for CML explicitly to cover the
// oscillator renderer as well.
Exporter.renderWav(exportColumns, exportSettings, 120, { instrument: 'cml' });
check('scheduled oscillators', scheduled.filter((event) => event.kind === 'start').length, 3);
check('scheduled oscillator frequency', Math.round(scheduled[0].freq), 523);
check('scheduled oscillator type', scheduled[0].type, 'triangle');
// Bundled sample instruments decode their C3 note and repitch it for each
// placed note. C5 (MIDI 72) is two octaves above the C3 root, so its rate is 4.
const sampleExport = Exporter.renderWav(exportColumns, exportSettings, 120, {
  instrument: 'marimba',
});

console.log('--- Exporter base64 ---');
check('base64 bytes', Exporter.toBase64(new Uint8Array([0, 1, 2, 255])), 'AAEC/w==');
check('base64 chunking', Exporter.toBase64(new Uint8Array(70000).fill(65)).length, 93336);

// ---------------------------------------------------------------------------
// MidiImporter: parse, settings inference, and grid placement
// ---------------------------------------------------------------------------
console.log('--- MIDI importer ---');
const importerConfig = {
  noteToMidi: Config.noteToMidi,
  SCALE_INTERVALS: Config.SCALE_INTERVALS,
};
const importerContext = vm.createContext({ console, Math, parseInt, isNaN, isFinite });
importerContext.define = function (names, factory) {
  importerContext.MidiImporter = factory.apply(null,
    names.map((name) => (name === 'data/Config' ? importerConfig : undefined)));
};
vm.runInContext(read('sound/MidiImporter.js'), importerContext);
const MidiImporter = importerContext.MidiImporter;

const parsedMidi = MidiImporter.parse(midi);
check('importer format', parsedMidi.format, 0);
check('importer ticks per quarter', parsedMidi.ticksPerQuarter, 480);
check('importer tempo', Math.round(parsedMidi.tempo), 120);
check('importer time signature', parsedMidi.timeSignature, { numerator: 4, denominator: 4 });
check('importer note count', parsedMidi.notes.length, 3);
check('importer pitches', parsedMidi.notes.map((note) => note.midi), [69, 72, 60]);
check('importer note starts', parsedMidi.notes.map((note) => note.startTick), [0, 0, 480]);
check('importer note ends', parsedMidi.notes.map((note) => note.endTick), [240, 240, 720]);

const fit = MidiImporter.fitSettings(parsedMidi, Config.DEFAULTS);
check('fit settings', fit.settings, {
  bars: 1, beatsPerBar: 4, subdivisions: 2,
  scale: 'major', startNote: 'C4', octaves: 2,
});
check('fit tempo', Math.round(fit.tempo), 120);
const mapped = MidiImporter.toColumns(parsedMidi, fit.settings);
check('mapped MIDI columns', mapped.columns, [[6, 8], [], [13], [], [], [], [], []]);
check('mapped note count', mapped.loaded, 3);
check('mapped dropped notes', mapped.dropped, 0);

function pushVlq(bytes, value) {
  let buffer = value & 0x7f;
  while ((value >>= 7)) {
    buffer = (buffer << 8) | ((value & 0x7f) | 0x80);
  }
  for (;;) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) {
      buffer >>= 8;
    } else {
      break;
    }
  }
}
function write16(bytes, value) { bytes.push((value >>> 8) & 0xff, value & 0xff); }
function write32(bytes, value) {
  bytes.push((value >>> 24) & 0xff, (value >>> 16) & 0xff,
    (value >>> 8) & 0xff, value & 0xff);
}
function makeMidi(tracks, ppq) {
  const bytes = [];
  for (const code of 'MThd') { bytes.push(code.charCodeAt(0)); }
  write32(bytes, 6);
  write16(bytes, 0);
  write16(bytes, tracks.length);
  write16(bytes, ppq);
  for (const track of tracks) {
    for (const code of 'MTrk') { bytes.push(code.charCodeAt(0)); }
    write32(bytes, track.length);
    for (const byte of track) { bytes.push(byte); }
  }
  return bytes;
}

// Status bytes omitted after the first note-on exercise running status, and
// velocity 0 exercises note-off encoded as note-on.
const runningTrack = [];
pushVlq(runningTrack, 0);
runningTrack.push(0xff, 0x51, 0x03, 0x07, 0xa1, 0x20);
pushVlq(runningTrack, 0);
runningTrack.push(0x90, 60, 100);
pushVlq(runningTrack, 240);
runningTrack.push(62, 100);
pushVlq(runningTrack, 240);
runningTrack.push(60, 0);
pushVlq(runningTrack, 0);
runningTrack.push(62, 0);
pushVlq(runningTrack, 0);
runningTrack.push(0xff, 0x2f, 0);
const parsedRunning = MidiImporter.parse(makeMidi([runningTrack], 480));
check('running-status pitches', parsedRunning.notes.map((note) => note.midi), [60, 62]);
check('running-status end ticks', parsedRunning.notes.map((note) => note.endTick), [480, 480]);

const runningFit = MidiImporter.fitSettings(parsedRunning, Config.DEFAULTS);
check('running-status subdivision fit', runningFit.settings.subdivisions, 2);
check('running-status pitch fit', runningFit.settings.octaves, 1);
const runningMapped = MidiImporter.toColumns(parsedRunning, runningFit.settings);
check('sustained note fills each step', runningMapped.columns,
  [[6], [5, 6], [], [], [], [], [], []]);

let invalidError = '';
try {
  MidiImporter.parse([1, 2, 3, 4]);
} catch (error) {
  invalidError = error.message;
}
check('invalid MIDI rejected', /not a MIDI file/.test(invalidError), true);

Promise.resolve(sampleExport).then(function () {
  check('sample export starts', sampleStarts.length, 3);
  check('sample export repitch', sampleStarts[0].rate, 4);
}).catch(function (error) {
  check('sample export rendered', error && error.message ? error.message : String(error), '');
}).then(function () {
  if (failures) {
    console.error(`\n${failures} check(s) failed.`);
    process.exit(1);
  }
  console.log('\nAll Song Maker checks passed.');
});
