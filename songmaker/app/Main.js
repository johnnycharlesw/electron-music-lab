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

require(['domready', 'style/main.scss', 'grid/Grid', 'interface/Bottom', 'sound/Sequencer', 
	'Tone/core/Transport', 'sound/Player', 'StartAudioContext', 'interface/Settings', 'data/Config', 'data/CustomSamples', 'sound/Exporter', 'sound/MidiImporter'],
function(domReady, mainStyle, Grid, Bottom, Sequencer, Transport, Player, StartAudioContext, Settings, Config, CustomSamples, Exporter, MidiImporter) {
	domReady(function() {

		window.parent.postMessage("loaded", "*");

		var settings = new Settings(document.body);
		var grid = new Grid(document.body);
		var bottom = new Bottom(document.body);
		settings.chooseSamples = openSampleFiles;

		// Ctrl+S follows the most recent explicit export choice. Before one is
		// made, MIDI is the default.
		var lastExportKind = 'midi';

		bottom.onDirection = function(dir) {
			grid.setDirection(dir);
		};

		var player = new Player();

		var onStep = function(time, step) {
			var notes = grid.select(step);
			player.play(notes, time);
		};

		var seq = new Sequencer(onStep);

		bottom.onSettings = function() {
			settings.show();
		};

		// Export only the tiles the user placed, using the current tempo.
		function saveSong(kind) {
			var columns = grid.serialize();
			var settings = Config.settings;
			var bpm = Transport.bpm.value;
			var fileName = 'song.' + (kind === 'midi' ? 'mid' : 'wav');

			if (kind === 'midi') {
				saveBytes(Exporter.writeMidi(columns, settings, bpm), fileName,
					'audio/midi', [{ name: 'MIDI file', extensions: ['mid', 'midi'] }]);
				return;
			}

			Exporter.renderWav(columns, settings, bpm, {
				instrument: Config.instrument,
				customSamples: Config.customSamples,
			}).then(function(bytes) {
				saveBytes(bytes, fileName, 'audio/wav',
					[{ name: 'WAV file', extensions: ['wav'] }]);
			}).catch(function(error) {
				console.error('Could not render WAV:', error);
			});
		}

		function saveBytes(bytes, fileName, mimeType, filters) {
			// Inside Electron the shared preload exposes a native Save As dialog.
			if (window.musicLabTools && window.musicLabTools.saveFile) {
				window.musicLabTools.saveFile({
					defaultPath: fileName,
					defaultDirectory: 'music',
					filters: filters,
					data: Exporter.toBase64(bytes),
				}).then(function(result) {
					if (result && result.error) {
						console.error('Could not save ' + fileName + ':', result.error);
					}
				}).catch(function(error) {
					console.error('Could not save ' + fileName + ':', error);
				});
				return;
			}

			// Browser preview fallback: a regular Blob download.
			var blob = new Blob([bytes], { type: mimeType });
			var url = URL.createObjectURL(blob);
			var link = document.createElement('a');
			link.href = url;
			link.download = fileName;
			document.body.appendChild(link);
			link.click();
			link.remove();
			window.setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
		}

		function fromBase64(data) {
			var binary = atob(data);
			var bytes = new Uint8Array(binary.length);
			for (var i = 0; i < binary.length; i++) {
				bytes[i] = binary.charCodeAt(i);
			}
			return bytes;
		}

		function toBase64(buffer) {
			var bytes = new Uint8Array(buffer);
			var parts = [];
			for (var i = 0; i < bytes.length; i += 0x8000) {
				var end = Math.min(i + 0x8000, bytes.length);
				parts.push(String.fromCharCode.apply(null, bytes.subarray(i, end)));
			}
			return btoa(parts.join(''));
		}

		function readSampleInput(file) {
			return new Promise(function(resolve, reject) {
				var reader = new FileReader();
				reader.onload = function() {
					resolve({ name: file.name, data: toBase64(reader.result) });
				};
				reader.onerror = function() {
					reject(reader.error || new Error('Could not read ' + file.name + '.'));
				};
				reader.readAsArrayBuffer(file);
			});
		}

		function parseSampleFiles(files) {
			var parsed = CustomSamples.fromFiles(files);
			return { files: parsed.samples, skipped: parsed.skipped };
		}

		function openSampleFiles() {
			if (window.musicLabTools && window.musicLabTools.openFile) {
				return window.musicLabTools.openFile({
					title: 'Choose custom instrument samples',
					filters: [{
						name: 'Audio samples',
						extensions: ['wav', 'mp3', 'ogg', 'm4a', 'aiff', 'aif', 'flac'],
					}],
					multiple: true,
				}).then(function(result) {
					if (!result || result.canceled || result.error) {
						return result || { canceled: true };
					}
					var raw = result.files;
					if (!raw && result.data) {
						raw = [{ name: result.name, data: result.data }];
					}
					return parseSampleFiles(raw || []);
				});
			}

			// Browser preview fallback: a hidden multi-file input.
			return new Promise(function(resolve, reject) {
				var input = document.createElement('input');
				input.type = 'file';
				input.multiple = true;
				input.accept = '.wav,.mp3,.ogg,.m4a,.aiff,.aif,.flac,audio/*';
				input.style.display = 'none';
				input.addEventListener('change', function() {
					var selected = Array.prototype.slice.call(input.files || []);
					input.remove();
					if (!selected.length) {
						resolve({ canceled: true });
						return;
					}
					Promise.all(selected.map(readSampleInput)).then(function(files) {
						resolve(parseSampleFiles(files));
					}).catch(reject);
				});
				document.body.appendChild(input);
				input.click();
			});
		}

		function readMidiInput(file) {
			return new Promise(function(resolve, reject) {
				var reader = new FileReader();
				reader.onload = function() {
					resolve(new Uint8Array(reader.result));
				};
				reader.onerror = function() {
					reject(reader.error || new Error('Could not read the MIDI file.'));
				};
				reader.readAsArrayBuffer(file);
			});
		}

		function importMidiBytes(bytes, fileName) {
			var parsed = MidiImporter.parse(bytes);
			var fit = MidiImporter.fitSettings(parsed, Config.settings);
			// A MIDI file carries pitches and tempo, not an instrument choice.
			fit.settings.instrument = Config.instrument;
			fit.settings.customSamples = Config.customSamples;

			// Match the file's grid and pitch range before placing any notes so
			// the imported song keeps its timing and does not lose pitches.
			Config.applySettings(fit.settings);
			settings.setValues(fit.settings);
			player.rebuild();
			grid.rebuild();
			seq.rebuild(onStep);
			if (fit.tempo !== null) {
				bottom.setTempo(fit.tempo);
			}
			bottom.setDirection('none');

			var result = MidiImporter.toColumns(parsed, Config.settings);
			grid.load(result.columns);
			console.log('Imported ' + result.loaded + ' notes from '
				+ (fileName || 'the MIDI file') + '.');
			if (result.dropped || fit.timing.droppedSteps) {
				console.warn('Some imported notes were outside Song Maker\'s '
					+ 'maximum length or pitch range.');
			}
		}

		function openMidiFile() {
			// Inside Electron the shared preload exposes a native Open dialog.
			if (window.musicLabTools && window.musicLabTools.openFile) {
				window.musicLabTools.openFile({
					title: 'Open Song',
					filters: [{ name: 'MIDI files', extensions: ['mid', 'midi'] }],
				}).then(function(result) {
					if (!result || result.canceled) {
						return;
					}
					if (result.error) {
						console.error('Could not open MIDI file:', result.error);
						return;
					}
					if (typeof result.data !== 'string') {
						return;
					}
					importMidiBytes(fromBase64(result.data), result.name);
				}).catch(function(error) {
					console.error('Could not open MIDI file:', error);
				});
				return;
			}

			// Browser preview fallback: a hidden file input.
			var input = document.createElement('input');
			input.type = 'file';
			input.accept = '.mid,.midi,audio/midi';
			input.style.display = 'none';
			input.addEventListener('change', function() {
				var file = input.files && input.files[0];
				input.remove();
				if (!file) {
					return;
				}
				readMidiInput(file).then(function(bytes) {
					importMidiBytes(bytes, file.name);
				}).catch(function(error) {
					console.error('Could not open MIDI file:', error);
				});
			});
			document.body.appendChild(input);
			input.click();
		}

		// Song Maker's file actions live in the native File menu instead of
		// competing for space with the transport controls in the bottom bar.
		if (window.musicLabTools && window.musicLabTools.onCommand) {
			window.musicLabTools.onCommand(function(command) {
				if (command === 'import') {
					openMidiFile();
				} else if (command === 'save-default') {
					saveSong(lastExportKind);
				} else if (command === 'export-midi') {
					lastExportKind = 'midi';
					saveSong(lastExportKind);
				} else if (command === 'export-wav') {
					lastExportKind = 'wav';
					saveSong(lastExportKind);
				}
			});
		} else {
			// Browser preview has no native File menu, but Ctrl+S can still use
			// the same default export choice through a normal download.
			document.addEventListener('keydown', function(event) {
				if ((event.ctrlKey || event.metaKey) && !event.shiftKey
					&& !event.altKey && (event.key === 's' || event.key === 'S'
					|| event.keyCode === 83)) {
					event.preventDefault();
					saveSong(lastExportKind);
				}
			});
		}

		settings.onChange = function(values) {
			Config.applySettings(values);
			player.rebuild();
			grid.rebuild();
			seq.rebuild(onStep);
		};

		grid.onNote = function(note) {
			player.tap(note);
		};

		Transport.on('stop', function() {
			grid.select(-1);
		});

		//send the ready message to the parent
		var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
		var isAndroid = /Android/.test(navigator.userAgent) && !window.MSStream;

		//full screen button on iOS
		if (isIOS || isAndroid){
			//make a full screen element and put it in front
			var iOSTapper = document.createElement("div");
			iOSTapper.id = "iOSTap";
            document.body.appendChild(iOSTapper);
			new StartAudioContext(Transport.context, iOSTapper).then(function() {
				iOSTapper.remove();
				window.parent.postMessage('ready','*');
			});
		} else {
			window.parent.postMessage('ready','*');
		}
	});
});
