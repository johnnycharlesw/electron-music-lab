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

define(['style/grid.scss', 'data/Config', 'data/Colors', 'grid/Tile', 'grid/AI', "tween.js"],
	function(gridStyle, Config, Colors, Tile, AI, TWEEN) {
	var Grid = function(container) {

		this.element = document.createElement('DIV');
		this.element.id = 'Grid';
		container.appendChild(this.element);

		this.bgCanvas = document.createElement('CANVAS');
		this.element.appendChild(this.bgCanvas);

		/**
		 * the background context
		 */
		this.bgContext = this.bgCanvas.getContext('2d');


		this.canvas = document.createElement('CANVAS');
		this.element.appendChild(this.canvas);

		/**
		 * the drawing context
		 */
		this.context = this.canvas.getContext('2d');

		/**
		 * A transparent layer over the canvases. Its wide child creates a
		 * horizontal scrollbar when the song is longer than the viewport.
		 */
		this.scroller = document.createElement('DIV');
		this.scroller.id = 'GridScroller';
		this.scrollContent = document.createElement('DIV');
		this.scrollContent.id = 'GridScrollContent';
		this.scroller.appendChild(this.scrollContent);
		this.element.appendChild(this.scroller);

		/**
		 * A dedicated strip below the notes holds the scrollbar. Keeping it
		 * outside the scroller means dragging it can never place a note.
		 */
		this.scrollbar = document.createElement('DIV');
		this.scrollbar.id = 'GridScrollbar';
		this.thumb = document.createElement('DIV');
		this.thumb.id = 'GridScrollThumb';
		this.scrollbar.appendChild(this.thumb);
		this.element.appendChild(this.scrollbar);
		this._scrollbarDragging = false;
		this._scrollbarGrabOffset = 0;

		this._scrollLeft = 0;
		this._viewportWidth = 0;
		this._tileCssWidth = 0;

		/**
		 * the canvas size
		 */
		this.width = 0;
		this.height = 0;

		this.tileWidth = 0;
		this.tileHeight = 0;

		/**
		 * the currently active column. -1 for nothing
		 */
		this._activeColumn = -1;

        /**
         * Track mouse drag events
         */
        this.mouseDrag = false;
        this.lastDragTile = {x: null, y: null};
        // 'add' or 'remove', decided by the first cell of a drag
        this._dragAction = null;

		this._resize();
		window.addEventListener('resize', this._resize.bind(this));
		this.scroller.addEventListener('scroll', this._onScroll.bind(this));

		//do the drawing. Events go to the scrolling layer, which sits over
		//the canvases, so coordinates must account for its scroll position.
		this.scroller.addEventListener('mousemove', this._hover.bind(this));
		this.scroller.addEventListener('mousedown', this._clicked.bind(this));
        this.scroller.addEventListener('mouseup', this._mouseUp.bind(this));

        this.scroller.addEventListener('touchmove', this._hover.bind(this));
        this.scroller.addEventListener('touchend', this._mouseUp.bind(this));
		this.scroller.addEventListener('touchstart', this._clicked.bind(this));

		// A normal mouse wheel scrolls the song sideways, over either the notes
		// or the scrollbar strip.
		this._onWheel = function(e) {
			if (e.deltaX === 0 && e.deltaY !== 0) {
				e.preventDefault();
				this.scroller.scrollLeft += e.deltaY;
				this._updateScrollbar();
			}
		}.bind(this);
		this.scroller.addEventListener('wheel', this._onWheel, { passive: false });
		this.scrollbar.addEventListener('wheel', this._onWheel, { passive: false });

		// Scrollbar events are handled on their own element, never on the note
		// overlay, so clicking the thumb or track cannot toggle a tile.
		this.scrollbar.addEventListener('mousedown', this._scrollbarDown.bind(this));
		window.addEventListener('mousemove', this._scrollbarMove.bind(this));
		window.addEventListener('mouseup', this._scrollbarUp.bind(this));
		this.scrollbar.addEventListener('touchstart', this._scrollbarDown.bind(this));
		window.addEventListener('touchmove', this._scrollbarMove.bind(this));
		window.addEventListener('touchend', this._scrollbarUp.bind(this));

		/**
		 * all the tiles on the screen. Each column holds an array of tiles so
		 * that several notes can be placed in the same time step.
		 */
		this._tiles = new Array(Config.gridWidth);
		for (var i = 0; i < Config.gridWidth; i++) {
			this._tiles[i] = [];
		}

		//all of the AI on the screen
		this._ai = [];

		/**
		 * the x/y offset of the AI
		 */
		this._aiOffset = {
			x: 0,
			y: 0
		};

		/**
		 * flag if the drawing needs updating
		 */
		this._needsUpdate = false;

		/**
		 * the direction of the AI phasing
		 * "up"/"down"/"left"/"right"/"none"
		 */
		this._direction = 'none';

		/**
		 * counts the number of times
		 * that the loop has rotated
		 */
		this._iterationCounter = 0;

		this._boundDraw = this.draw.bind(this);
		this.draw();

		this.onNote = function() {};
	};

	Grid.prototype._resize = function() {
		this._needsUpdate = true;
		var visibleColumns = Config.visibleColumns || Config.gridWidth;
		this._viewportWidth = this.canvas.offsetWidth;
		this._tileCssWidth = this._viewportWidth / visibleColumns;
		this.width = this._viewportWidth * 2;
		this.height = this.canvas.offsetHeight * 2;
		this.context.canvas.width = this.width;
		this.context.canvas.height = this.height;
		this.bgContext.canvas.width = this.width;
		this.bgContext.canvas.height = this.height;
		this.tileWidth = this.width / visibleColumns;
		this.tileHeight = this.height / Config.gridHeight;
		this.scrollContent.style.width =
			(this._viewportWidth * Config.gridWidth / visibleColumns) + 'px';
		this._scrollLeft = this.scroller.scrollLeft;
		this._updateScrollbar();
		this._drawLines();
	};

	Grid.prototype._onScroll = function() {
		this._scrollLeft = this.scroller.scrollLeft;
		this._drawLines();
		this._needsUpdate = true;
		this._updateScrollbar();
	};

	/** Geometry for the custom horizontal scrollbar under the note grid. */
	Grid.prototype._scrollMetrics = function() {
		var visibleColumns = Config.visibleColumns || Config.gridWidth;
		var contentWidth = this._viewportWidth * Config.gridWidth / visibleColumns;
		var maxScroll = Math.max(0, contentWidth - this._viewportWidth);
		var thumbWidth = maxScroll > 0
			? Math.max(24, this._viewportWidth * this._viewportWidth / contentWidth)
			: this._viewportWidth;
		thumbWidth = Math.min(this._viewportWidth, thumbWidth);
		return {
			contentWidth: contentWidth,
			maxScroll: maxScroll,
			thumbWidth: thumbWidth,
			travel: Math.max(0, this._viewportWidth - thumbWidth),
		};
	};

	Grid.prototype._updateScrollbar = function() {
		if (!this.scrollbar) {
			return;
		}
		var metrics = this._scrollMetrics();
		if (metrics.maxScroll <= 0) {
			this.scrollbar.style.display = 'none';
			return;
		}
		this.scrollbar.style.display = 'block';
		this.scroller.scrollLeft = Math.min(this.scroller.scrollLeft, metrics.maxScroll);
		var left = metrics.travel
			? this.scroller.scrollLeft / metrics.maxScroll * metrics.travel : 0;
		this.thumb.style.width = Math.round(metrics.thumbWidth) + 'px';
		this.thumb.style.left = Math.round(left) + 'px';
	};

	Grid.prototype._scrollbarPoint = function(e) {
		var point = (e.touches && e.touches.length) ? e.touches[0] : e;
		var rect = this.scrollbar.getBoundingClientRect();
		return point.clientX - rect.left;
	};

	Grid.prototype._scrollToThumb = function(thumbLeft, metrics) {
		metrics = metrics || this._scrollMetrics();
		if (!metrics.travel) {
			return;
		}
		thumbLeft = Math.max(0, Math.min(metrics.travel, thumbLeft));
		this.scroller.scrollLeft = thumbLeft / metrics.travel * metrics.maxScroll;
		this._updateScrollbar();
	};

	Grid.prototype._scrollbarDown = function(e) {
		if (e.preventDefault) {
			e.preventDefault();
		}
		if (e.stopPropagation) {
			e.stopPropagation();
		}
		var metrics = this._scrollMetrics();
		if (metrics.maxScroll <= 0) {
			return;
		}
		var point = this._scrollbarPoint(e);
		var thumbLeft = parseFloat(this.thumb.style.left) || 0;
		if (point >= thumbLeft && point <= thumbLeft + metrics.thumbWidth) {
			this._scrollbarGrabOffset = point - thumbLeft;
		} else {
			// Center the thumb where the track was clicked.
			this._scrollbarGrabOffset = metrics.thumbWidth / 2;
			this._scrollToThumb(point - this._scrollbarGrabOffset, metrics);
		}
		this._scrollbarDragging = true;
	};

	Grid.prototype._scrollbarMove = function(e) {
		if (!this._scrollbarDragging) {
			return;
		}
		if (e.preventDefault) {
			e.preventDefault();
		}
		this._scrollToThumb(this._scrollbarPoint(e) - this._scrollbarGrabOffset);
	};

	Grid.prototype._scrollbarUp = function() {
		this._scrollbarDragging = false;
	};

	Grid.prototype._tileAtPosition = function(x, y) {
		var rect = this.scroller.getBoundingClientRect();
		var localX = x - rect.left + this.scroller.scrollLeft;
		var localY = y - rect.top;
		return {
			x: Math.floor(localX / this._tileCssWidth),
			y: Math.floor(localY / (this.tileHeight / 2))
		};
	};

	Grid.prototype._tileAt = function(x, y) {
		var tiles = this._tiles[x];
		if (!tiles) {
			return null;
		}
		for (var i = 0; i < tiles.length; i++) {
			if (tiles[i].y === y) {
				return tiles[i];
			}
		}
		return null;
	};

	Grid.prototype._clicked = function(e) {
        this.mouseDrag = true;

		e.preventDefault();
		var positions = [];
		if (e.type === 'touchstart' || e.type === 'touchmove') {
			for (var i = 0; i < e.changedTouches.length; i++) {
				var touch = e.changedTouches[i];
				positions.push(this._tileAtPosition(touch.clientX, touch.clientY));
			}
		} else {
			positions.push(this._tileAtPosition(e.clientX, e.clientY));
		}
		if (!positions.length) {
			return;
		}
		// The first cell decides the action for the whole drag: add when it
		// starts on an empty cell, remove when it starts on a note.
		if (this._dragAction === null) {
			this._dragAction = this._tileAt(positions[0].x, positions[0].y) ? 'remove' : 'add';
		}
		var isTouch = e.type === 'touchstart' || e.type === 'touchmove';
		for (var j = 0; j < positions.length; j++) {
			this._setTile(positions[j].x, positions[j].y, !isTouch && j === 0, this._dragAction === 'add');
			this.lastDragTile = positions[j];
		}
	};

	Grid.prototype._mouseUp = function(e) {
		e.preventDefault();

		// Reset drag variables
		this.mouseDrag = false;
        this.lastDragTile = {x: null, y: null};
		this._dragAction = null;
	};

	Grid.prototype._hover = function(e) {
		var point = (e.touches && e.touches.length) ? e.touches[0] : e;
		var x = point.clientX;
        var y = point.clientY;

		var tilePos = this._tileAtPosition(x, y);

		// Keep the action chosen at mousedown for the whole drag
		if (this.mouseDrag && (tilePos.x !== this.lastDragTile.x || tilePos.y !== this.lastDragTile.y)) {
			this.lastDragTile = tilePos;
			if (this._dragAction) {
				this._setTile(tilePos.x, tilePos.y, false, this._dragAction === 'add');
			}
		}

		var hovered = this._tileAt(tilePos.x, tilePos.y);
		if (hovered && !hovered.isHovered()) {
			this._needsUpdate = true;
			hovered.hover();
		}
		// Unhover any tile that is not under the pointer
		for (var i = 0; i < this._tiles.length; i++) {
			var tiles = this._tiles[i];
			for (var j = 0; j < tiles.length; j++) {
				var t = tiles[j];
				if (t.isHovered() && t !== hovered) {
					this._needsUpdate = true;
					t.unhover();
				}
			}
		}
	};

	Grid.prototype._setTile = function(x, y, hover, add) {
		if (!this._tiles[x] || y < 0 || y >= Config.gridHeight) {
			return;
		}
		var existing = this._tileAt(x, y);
		if (add) {
			if (existing) {
				return;
			}
			this._needsUpdate = true;
			var t = new Tile(x, y, hover);
			this.onNote(y);
			var ai = new AI(t, this);
			this._tiles[x].push(t);
			this._ai.push(ai);
		} else if (existing) {
			this._removeTile(x, y, existing);
		}
	};

	// Toggle a single cell. Used by direct clicks and by the test harness.
	Grid.prototype._addTile = function(x, y, hover) {
		this._setTile(x, y, hover, !this._tileAt(x, y));
	};

	Grid.prototype._removeTile = function(x, y, tile) {
		//remove the AI associated with that tile
		for (var i = 0; i < this._ai.length; i++) {
			var ai = this._ai[i];
			if (ai.tile === tile) {
				ai.dispose();
				this._ai.splice(i, 1);
				break;
			}
		}
		var tiles = this._tiles[x];
		if (tiles) {
			var index = tiles.indexOf(tile);
			if (index !== -1) {
				tiles.splice(index, 1);
			}
		}
		this._needsUpdate = true;
	};

	/**
	 * Drawing
	 */
	Grid.prototype.draw = function() {
		requestAnimationFrame(this._boundDraw);
		if (this._needsUpdate){
			this._needsUpdate = false;
			this.context.clearRect(0, 0, this.width, this.height);
			this.context.save();
			this.context.translate(-this._scrollLeft * 2, 0);
			//draw the active column
			if (this._activeColumn !== -1) {
				this.context.fillStyle = 'rgba(22, 168, 240, .08)';
				this.context.fillRect(this._activeColumn * this.tileWidth, 0, this.tileWidth, this.height);
			}
			this._drawAI();
			this._drawTiles();
			this.context.restore();
			TWEEN.update();
		}
	};

	Grid.prototype._drawLines = function() {
		var gridHeight = Config.gridHeight;
		this.bgContext.clearRect(0, 0, this.width, this.height);
		this.bgContext.save();
		this.bgContext.translate(-this._scrollLeft * 2, 0);
		this.bgContext.strokeStyle = 'rgba(22, 168, 240, 0.4)';
		this.bgContext.lineWidth = 1;
		// Only draw the columns that are near the viewport; a 16 bar song can
		// have hundreds of columns.
		var first = Math.floor(this._scrollLeft / this._tileCssWidth) - 1;
		var last = Math.ceil((this._scrollLeft + this._viewportWidth) / this._tileCssWidth) + 1;
		for (var x = Math.max(0, first); x <= Math.min(Config.gridWidth - 1, last); x++) {
		  for (var y = 0; y < gridHeight; y++) {
				//draw tile with border
				this.bgContext.beginPath();
				this.bgContext.strokeRect(x * this.tileWidth, y * this.tileHeight, this.tileWidth, this.tileHeight);
		  }
		}
		this.bgContext.restore();
	};

	Grid.prototype._drawTiles = function() {
		for (var i = 0; i < this._tiles.length; i++) {
			var tiles = this._tiles[i];
			for (var j = 0; j < tiles.length; j++) {
				tiles[j].draw(this.context, this.tileWidth, this.tileHeight, this._activeColumn);
			}
		}
	};

	Grid.prototype._drawAI = function() {
		for (var i = 0; i < this._ai.length; i++) {
			this._ai[i].draw(this.context, this.tileWidth, this.tileHeight, this._activeColumn, this._aiOffset, this._direction);
		}
	};

	/**
	 * select a column
	 */
	Grid.prototype.select = function(column) {
		this._needsUpdate = true;
		this._activeColumn = column;
		// Keep the playing column in view when the song is longer than the
		// viewport. select(-1) is used to clear the highlight on stop, so it
		// should not move the scroll position.
		if (column >= 0 && this._viewportWidth) {
			var left = column * this._tileCssWidth;
			var right = left + this._tileCssWidth;
			var viewLeft = this.scroller.scrollLeft;
			var viewRight = viewLeft + this._viewportWidth;
			if (left < viewLeft) {
				this.scroller.scrollLeft = Math.max(0, left - this._tileCssWidth);
			} else if (right > viewRight) {
				this.scroller.scrollLeft = right - this._viewportWidth + this._tileCssWidth;
			}
			this._updateScrollbar();
		}
		// Return every note active in this column so they can sound together
		var ret = {
			melody: [],
			harmony: [],
		};
		var tiles = this._tiles[column] || [];
		for (var i = 0; i < tiles.length; i++) {
			ret.melody.push(tiles[i].y);
		}
		for (var j = 0; j < this._ai.length; j++) {
			var ai = this._ai[j];
			if (ai.isInColumn(column)) {
				var row = ai.getRow();
				if (ret.melody.indexOf(row) === -1 && ret.harmony.indexOf(row) === -1) {
					ret.harmony.push(row);
				}
			}
		}
		return ret;
	};

	Grid.prototype._moveAI = function() {
		this._needsUpdate = true;
		//if it's a new direciton, do it twice
		switch (this._direction) {
			case 'down' :
				this._aiOffset.y = (this._aiOffset.y + 2) % Config.gridHeight;
				break;
			case 'up' :
				this._aiOffset.y -= 2;
				if (this._aiOffset.y < 0) {
					this._aiOffset.y = Config.gridHeight - 2;
				}
				break;
			case 'left' :
				this._aiOffset.x -= 2;
				if (this._aiOffset.x < 0) {
					this._aiOffset.x = Config.gridWidth - 2;
				}
				break;
			case 'right' :
				this._aiOffset.x = (this._aiOffset.x + 2) % Config.gridWidth;
				break;
			case 'none' : 
				this._aiOffset.x = 0;
				this._aiOffset.y = 0;
				break;
		}
		for (var i = 0; i < this._ai.length; i++) {
			this._ai[i].move(this._aiOffset.x, this._aiOffset.y, this._direction);
		}
	};

	/**
	 * Return only the notes the user placed, one array of row indices per
	 * column. The moving AI/harmony copies are deliberately excluded so an
	 * export contains exactly what was drawn on the grid.
	 */
	Grid.prototype.serialize = function() {
		var columns = [];
		for (var x = 0; x < this._tiles.length; x++) {
			var rows = [];
			var tiles = this._tiles[x];
			for (var i = 0; i < tiles.length; i++) {
				rows.push(tiles[i].y);
			}
			columns.push(rows);
		}
		return columns;
	};

	/**
	 * Replace every placed tile with the supplied columns. Used when importing
	 * a MIDI file; the notes import as ordinary tiles with their normal ghosts,
	 * but no tap sound is played for them.
	 */
	Grid.prototype.load = function(columns) {
		for (var i = 0; i < this._ai.length; i++) {
			this._ai[i].dispose();
		}
		this._ai = [];

		this._tiles = new Array(Config.gridWidth);
		for (var x = 0; x < Config.gridWidth; x++) {
			this._tiles[x] = [];
		}

		var loaded = 0;
		var source = columns || [];
		for (var c = 0; c < Math.min(source.length, Config.gridWidth); c++) {
			var rows = source[c] || [];
			var seen = {};
			for (var r = 0; r < rows.length; r++) {
				var y = rows[r];
				if (y < 0 || y >= Config.gridHeight || seen[y]) {
					continue;
				}
				seen[y] = true;
				var tile = new Tile(c, y, false);
				this._tiles[c].push(tile);
				this._ai.push(new AI(tile, this));
				loaded++;
			}
		}

		this._activeColumn = -1;
		this.mouseDrag = false;
		this.lastDragTile = {x: null, y: null};
		this._dragAction = null;
		this._direction = 'none';
		this._aiOffset = {x: 0, y: 0};
		this._iterationCounter = 0;
		this.scroller.scrollLeft = 0;
		this._resize();
		this._needsUpdate = true;
		return loaded;
	};

	/**
	 * select a column
	 */
	Grid.prototype.setDirection = function(direction) {
		this._needsUpdate = true;
		//if it's early in the loop
		if (this._activeColumn < 2) {
			this._iterationCounter = 1;
		} else {
			this._iterationCounter = 0;
		}

		this._direction = direction;

		//remove all the ai's
		for (var i = 0; i < this._ai.length; i++) {
			this._ai[i].dispose();
		}
		this._ai = [];
		//add them back
		for (var j = 0; j < this._tiles.length; j++) {
			var tiles = this._tiles[j];
			for (var k = 0; k < tiles.length; k++) {
				this._ai.push(new AI(tiles[k], this));
			}
		}

		//reset the offset
		this._aiOffset = {
			x: 0,
			y: 0
		};

		//move the AI initially
		//if it's a new direction, do it twice
		this._moveAI();
	};

	/**
	 * Rebuild the grid after the settings change its dimensions. Notes that
	 * still fit are kept; notes outside the new grid are removed along with
	 * their ghosts.
	 */
	Grid.prototype.rebuild = function() {
		var kept = [];
		for (var x = 0; x < this._tiles.length; x++) {
			var tiles = this._tiles[x];
			for (var j = 0; j < tiles.length; j++) {
				var tile = tiles[j];
				if (tile.x < Config.gridWidth && tile.y < Config.gridHeight) {
					kept.push(tile);
				} else {
					for (var k = 0; k < this._ai.length; k++) {
						if (this._ai[k].tile === tile) {
							this._ai[k].dispose();
							this._ai.splice(k, 1);
							break;
						}
					}
				}
			}
		}

		this._tiles = new Array(Config.gridWidth);
		for (var i = 0; i < Config.gridWidth; i++) {
			this._tiles[i] = [];
		}
		for (var m = 0; m < kept.length; m++) {
			this._tiles[kept[m].x].push(kept[m]);
		}

		this._activeColumn = -1;
		this.lastDragTile = {x: null, y: null};
		this._dragAction = null;
		this.scroller.scrollLeft = 0;
		this._resize();
		this._needsUpdate = true;
	};

	return Grid;
});
