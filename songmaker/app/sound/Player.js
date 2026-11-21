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

define([
	'Tone/instrument/SimpleSynth',
	'Tone/core/Master',
	'data/Config',
	'Tone/core/Transport',
	'Tone/instrument/PolySynth',
	'data/Instruments',
	'data/CustomSamples',
	'Tone/instrument/Sampler',
], function(SimpleSynth, Master, Config, Transport, PolySynth, Instruments, CustomSamples, Sampler) {

	var CUSTOM_VOLUME = -4;
	var HARMONY_OFFSET = -4;

	function clone(value) {
		return JSON.parse(JSON.stringify(value));
	}

	/** Build a polyphonic synth from one of the shared instrument presets. */
	function makeSynthPlayer(voiceCount, preset, volumeOffset) {
		var settings = clone(preset.tone);
		settings.volume = (settings.volume || 0) + volumeOffset;
		return new PolySynth(voiceCount, SimpleSynth).set(settings).toMaster();
	}

	/**
	 * Tone.Sampler is monophonic, so wrap it as a PolySynth voice and repitch
	 * the closest sample to each requested note.
	 */
	function makeSamplerVoice(samples, volume) {
		function SamplerVoice() {
			var urls = {};
			for (var i = 0; i < samples.length; i++) {
				urls[samples[i].note] = samples[i].url;
			}
			Sampler.call(this, urls, {
				volume: volume,
				envelope: { attack: 0.002, decay: 0, sustain: 1, release: 0.15 },
				filterEnvelope: {
					attack: 0.002, decay: 0, sustain: 1, release: 0.15,
					baseFrequency: 20000, octaves: 0,
				},
				filter: { type: 'lowpass' },
			});
			this._songMakerSamples = samples;
		}
		SamplerVoice.prototype = Object.create(Sampler.prototype);
		SamplerVoice.prototype.constructor = SamplerVoice;

		SamplerVoice.prototype.triggerAttack = function(note, time, velocity) {
			var midi = note && typeof note === 'object' ? note.midi : Config.noteToMidi(note);
			if (typeof midi !== 'number' || isNaN(midi)) {
				return this;
			}
			var sample = CustomSamples.closest(this._songMakerSamples, midi);
			if (!sample) {
				return this;
			}
			this.pitch = midi - sample.midi;
			return Sampler.prototype.triggerAttack.call(this, sample.note, time, velocity);
		};

		return SamplerVoice;
	}

	function makeCustomPlayer(voiceCount, samples, volume) {
		var Voice = makeSamplerVoice(samples, volume);
		return new PolySynth(voiceCount, Voice).toMaster();
	}

	var Player = function() {
		this.instrument = Config.instrument || Instruments.DEFAULT_ID;
		this.customSamples = Config.customSamples || [];

		// Enough voices for a whole column of notes to sound at once.
		this.melodyPlayer = this._makePlayer(0);
		this.melodyPlayer.stealVoices = true;

		this.harmonyPlayer = this._makePlayer(HARMONY_OFFSET);
	};

	Player.prototype._preset = function() {
		return Instruments.find(this.instrument) || Instruments.find(Instruments.DEFAULT_ID);
	};

	Player.prototype._samplesFor = function(preset) {
		if (preset.kind === 'sample') {
			return preset.samples || [];
		}
		if (preset.kind === 'custom') {
			return this.customSamples;
		}
		return [];
	};

	Player.prototype._usesSamples = function() {
		return this._samplesFor(this._preset()).length > 0;
	};

	Player.prototype._makePlayer = function(volumeOffset) {
		var preset = this._preset();
		var samples = this._samplesFor(preset);
		if (samples.length) {
			return makeCustomPlayer(Config.gridHeight, samples,
				CUSTOM_VOLUME + volumeOffset);
		}
		return makeSynthPlayer(Config.gridHeight, preset, volumeOffset);
	};

	/**
	 * Recreate the voices so their count matches the grid height and their
	 * sound matches the current instrument after Settings change.
	 */
	Player.prototype.rebuild = function() {
		this.instrument = Config.instrument || Instruments.DEFAULT_ID;
		this.customSamples = Config.customSamples || [];
		if (this.melodyPlayer) {
			this.melodyPlayer.dispose();
		}
		if (this.harmonyPlayer) {
			this.harmonyPlayer.dispose();
		}
		this.melodyPlayer = this._makePlayer(0);
		this.melodyPlayer.stealVoices = true;
		this.harmonyPlayer = this._makePlayer(HARMONY_OFFSET);
	};

	Player.prototype._trigger = function(player, note, duration, time, velocity) {
		var pitch = this._indexToNoteName(note);
		if (!pitch) {
			return;
		}
		if (this._usesSamples()) {
			player.triggerAttackRelease({
				note: pitch,
				midi: Config.noteToMidi(pitch),
			}, duration, time, velocity);
			return;
		}
		player.triggerAttackRelease(pitch, duration, time, velocity);
	};

	Player.prototype.play = function(notes, time) {
		var i;
		if (notes.melody) {
			for (i = 0; i < notes.melody.length; i++) {
				this._trigger(this.melodyPlayer, notes.melody[i], Config.subdivision,
					time, this._randomVelocity());
			}
		}

		if (notes.harmony) {
			for (i = 0; i < notes.harmony.length; i++) {
				this._trigger(this.harmonyPlayer, notes.harmony[i], Config.subdivision,
					time, this._randomVelocity());
			}
		}
	};

	Player.prototype._indexToNoteName = function(index) {
		var noteIndex = Config.pitches.length - index - 1;
		return Config.pitches[noteIndex];
	};

	Player.prototype._randomVelocity = function() {
		return (Math.random() * 0.5 + 0.5) * 0.8;
	};

	Player.prototype.tap = function(note) {
		if (Transport.state === 'stopped') {
			this._trigger(this.melodyPlayer, note, '8t', '+0.01', this._randomVelocity());
		}
	};

	return Player;
});
