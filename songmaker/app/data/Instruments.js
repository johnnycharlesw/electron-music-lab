/**
 * Song-wide instrument presets.
 *
 * Sample instruments use one bundled C3 note and repitch it across the grid;
 * synth presets are shared by the live Player and the offline WAV Exporter.
 * The custom entry is handled by CustomSamples instead of a built-in preset.
 */

define([
	'../../audio/marimba-c.wav',
	'../../audio/piano-c.wav',
	'../../audio/strings-c.wav',
	'../../audio/woodwind-c.wav',
	'../../audio/synth-c.wav',
], function(marimbaUrl, pianoUrl, stringsUrl, woodwindUrl, synthUrl) {

	function c3Sample(name, url) {
		return [{
			name: name,
			note: 'C3',
			midi: 48,
			url: url,
		}];
	}

	var LIST = [
		{
			id: 'marimba',
			label: 'Marimba',
			kind: 'sample',
			samples: c3Sample('marimba-c.wav', marimbaUrl),
			tone: null,
			exportVoice: null,
		},
		{
			id: 'piano',
			label: 'Piano',
			kind: 'sample',
			samples: c3Sample('piano-c.wav', pianoUrl),
			tone: null,
			exportVoice: null,
		},
		{
			id: 'strings',
			label: 'Strings',
			kind: 'sample',
			samples: c3Sample('strings-c.wav', stringsUrl),
			tone: null,
			exportVoice: null,
		},
		{
			id: 'woodwind',
			label: 'Woodwind',
			kind: 'sample',
			samples: c3Sample('woodwind-c.wav', woodwindUrl),
			tone: null,
			exportVoice: null,
		},
		{
			id: 'synth',
			label: 'Synth',
			kind: 'sample',
			samples: c3Sample('synth-c.wav', synthUrl),
			tone: null,
			exportVoice: null,
		},
		{
			// The original Song Maker voice, kept as a selectable instrument.
			id: 'cml',
			label: 'CML Melody Maker',
			kind: 'synth',
			tone: {
				volume: -4,
				oscillator: { type: 'triangle17' },
				envelope: { attack: 0.01, decay: 0.1, sustain: 0.2, release: 1.7 },
			},
			exportVoice: {
				type: 'triangle', attack: 0.01, decay: 0.1, sustain: 0.2, release: 1.7,
			},
		},
		{
			id: 'custom',
			label: 'Custom',
			kind: 'custom',
			tone: null,
			exportVoice: null,
		},
	];

	var DEFAULT_ID = 'marimba';

	function find(id) {
		for (var i = 0; i < LIST.length; i++) {
			if (LIST[i].id === id) {
				return LIST[i];
			}
		}
		return null;
	}

	function options() {
		var result = [];
		for (var i = 0; i < LIST.length; i++) {
			result.push([LIST[i].id, LIST[i].label]);
		}
		return result;
	}

	return {
		LIST: LIST,
		DEFAULT_ID: DEFAULT_ID,
		find: find,
		options: options,
	};
});
