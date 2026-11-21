/**
 * Export the notes placed in Song Maker's grid as a Standard MIDI File
 * (format 0) or as a WAV recording rendered offline in the browser.
 *
 * Both exporters work from the same simple note list so the two files always
 * describe the same song. The grid supplies row indices; Config turns those
 * back into pitches, matching Player._indexToNoteName (row 0 is the top, and
 * therefore highest, pitch). WAV rendering uses the same instrument presets as
 * the live Player, or the selected custom samples.
 */

define(['data/Config', 'data/Instruments', 'data/CustomSamples'], function(Config, Instruments, CustomSamples) {

	var TICKS_PER_QUARTER = 480;
	var SAMPLE_RATE = 44100;
	var RELEASE_SECONDS = 0.6;
	var TAIL_SECONDS = 1.2;

	/** Convert a grid row into a MIDI note number, or null if it is unmapped. */
	function rowToMidi(row, pitches) {
		var index = pitches.length - row - 1;
		var pitch = pitches[index];
		if (!pitch || typeof Config.noteToMidi !== 'function') {
			return null;
		}
		return Config.noteToMidi(pitch);
	}

	function midiToFrequency(midi) {
		return 440 * Math.pow(2, (midi - 69) / 12);
	}

	/** The instrument selected in Settings, falling back to the CML voice. */
	function resolveInstrument(options) {
		options = options || {};
		var id = options.instrument;
		if (!id && Config.settings) {
			id = Config.settings.instrument;
		}
		return Instruments.find(id) || Instruments.find(Instruments.DEFAULT_ID);
	}

	/**
	 * Flatten the per-column rows into note events. One column equals one
	 * subdivision step, and every note lasts a single step.
	 */
	function getNotes(columns, settings, bpm) {
		var subdivisions = settings.subdivisions || 2;
		var pitches = settings.pitches || [];
		var stepSeconds = 60 / bpm / subdivisions;
		var notes = [];
		for (var step = 0; step < columns.length; step++) {
			var rows = columns[step] || [];
			for (var i = 0; i < rows.length; i++) {
				var midi = rowToMidi(rows[i], pitches);
				if (midi === null) {
					continue;
				}
				notes.push({
					midi: midi,
					step: step,
					start: step * stepSeconds,
					duration: stepSeconds,
				});
			}
		}
		return notes;
	}

	function push16(bytes, value) {
		bytes.push((value >>> 8) & 0xff, value & 0xff);
	}

	function push32(bytes, value) {
		bytes.push((value >>> 24) & 0xff, (value >>> 16) & 0xff,
			(value >>> 8) & 0xff, value & 0xff);
	}

	function pushAscii(bytes, text) {
		for (var i = 0; i < text.length; i++) {
			bytes.push(text.charCodeAt(i));
		}
	}

	/** Write a MIDI variable-length quantity for a non-negative integer. */
	function writeVlq(bytes, value) {
		value = Math.max(0, Math.floor(value));
		var buffer = value & 0x7f;
		while ((value >>= 7)) {
			buffer = (buffer << 8) | ((value & 0x7f) | 0x80);
		}
		while (true) {
			bytes.push(buffer & 0xff);
			if (buffer & 0x80) {
				buffer >>= 8;
			} else {
				break;
			}
		}
	}

	/**
	 * Build a single-track (format 0) MIDI file. Tempo and time signature are
	 * written as meta events; notes use full status bytes for simplicity.
	 */
	function writeMidi(columns, settings, bpm) {
		bpm = bpm > 0 ? bpm : 120;
		var subdivisions = settings.subdivisions || 2;
		var beatsPerBar = settings.beatsPerBar || 4;
		var ticksPerStep = Math.round(TICKS_PER_QUARTER / subdivisions);
		var notes = getNotes(columns, settings, bpm);
		var events = [];

		var microsPerQuarter = Math.round(60000000 / bpm);
		events.push({
			tick: 0,
			order: 0,
			bytes: [0xff, 0x51, 0x03,
				(microsPerQuarter >>> 16) & 0xff,
				(microsPerQuarter >>> 8) & 0xff,
				microsPerQuarter & 0xff],
		});
		events.push({
			tick: 0,
			order: 0,
			bytes: [0xff, 0x58, 0x04, beatsPerBar & 0xff, 2, 24, 8],
		});

		for (var i = 0; i < notes.length; i++) {
			var note = notes[i];
			var onTick = note.step * ticksPerStep;
			var offTick = onTick + ticksPerStep;
			// Note-offs sort before note-ons at the same tick.
			events.push({ tick: offTick, order: 1,
				bytes: [0x80, note.midi & 0x7f, 0] });
			events.push({ tick: onTick, order: 2,
				bytes: [0x90, note.midi & 0x7f, 100] });
		}

		events.sort(function(a, b) {
			return a.tick - b.tick || a.order - b.order;
		});

		var track = [];
		var lastTick = 0;
		for (var j = 0; j < events.length; j++) {
			writeVlq(track, events[j].tick - lastTick);
			lastTick = events[j].tick;
			for (var k = 0; k < events[j].bytes.length; k++) {
				track.push(events[j].bytes[k]);
			}
		}
		writeVlq(track, 0);
		track.push(0xff, 0x2f, 0x00); // end of track

		var bytes = [];
		pushAscii(bytes, 'MThd');
		push32(bytes, 6);
		push16(bytes, 0); // format 0
		push16(bytes, 1); // one track
		push16(bytes, TICKS_PER_QUARTER);
		pushAscii(bytes, 'MTrk');
		push32(bytes, track.length);
		for (var m = 0; m < track.length; m++) {
			bytes.push(track[m]);
		}
		return new Uint8Array(bytes);
	}

	/** Schedule oscillator notes with the selected instrument's envelope. */
	function scheduleSynth(context, notes, voice) {
		voice = voice || {};
		var peak = 0.22;
		for (var i = 0; i < notes.length; i++) {
			var note = notes[i];
			var oscillator = context.createOscillator();
			var gain = context.createGain();
			oscillator.type = voice.type || 'triangle';
			oscillator.frequency.value = midiToFrequency(note.midi);

			var start = note.start;
			var releaseStart = note.start + note.duration;
			var attackEnd = Math.min(start + (voice.attack || 0.001), releaseStart);
			var decayEnd = Math.min(attackEnd + (voice.decay || 0.1), releaseStart);
			var release = voice.release || RELEASE_SECONDS;
			var stop = Math.min(context.frames / context.rate, releaseStart + release);
			var sustain = typeof voice.sustain === 'number' ? voice.sustain : 0.3;
			var sustainLevel = Math.max(0.0001, peak * sustain);

			gain.gain.setValueAtTime(0.0001, start);
			gain.gain.linearRampToValueAtTime(peak, attackEnd);
			gain.gain.linearRampToValueAtTime(sustainLevel, decayEnd);
			gain.gain.setValueAtTime(sustainLevel, releaseStart);
			gain.gain.exponentialRampToValueAtTime(0.0001, stop);
			oscillator.connect(gain);
			gain.connect(context.destination);
			oscillator.start(start);
			oscillator.stop(stop);
		}
		return context;
	}

	function dataUrlToArrayBuffer(url) {
		var comma = url.indexOf(',');
		var binary = atob(url.slice(comma + 1));
		var bytes = new Uint8Array(binary.length);
		for (var i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i);
		}
		return bytes.buffer;
	}

	function decodeSample(context, url) {
		return new Promise(function(resolve, reject) {
			var result;
			try {
				result = context.decodeAudioData(dataUrlToArrayBuffer(url), resolve, reject);
			} catch (error) {
				reject(error);
				return;
			}
			if (result && typeof result.then === 'function') {
				result.then(resolve, reject);
			}
		});
	}

	/** Schedule custom samples, repitching the closest sample for each note. */
	function scheduleSamples(context, notes, samples) {
		var used = [];
		var targets = [];
		for (var i = 0; i < notes.length; i++) {
			var sample = CustomSamples.closest(samples, notes[i].midi);
			if (!sample) {
				continue;
			}
			targets.push({ note: notes[i], sample: sample });
			if (used.indexOf(sample) === -1) {
				used.push(sample);
			}
		}
		if (!used.length) {
			return Promise.resolve(context);
		}

		var buffers = {};
		return Promise.all(used.map(function(sample) {
			return decodeSample(context, sample.url).then(function(buffer) {
				buffers[sample.note] = buffer;
			});
		})).then(function() {
			for (var j = 0; j < targets.length; j++) {
				var target = targets[j];
				var buffer = buffers[target.sample.note];
				if (!buffer) {
					continue;
				}
				var source = context.createBufferSource();
				var gain = context.createGain();
				var start = target.note.start;
				var releaseStart = start + target.note.duration;
				var stop = Math.min(context.frames / context.rate, releaseStart + 0.15);
				source.buffer = buffer;
				source.playbackRate.value = Math.pow(2,
					(target.note.midi - target.sample.midi) / 12);
				gain.gain.setValueAtTime(0.0001, start);
				gain.gain.linearRampToValueAtTime(0.22, start + 0.002);
				gain.gain.setValueAtTime(0.22, releaseStart);
				gain.gain.exponentialRampToValueAtTime(0.0001, stop);
				source.connect(gain);
				gain.connect(context.destination);
				source.start(start);
				source.stop(stop);
			}
			return context;
		});
	}

	/** Render the notes with the selected instrument, then encode as WAV. */
	function renderWav(columns, settings, bpm, options) {
		if (typeof OfflineAudioContext === 'undefined') {
			return Promise.reject(new Error('This browser cannot render WAV audio.'));
		}
		bpm = bpm > 0 ? bpm : 120;
		options = options || {};
		var instrument = resolveInstrument(options);
		var notes = getNotes(columns, settings, bpm);
		var samples = instrument.kind === 'sample'
			? (instrument.samples || [])
			: ((options.customSamples || (Config.settings && Config.settings.customSamples)) || []);
		var useSamples = (instrument.kind === 'custom' || instrument.kind === 'sample')
			&& samples.length > 0;
		var tail = useSamples ? 0.15
			: ((instrument.exportVoice && instrument.exportVoice.release) || RELEASE_SECONDS);
		var end = 0;
		for (var i = 0; i < notes.length; i++) {
			end = Math.max(end, notes[i].start + notes[i].duration + tail);
		}
		var duration = Math.max(0.5, end + TAIL_SECONDS);
		var context = new OfflineAudioContext(1, Math.ceil(duration * SAMPLE_RATE), SAMPLE_RATE);

		var scheduled;
		if (useSamples) {
			scheduled = scheduleSamples(context, notes, samples);
		} else {
			scheduled = Promise.resolve(scheduleSynth(context, notes,
				instrument.exportVoice || Instruments.find('cml').exportVoice));
		}

		return scheduled.then(function() {
			return context.startRendering();
		}).then(function(audioBuffer) {
			return encodeWav(audioBuffer);
		});
	}

	/** Convert an AudioBuffer into 16-bit PCM WAV bytes. */
	function encodeWav(audioBuffer) {
		var channels = audioBuffer.numberOfChannels;
		var sampleRate = audioBuffer.sampleRate;
		var frames = audioBuffer.length;
		var bytesPerSample = 2;
		var dataSize = frames * channels * bytesPerSample;
		var buffer = new ArrayBuffer(44 + dataSize);
		var view = new DataView(buffer);

		function writeString(offset, text) {
			for (var i = 0; i < text.length; i++) {
				view.setUint8(offset + i, text.charCodeAt(i));
			}
		}

		writeString(0, 'RIFF');
		view.setUint32(4, 36 + dataSize, true);
		writeString(8, 'WAVE');
		writeString(12, 'fmt ');
		view.setUint32(16, 16, true);
		view.setUint16(20, 1, true); // PCM
		view.setUint16(22, channels, true);
		view.setUint32(24, sampleRate, true);
		view.setUint32(28, sampleRate * channels * bytesPerSample, true);
		view.setUint16(32, channels * bytesPerSample, true);
		view.setUint16(34, 16, true);
		writeString(36, 'data');
		view.setUint32(40, dataSize, true);

		var data = [];
		for (var c = 0; c < channels; c++) {
			data.push(audioBuffer.getChannelData(c));
		}
		var offset = 44;
		for (var frame = 0; frame < frames; frame++) {
			for (var channel = 0; channel < channels; channel++) {
				var sample = Math.max(-1, Math.min(1, data[channel][frame]));
				view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
				offset += bytesPerSample;
			}
		}
		return new Uint8Array(buffer);
	}

	/** Base64-encode bytes in chunks so large WAV files do not overflow the stack. */
	function toBase64(bytes) {
		var chunkSize = 0x8000;
		var parts = [];
		for (var i = 0; i < bytes.length; i += chunkSize) {
			var chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
			parts.push(String.fromCharCode.apply(null, chunk));
		}
		return btoa(parts.join(''));
	}

	return {
		getNotes: getNotes,
		rowToMidi: rowToMidi,
		midiToFrequency: midiToFrequency,
		writeMidi: writeMidi,
		renderWav: renderWav,
		encodeWav: encodeWav,
		toBase64: toBase64,
		TICKS_PER_QUARTER: TICKS_PER_QUARTER,
	};
});
