/**
 * Song Maker settings screen.
 *
 * Exposes the grid/timing options and the song-wide instrument choice, then
 * hands the chosen values back to Main, which rebuilds the grid, sequencer and
 * player.
 */

define(['style/settings.scss', 'data/Config', 'data/Instruments'], function(settingsStyle, Config, Instruments) {

	var Settings = function(container) {
		this.onChange = function() {};
		this.chooseSamples = function() {};
		this._fields = {};
		this._customSamples = [];

		this._panel = document.createElement('div');
		this._panel.id = 'SettingsPanel';

		var title = document.createElement('div');
		title.id = 'SettingsTitle';
		title.textContent = 'Song Settings';
		this._panel.appendChild(title);

		this._addNumberSelect('Length', 'bars', 1, 16);
		this._addNumberSelect('Beats per bar', 'beatsPerBar', 2, 7);
		this._addSelect('Split beats into', 'subdivisions', [
			['1', '1'], ['2', '2'], ['4', '4']
		]);
		this._addSelect('Scale', 'scale', [
			['major', 'Major'],
			['pentatonic', 'Pentatonic'],
			['chromatic', 'Chromatic'],
		]);
		this._addSelect('Start on', 'startNote', [
			['C3', 'C3'],
			['C4', 'Middle C'],
			['C5', 'C5'],
		]);
		this._addNumberSelect('Range (octaves)', 'octaves', 1, 3);
		this._addSelect('Instrument', 'instrument', Instruments.options());

		this._customRow = document.createElement('div');
		this._customRow.id = 'SettingsCustomRow';
		this._customRow.className = 'SettingsCustom';

		var help = document.createElement('div');
		help.className = 'SettingsHelp';
		help.textContent = 'Choose WAV/MP3 files named like C4.wav, C#4.mp3 '
			+ 'or Db4.ogg. Missing notes use the closest sample.';
		this._customRow.appendChild(help);

		this._status = document.createElement('div');
		this._status.id = 'SettingsStatus';
		this._customRow.appendChild(this._status);

		var choose = document.createElement('button');
		choose.type = 'button';
		choose.id = 'SettingsChooseSamples';
		choose.textContent = 'Choose samples\u2026';
		choose.addEventListener('click', this._chooseSamples.bind(this));
		this._customRow.appendChild(choose);
		this._panel.appendChild(this._customRow);

		this._fields.instrument.addEventListener('change', this._updateCustomRow.bind(this));

		var done = document.createElement('button');
		done.id = 'SettingsDone';
		done.textContent = 'Done';
		done.addEventListener('click', this._apply.bind(this));
		this._panel.appendChild(done);

		container.appendChild(this._panel);
		this.hide();
		this._updateCustomRow();
	};

	Settings.prototype._addSelect = function(label, key, options) {
		var row = document.createElement('label');
		row.className = 'SettingsRow';

		var name = document.createElement('span');
		name.textContent = label;
		row.appendChild(name);

		var select = document.createElement('select');
		for (var i = 0; i < options.length; i++) {
			var option = document.createElement('option');
			option.value = options[i][0];
			option.textContent = options[i][1];
			select.appendChild(option);
		}
		select.value = String(Config.DEFAULTS[key]);
		row.appendChild(select);

		this._panel.appendChild(row);
		this._fields[key] = select;
	};

	Settings.prototype._addNumberSelect = function(label, key, min, max) {
		var options = [];
		for (var i = min; i <= max; i++) {
			options.push([String(i), String(i)]);
		}
		this._addSelect(label, key, options);
	};

	Settings.prototype._chooseSamples = function() {
		var self = this;
		var result;
		try {
			result = this.chooseSamples();
		} catch (error) {
			this._setStatus(error && error.message ? error.message : String(error));
			return;
		}
		if (result && typeof result.then === 'function') {
			result.then(function(files) {
				self._setSamples(files);
			}, function(error) {
				self._setStatus(error && error.message ? error.message : String(error));
			});
			return;
		}
		this._setSamples(result);
	};

	Settings.prototype._setSamples = function(result) {
		if (!result || result.canceled) {
			return;
		}
		if (result.error) {
			this._setStatus(result.error);
			return;
		}
		var files = result.files || [];
		if (!files.length) {
			this._setStatus('No sample files were selected.');
			return;
		}
		this._customSamples = files;
		var message = files.length + ' sample file' + (files.length === 1 ? '' : 's') + ' selected.';
		if (result.skipped && result.skipped.length) {
			message += ' Skipped: ' + result.skipped.join(', ') + '.';
		}
		this._setStatus(message);
		this._updateCustomRow();
	};

	Settings.prototype._setStatus = function(text) {
		this._status.textContent = text;
	};

	Settings.prototype._updateCustomRow = function() {
		var isCustom = this._fields.instrument
			&& this._fields.instrument.value === 'custom';
		this._customRow.style.display = isCustom ? 'block' : 'none';
		if (isCustom && !this._customSamples.length && !this._status.textContent) {
			this._setStatus('No samples selected yet.');
		}
	};

	// Reflect settings chosen elsewhere, such as values inferred from an
	// imported MIDI file, without firing onChange.
	Settings.prototype.setValues = function(values) {
		values = values || {};
		for (var key in this._fields) {
			if (!this._fields.hasOwnProperty(key) || values[key] === undefined) {
				continue;
			}
			var select = this._fields[key];
			var value = String(values[key]);
			for (var i = 0; i < select.options.length; i++) {
				if (String(select.options[i].value) === value) {
					select.value = value;
					break;
				}
			}
		}
		if (values.customSamples) {
			this._customSamples = values.customSamples;
		}
		this._updateCustomRow();
	};

	Settings.prototype.show = function() {
		this._panel.style.display = 'block';
	};

	Settings.prototype.hide = function() {
		this._panel.style.display = 'none';
	};

	Settings.prototype._apply = function() {
		var values = {};
		for (var key in this._fields) {
			if (this._fields.hasOwnProperty(key)) {
				values[key] = this._fields[key].value;
			}
		}
		values.customSamples = this._customSamples;
		if (values.instrument === 'custom' && !values.customSamples.length) {
			this._setStatus('Choose sample files before using Custom.');
			return;
		}
		this.onChange(values);
		this.hide();
	};

	return Settings;
});
