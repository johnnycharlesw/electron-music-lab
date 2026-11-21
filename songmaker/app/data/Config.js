/**
 * Copyright 2016 Google Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

define(function() {

	var SCALES = {
		'major' : [0, 2, 4, 5, 7, 9, 11],
		'pentatonic' : [0, 2, 4, 7, 9],
		'chromatic' : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
	};

	var SEMITONES = {
		'C' : 0, 'C#' : 1, 'Db' : 1,
		'D' : 2, 'D#' : 3, 'Eb' : 3,
		'E' : 4, 'F' : 5, 'F#' : 6, 'Gb' : 6,
		'G' : 7, 'G#' : 8, 'Ab' : 8,
		'A' : 9, 'A#' : 10, 'Bb' : 10, 'B' : 11,
	};

	var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

	var LIMITS = {
		'bars' : { min: 1, max: 16, defaultValue: 4 },
		'beatsPerBar' : { min: 2, max: 7, defaultValue: 4 },
		'subdivisions' : { min: 1, max: 4, defaultValue: 2 },
		'octaves' : { min: 1, max: 3, defaultValue: 2 },
	};

	var SCALE_NAMES = ['major', 'pentatonic', 'chromatic'];
	var START_NOTES = ['C3', 'C4', 'C5']; // C4 is Middle C
	var INSTRUMENT_NAMES = ['marimba', 'piano', 'strings', 'woodwind', 'synth', 'cml', 'custom'];

	// Show roughly four bars at a time at the default beat/subdivision density.
	// Longer songs keep the same tile size and become horizontally scrollable.
	var VISIBLE_COLUMNS = 4 * LIMITS.beatsPerBar.defaultValue * LIMITS.subdivisions.defaultValue;

	var DEFAULTS = {
		'bars' : LIMITS.bars.defaultValue,
		'beatsPerBar' : LIMITS.beatsPerBar.defaultValue,
		'subdivisions' : LIMITS.subdivisions.defaultValue,
		'scale' : 'major',
		'startNote' : 'C4',
		'octaves' : LIMITS.octaves.defaultValue,
		'instrument' : 'marimba',
	};

	function clamp(value, limit) {
		var num = parseInt(value, 10);
		if (isNaN(num)) {
			return limit.defaultValue;
		}
		return Math.max(limit.min, Math.min(limit.max, num));
	}

	function noteToMidi(name) {
		var match = /^([A-G][#b]?)(-?\d)$/.exec(name);
		if (!match) {
			return 60;
		}
		return (parseInt(match[2], 10) + 1) * 12 + SEMITONES[match[1]];
	}

	function midiToName(midi) {
		return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
	}

	var Config = {
		'tileMargin' : 2,
		'activeTime' : 200,
		'LIMITS' : LIMITS,
		'SCALES' : SCALE_NAMES,
		'SCALE_INTERVALS' : SCALES,
		'START_NOTES' : START_NOTES,
		'INSTRUMENTS' : INSTRUMENT_NAMES,
		'DEFAULTS' : DEFAULTS,
		'settings' : {},
		'noteToMidi' : noteToMidi,
	};

	Config.applySettings = function(values) {
		values = values || {};
		var settings = {
			'bars' : clamp(values.bars, LIMITS.bars),
			'beatsPerBar' : clamp(values.beatsPerBar, LIMITS.beatsPerBar),
			'subdivisions' : [1, 2, 4].indexOf(parseInt(values.subdivisions, 10)) !== -1
				? parseInt(values.subdivisions, 10) : LIMITS.subdivisions.defaultValue,
			'scale' : SCALE_NAMES.indexOf(values.scale) !== -1 ? values.scale : DEFAULTS.scale,
			'startNote' : START_NOTES.indexOf(values.startNote) !== -1 ? values.startNote : DEFAULTS.startNote,
			'octaves' : clamp(values.octaves, LIMITS.octaves),
			'instrument' : INSTRUMENT_NAMES.indexOf(values.instrument) !== -1
				? values.instrument : DEFAULTS.instrument,
		};

		var intervals = SCALES[settings.scale];
		var startMidi = noteToMidi(settings.startNote);
		var pitches = [];
		for (var octave = 0; octave < settings.octaves; octave++) {
			for (var i = 0; i < intervals.length; i++) {
				pitches.push(midiToName(startMidi + octave * 12 + intervals[i]));
			}
		}

		settings.gridWidth = settings.bars * settings.beatsPerBar * settings.subdivisions;
		settings.visibleColumns = Math.min(settings.gridWidth, VISIBLE_COLUMNS);
		settings.gridHeight = pitches.length;
		settings.subdivision = settings.subdivisions === 1 ? '4n'
			: settings.subdivisions === 2 ? '8n' : '16n';
		settings.pitches = pitches;
		settings.notes = pitches.map(function(pitch) {
			return pitch.replace(/\d+$/, '');
		});

		Config.settings = settings;
		Config.bars = settings.bars;
		Config.beatsPerBar = settings.beatsPerBar;
		Config.subdivisions = settings.subdivisions;
		Config.scale = settings.scale;
		Config.startNote = settings.startNote;
		Config.octaves = settings.octaves;
		Config.gridWidth = settings.gridWidth;
		Config.visibleColumns = settings.visibleColumns;
		Config.gridHeight = settings.gridHeight;
		Config.subdivision = settings.subdivision;
		Config.pitches = settings.pitches;
		Config.notes = settings.notes;
		Config.instrument = settings.instrument;
		Config.customSamples = values.customSamples || [];
		return settings;
	};

	Config.applySettings(DEFAULTS);

	return Config;
});
