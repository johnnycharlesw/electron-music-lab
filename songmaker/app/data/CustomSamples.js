/**
 * Helpers for user-supplied instrument samples.
 *
 * Sample filenames should start with a note name, e.g. C4.wav, Cs4.wav,
 * C#4.mp3 or Db4.ogg. Any additional text after the note is ignored. Missing
 * notes are filled by repitching the closest supplied sample.
 */

define(function() {

	var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
	var SEMITONES = {
		'C': 0, 'C#': 1, 'Db': 1,
		'D': 2, 'D#': 3, 'Eb': 3,
		'E': 4, 'F': 5, 'F#': 6, 'Gb': 6,
		'G': 7, 'G#': 8, 'Ab': 8,
		'A': 9, 'A#': 10, 'Bb': 10, 'B': 11,
	};
	var MIME_TYPES = {
		wav: 'audio/wav',
		mp3: 'audio/mpeg',
		ogg: 'audio/ogg',
		m4a: 'audio/mp4',
		aiff: 'audio/aiff',
		aif: 'audio/aiff',
		flac: 'audio/flac',
	};

	function parseName(fileName) {
		var match = /^([A-Ga-g])([#bs]?)(-?\d+)(?:[^0-9]|$)/.exec(String(fileName || ''));
		if (!match) {
			return null;
		}
		var accidental = match[2] === 's' ? '#' : match[2];
		var letter = match[1].toUpperCase();
		var name = letter + accidental;
		var semitone = SEMITONES[name];
		if (typeof semitone !== 'number') {
			return null;
		}
		var octave = parseInt(match[3], 10);
		var midi = (octave + 1) * 12 + semitone;
		return {
			note: NOTE_NAMES[midi % 12] + octave,
			midi: midi,
		};
	}

	function mimeType(fileName) {
		var match = /\.([a-z0-9]+)$/i.exec(String(fileName || ''));
		var extension = match ? match[1].toLowerCase() : '';
		return MIME_TYPES[extension] || 'audio/wav';
	}

	/** Turn native/browser file results into samples usable by Player/Exporter. */
	function fromFiles(files) {
		var samples = [];
		var skipped = [];
		for (var i = 0; i < files.length; i++) {
			var file = files[i];
			var parsed = parseName(file.name);
			if (!parsed || typeof file.data !== 'string' || !file.data.length) {
				if (file && file.name) {
					skipped.push(file.name);
				}
				continue;
			}
			samples.push({
				name: file.name,
				note: parsed.note,
				midi: parsed.midi,
				url: 'data:' + mimeType(file.name) + ';base64,' + file.data,
			});
		}
		if (!samples.length) {
			throw new Error('Name sample files like C4.wav, C#4.mp3 or Db4.ogg.');
		}
		samples.sort(function(a, b) { return a.midi - b.midi; });
		return { samples: samples, skipped: skipped };
	}

	/** Find the sample requiring the smallest pitch shift for a target note. */
	function closest(samples, midi) {
		var best = null;
		for (var i = 0; i < samples.length; i++) {
			var delta = Math.abs(samples[i].midi - midi);
			if (!best || delta < best.delta) {
				best = { sample: samples[i], delta: delta };
			}
		}
		return best ? best.sample : null;
	}

	return {
		parseName: parseName,
		fromFiles: fromFiles,
		closest: closest,
	};
});
