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

define(['Tone/event/Sequence', 'data/Config'], function(Sequence, Config) {

	var Sequencer = function(callback) {
		this.callback = callback;
		this.seq = null;
		this.rebuild(callback);
	};

	Sequencer.prototype.rebuild = function(callback) {
		if (callback) {
			this.callback = callback;
		}
		if (this.seq) {
			this.seq.dispose();
		}
		var steps = [];
		for (var i = 0; i < Config.gridWidth; i++) {
			steps.push(i);
		}
		this.seq = new Sequence(this.callback, steps, Config.subdivision).start(0);
	};

	return Sequencer;
});
