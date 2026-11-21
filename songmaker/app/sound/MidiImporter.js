/**
 * Read a Standard MIDI File (the format Chrome Music Lab exports) and turn its
 * notes back into Song Maker grid steps.
 *
 * The parser handles format 0/1 files, variable-length quantities, running
 * status, note-on velocity 0 as note-off, and the tempo/time-signature meta
 * events. `fitSettings` chooses the closest Song Maker settings so the imported
 * pitches and rhythm fit, and `toColumns` maps notes onto grid rows/columns.
 */

define(['data/Config'], function(Config) {

	var SUBDIVISIONS = [1, 2, 4];
	var SCALE_ORDER = ['major', 'pentatonic', 'chromatic'];
	var START_ORDER = ['C3', 'C4', 'C5'];
	var FALLBACK_INTERVALS = {
		'major': [0, 2, 4, 5, 7, 9, 11],
		'pentatonic': [0, 2, 4, 7, 9],
		'chromatic': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
	};

	function asBytes(input) {
		if (input instanceof Uint8Array) {
			return input;
		}
		if (Array.isArray(input)) {
			return new Uint8Array(input);
		}
		if (input && input.buffer && typeof input.byteLength === 'number') {
			return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
		}
		throw new Error('This file is not readable MIDI data.');
	}

	function read16(bytes, offset) {
		return (bytes[offset] << 8) | bytes[offset + 1];
	}

	function read32(bytes, offset) {
		return (bytes[offset] * 0x1000000) + (bytes[offset + 1] << 16)
			+ (bytes[offset + 2] << 8) + bytes[offset + 3];
	}

	function ascii(bytes, offset, length) {
		var text = '';
		for (var i = 0; i < length; i++) {
			text += String.fromCharCode(bytes[offset + i]);
		}
		return text;
	}

	function readVariable(bytes, state) {
		var value = 0;
		var byte;
		var count = 0;
		do {
			if (state.pos >= state.end) {
				throw new Error('The MIDI file ends in the middle of an event.');
			}
			byte = bytes[state.pos++];
			value = (value << 7) | (byte & 0x7f);
			if (++count > 4) {
				throw new Error('Invalid MIDI delta time.');
			}
		} while (byte & 0x80);
		return value;
	}

	function readChunks(bytes, start, count) {
		var tracks = [];
		var pos = start;
		while (pos + 8 <= bytes.length && tracks.length < count) {
			var id = ascii(bytes, pos, 4);
			var length = read32(bytes, pos + 4);
			var dataStart = pos + 8;
			var dataEnd = dataStart + length;
			if (dataEnd > bytes.length) {
				throw new Error('The MIDI file has a truncated track.');
			}
			if (id === 'MTrk') {
				tracks.push({ start: dataStart, end: dataEnd });
			}
			pos = dataEnd;
		}
		if (tracks.length < count) {
			throw new Error('The MIDI file is missing a track.');
		}
		return tracks;
	}

	function noteKey(status, note) {
		return ((status & 0x0f) << 8) | note;
	}

	function pushNote(state, start, endTick) {
		state.notes.push({
			midi: start.midi,
			startTick: start.startTick,
			endTick: Math.max(endTick, start.startTick + 1),
			velocity: start.velocity,
			channel: start.channel,
			track: start.track,
		});
	}

	function parseTrack(bytes, track, trackIndex, state) {
		var tick = 0;
		var runningStatus = null;
		var cursor = { pos: track.start, end: track.end };

		while (cursor.pos < track.end) {
			tick += readVariable(bytes, cursor);
			if (cursor.pos >= track.end) {
				throw new Error('The MIDI track ends in the middle of an event.');
			}

			var status = bytes[cursor.pos];
			if (status & 0x80) {
				cursor.pos++;
				// Meta and system messages cancel running status; channel
				// messages keep it for the next event.
				runningStatus = status < 0xf0 ? status : null;
			} else if (runningStatus !== null) {
				status = runningStatus;
			} else {
				throw new Error('Invalid MIDI event with no status byte.');
			}

			var type = status & 0xf0;

			if (status === 0xff) {
				var metaType = bytes[cursor.pos++];
				var metaLength = readVariable(bytes, cursor);
				var metaStart = cursor.pos;
				cursor.pos += metaLength;
				if (cursor.pos > track.end) {
					throw new Error('The MIDI file has a truncated meta event.');
				}
				if (metaType === 0x51 && metaLength >= 3 && state.tempo === null) {
					var micros = (bytes[metaStart] << 16)
						| (bytes[metaStart + 1] << 8) | bytes[metaStart + 2];
					if (micros > 0) {
						state.tempo = 60000000 / micros;
					}
				} else if (metaType === 0x58 && metaLength >= 2 && !state.timeSignature) {
					state.timeSignature = {
						numerator: bytes[metaStart],
						denominator: Math.pow(2, bytes[metaStart + 1]),
					};
				} else if (metaType === 0x2f) {
					state.endTick = Math.max(state.endTick, tick);
				}
				continue;
			}

			if (status === 0xf0 || status === 0xf7) {
				cursor.pos += readVariable(bytes, cursor);
				if (cursor.pos > track.end) {
					throw new Error('The MIDI file has a truncated system event.');
				}
				continue;
			}

			if (type === 0x80 || type === 0x90) {
				var note = bytes[cursor.pos++];
				var velocity = bytes[cursor.pos++];
				if (cursor.pos > track.end) {
					throw new Error('The MIDI file has a truncated note event.');
				}
				var key = noteKey(status, note);
				var pending = state.active[key] || (state.active[key] = []);
				if (type === 0x90 && velocity > 0) {
					if (pending.length) {
						// A repeated note implicitly ends the previous one.
						pushNote(state, pending.shift(), tick);
					}
					pending.push({
						midi: note,
						startTick: tick,
						velocity: velocity,
						channel: status & 0x0f,
						track: trackIndex,
					});
				} else if (pending.length) {
					pushNote(state, pending.shift(), tick);
				}
				continue;
			}

			if (type === 0xa0 || type === 0xb0 || type === 0xe0) {
				cursor.pos += 2;
			} else if (type === 0xc0 || type === 0xd0) {
				cursor.pos += 1;
			} else {
				throw new Error('Unsupported MIDI status byte: 0x' + status.toString(16));
			}
			if (cursor.pos > track.end) {
				throw new Error('The MIDI file has a truncated channel event.');
			}
		}

		state.endTick = Math.max(state.endTick, tick);
	}

	function parse(input) {
		var bytes = asBytes(input);
		if (bytes.length < 14 || ascii(bytes, 0, 4) !== 'MThd') {
			throw new Error('This is not a MIDI file.');
		}
		var headerLength = read32(bytes, 4);
		if (headerLength < 6 || bytes.length < 8 + headerLength) {
			throw new Error('The MIDI file has an invalid header.');
		}

		var format = read16(bytes, 8);
		var trackCount = read16(bytes, 10);
		var division = read16(bytes, 12);
		if (format > 2 || trackCount < 1) {
			throw new Error('The MIDI file has an unsupported layout.');
		}
		if (!division) {
			throw new Error('The MIDI file has an invalid time division.');
		}
		if (division & 0x8000) {
			throw new Error('SMPTE-timed MIDI files are not supported.');
		}

		var tracks = readChunks(bytes, 8 + headerLength, trackCount);
		var state = {
			notes: [],
			active: {},
			tempo: null,
			timeSignature: null,
			endTick: 0,
		};

		for (var i = 0; i < tracks.length; i++) {
			parseTrack(bytes, tracks[i], i, state);
		}
		for (var key in state.active) {
			if (state.active.hasOwnProperty(key)) {
				var pending = state.active[key];
				while (pending.length) {
					pushNote(state, pending.shift(), state.endTick);
				}
			}
		}

		state.notes.sort(function(a, b) {
			return a.startTick - b.startTick || a.midi - b.midi;
		});

		return {
			format: format,
			tracks: trackCount,
			ticksPerQuarter: division,
			tempo: state.tempo,
			timeSignature: state.timeSignature,
			endTick: state.endTick,
			notes: state.notes,
		};
	}

	function intervalsFor(scale) {
		var intervals = (Config.SCALE_INTERVALS && Config.SCALE_INTERVALS[scale])
			|| FALLBACK_INTERVALS[scale];
		return intervals || FALLBACK_INTERVALS.major;
	}

	function pitchNumbers(values) {
		var start = Config.noteToMidi(values.startNote);
		var intervals = intervalsFor(values.scale);
		var result = [];
		for (var octave = 0; octave < values.octaves; octave++) {
			for (var i = 0; i < intervals.length; i++) {
				result.push(start + octave * 12 + intervals[i]);
			}
		}
		return result;
	}

	function uniqueNotes(parsed) {
		var result = [];
		for (var i = 0; i < parsed.notes.length; i++) {
			var midi = parsed.notes[i].midi;
			if (result.indexOf(midi) === -1) {
				result.push(midi);
			}
		}
		return result;
	}

	function compareScores(a, b) {
		for (var i = 0; i < a.length; i++) {
			if (a[i] !== b[i]) {
				return a[i] - b[i];
			}
		}
		return 0;
	}

	function fitTiming(parsed, current, beatsPerBar) {
		var notes = parsed.notes;
		var toleranceTicks = parsed.ticksPerQuarter / 64;
		var best = null;

		for (var i = 0; i < SUBDIVISIONS.length; i++) {
			var subdivision = SUBDIVISIONS[i];
			var stepTicks = parsed.ticksPerQuarter / subdivision;
			var totalSteps = Math.ceil(parsed.endTick / stepTicks);
			var bars = Math.max(1, Math.ceil(totalSteps / (beatsPerBar * subdivision)));
			var offGrid = 0;
			var errorSum = 0;
			var maxError = 0;

			for (var j = 0; j < notes.length; j++) {
				var note = notes[j];
				var startStep = Math.round(note.startTick / stepTicks);
				var endStep = Math.round(note.endTick / stepTicks);
				var startError = Math.abs(note.startTick - startStep * stepTicks);
				var endError = Math.abs(note.endTick - endStep * stepTicks);
				if (startError > toleranceTicks || endError > toleranceTicks) {
					offGrid++;
				}
				errorSum += startError + endError;
				maxError = Math.max(maxError, startError, endError);
			}

			var candidate = {
				subdivisions: subdivision,
				stepTicks: stepTicks,
				bars: Math.max(1, Math.min(16, bars)),
				totalSteps: totalSteps,
				droppedSteps: Math.max(0, totalSteps - 16 * beatsPerBar * subdivision),
				score: [offGrid, bars > 16 ? 1 : 0, errorSum, maxError, subdivision],
			};
			if (!best || compareScores(candidate.score, best.score) < 0) {
				best = candidate;
			}
		}

		// Avoid an undefined result for empty files.
		return best || {
			subdivisions: 2,
			stepTicks: parsed.ticksPerQuarter / 2,
			bars: 1,
			totalSteps: 0,
			droppedSteps: 0,
			score: [0, 0, 0, 0, 2],
		};
	}

	function fitPitchSettings(parsed, current) {
		current = current || {};
		var notes = uniqueNotes(parsed);
		if (!notes.length) {
			return {
				scale: current.scale || 'major',
				startNote: current.startNote || 'C4',
				octaves: current.octaves || 2,
			};
		}

		var candidates = [];
		for (var scaleIndex = 0; scaleIndex < SCALE_ORDER.length; scaleIndex++) {
			var scale = SCALE_ORDER[scaleIndex];
			for (var startIndex = 0; startIndex < START_ORDER.length; startIndex++) {
				var startNote = START_ORDER[startIndex];
				for (var octaves = 1; octaves <= 3; octaves++) {
					var values = {
						scale: scale,
						startNote: startNote,
						octaves: octaves,
					};
					var pitches = pitchNumbers(values);
					var covered = 0;
					for (var i = 0; i < notes.length; i++) {
						if (pitches.indexOf(notes[i]) !== -1) {
							covered++;
						}
					}
					var missing = notes.length - covered;
					candidates.push({
						values: values,
						covered: covered,
						score: [missing, missing ? 1 : 0, scaleIndex, pitches.length,
							startIndex, octaves],
					});
				}
			}
		}

		candidates.sort(function(a, b) {
			return compareScores(a.score, b.score);
		});
		return candidates[0].values;
	}

	function clamp(value, min, max, fallback) {
		value = parseInt(value, 10);
		if (isNaN(value)) {
			return fallback;
		}
		return Math.max(min, Math.min(max, value));
	}

	/**
	 * Pick Song Maker settings that preserve the file's tempo, bar length,
	 * timing grid and pitches as closely as the available options allow.
	 */
	function fitSettings(parsed, current) {
		current = current || {};
		var beatsPerBar = parsed.timeSignature
			? clamp(parsed.timeSignature.numerator, 2, 7, 4)
			: clamp(current.beatsPerBar, 2, 7, 4);
		var timing = fitTiming(parsed, current, beatsPerBar);
		var pitch = fitPitchSettings(parsed, current);

		return {
			settings: {
				bars: timing.bars,
				beatsPerBar: beatsPerBar,
				subdivisions: timing.subdivisions,
				scale: pitch.scale,
				startNote: pitch.startNote,
				octaves: pitch.octaves,
			},
			tempo: typeof parsed.tempo === 'number' && isFinite(parsed.tempo)
				? parsed.tempo : null,
			timing: timing,
		};
	}

	/**
	 * Convert parsed note events into one array of grid rows per step. A note
	 * that lasts several steps paints each step it covers; out-of-range notes
	 * and steps past the maximum song length are counted as dropped.
	 */
	function toColumns(parsed, settings) {
		var gridWidth = settings.bars * settings.beatsPerBar * settings.subdivisions;
		var stepTicks = parsed.ticksPerQuarter / settings.subdivisions;
		var pitches = pitchNumbers(settings);
		var rowByMidi = {};
		for (var i = 0; i < pitches.length; i++) {
			rowByMidi[pitches[i]] = pitches.length - i - 1;
		}

		var columns = [];
		for (var x = 0; x < gridWidth; x++) {
			columns.push([]);
		}

		var loaded = 0;
		var dropped = 0;
		for (var n = 0; n < parsed.notes.length; n++) {
			var note = parsed.notes[n];
			var row = rowByMidi[note.midi];
			if (typeof row !== 'number') {
				dropped++;
				continue;
			}

			var startStep = Math.max(0, Math.round(note.startTick / stepTicks));
			var endStep = Math.round(note.endTick / stepTicks);
			if (endStep <= startStep) {
				endStep = startStep + 1;
			}
			var placed = false;
			for (var step = startStep; step < endStep && step < gridWidth; step++) {
				if (columns[step].indexOf(row) === -1) {
					columns[step].push(row);
				}
				placed = true;
			}
			if (placed) {
				loaded++;
			} else {
				dropped++;
			}
		}

		for (var c = 0; c < columns.length; c++) {
			columns[c].sort(function(a, b) { return a - b; });
		}

		return {
			columns: columns,
			loaded: loaded,
			dropped: dropped,
		};
	}

	return {
		parse: parse,
		fitSettings: fitSettings,
		toColumns: toColumns,
		pitchNumbers: pitchNumbers,
		fitTiming: fitTiming,
		fitPitchSettings: fitPitchSettings,
		SUBDIVISIONS: SUBDIVISIONS,
	};
});
