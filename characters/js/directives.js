(function () {
	var directives = {};
	var filters = {};

	var app = angular.module("optc");

	/**************
	 * Directives *
	 **************/

	directives.suggestionScroll = function () {
		return function (scope, element) {
			var list = element[0];
			scope.$watch("query", function () { list.scrollTop = 0; });
			scope.$watch("active", function (index) {
				var row = list.children[index];
				if (row) row.scrollIntoView({ block: "nearest" });
			});
		};
	};

	directives.crewResult = function () {
		return {
			restrict: "C",
			compile: function (element) {
				element.find(".crew-head").after(`
					<div class="crew-example" ng-if="!$root.crew.isRumble && !$root.crew.size && !$root.crew.goal && $root.crew.picking === null">
						<span>{{crewHints[$root.crew.tab]}}</span>
						<button type="button" ng-click="loadCrewExample()">See example</button>
					</div>`);
				return function (scope) {
					var crew = scope.$root.crew;
					scope.crewHints = {
						check: "Tap the magnifying glass to find a match for an unmet condition.",
						buffs: "Spot duplicate boosts to make room for more unique effects.",
						debuffs: "Add a debuff to see how many turns each character removes.",
						swap: "Pick a character, then tap the effects you want to keep."
					};
					scope.loadCrewExample = function () {
						var stages = crew.fight.stages;
						// Keep the example useful when switching to Debuff Check from another tab.
						stages.forEach(function (stage, index) {
							if (stage.debuffs.length) return;
							if (index % 2 === 0) stage.debuffs.push({ name: "Bind" }, { name: "Paralysis" });
							if (index % 2 === 1 || stages.length === 1) stage.debuffs.push({ name: "Burn" }, { name: "Increased Defense" });
						});
						crew.choosing = null;
						// Luffy and Teach share an ATK boost. Kamazo adds an orb boost.
						[2400, 2402, 3145].forEach(crew.put);
						if (crew.tab === "swap") crew.swap(2);
					};
				};
			}
		};
	};

	directives.characterTable = function (
		$rootScope,
		$timeout,
		$state,
		$compile,
		$storage
	) {
		return {
			restrict: "E",
			replace: true,
			template: '<div id="tabulator-table"></div>',
			link: function (scope, element, attrs) {
                scope.characterLog = $rootScope.characterLog;
                scope.checkLog = $rootScope.checkLog;
				var classic = $rootScope.classic;
				var showsSockets = classic || $storage.get('charColumns', []).includes('Sockets');
				var phone = window.matchMedia('(max-width: 768px)');
				var showsCards = function() { return phone.matches && !classic; };
				// The open filter tab decides whether the table shows PvE or Rumble.
				var rumbleView = false;

				// The units that show everything after a click on "+N".
				var expanded = {};

				// "+N" for what has no room, with the names in its title.
				var getRest = function(titles, id) {
					if (!titles.length) return '';
					return '<button type="button" class="unit-more" title="' + titles.join('\n') + '" aria-expanded="' + !!expanded[id] + '" aria-label="' +
						(expanded[id] ? 'Show less' : 'Show ' + titles.length + ' more') + '">' + (expanded[id] ? 'less' : '+' + titles.length) + '</button>';
				};

				var getIconList = function(id, target, max) {
					if (!CharUtils.detailsLoaded) return '<span class="ability-ghost" aria-hidden="true"></span>';
					var icons = getAbilityIcons(id, target);
					if (!icons.length) return '';
					var shown = icons.length > max ? icons.slice(0, max - 1) : icons;
					return '<div class="ability-icons">' + (expanded[id] ? icons : shown).map(function(item) {
						return '<span title="' + item.title + '">' + (item.icon ? Utils.getIcon(item.icon) + '<span class="icon-name">' + item.title + '</span>' : item.text) + '</span>';
					}).join('') + getRest(icons.slice(shown.length).map(function(item) { return item.title; }), id) + '</div>';
				};

				var getTypeLabels = function(types) {
					return types ? '<div class="cell-labels">' + types.split(',').map(function(type) {
						return '<span class="type-label cell-' + type + '">' + Utils.getIcon('type-' + type) + '<span class="icon-name">' + type + '</span></span>';
					}).join('') + '</div>' : '';
				};

				var getClassLabels = function(classes) {
					return classes ? '<div class="cell-labels">' + Utils.getClassLabels(classes.split('\n')) + '</div>' : '';
				};

				var getStyleIcon = function(style) {
					var name = Utils.getStyleName(style);
					return '<span title="' + name + '">' + Utils.getIcon('style-' + style) + '<span class="icon-name">' + name + '</span></span>';
				};

				// Phones show a card per unit instead of columns, with the chosen additional columns at its end.
				var getFacts = function(data, dtColumns) {
					return '<div class="unit-facts icons-only">' + getTypeLabels(data.col2) + getClassLabels(data.col3) +
						(!rumbleView ? '<span>' + data.col6 + '★</span>' + (showsSockets ? '<span>Sockets ' + data.col5 + '</span>' : '') :
							data.style ? getStyleIcon(data.style) + '<span>SPD ' + data.spd + '</span><span>DEF ' + data.def + '</span>' : '') +
						dtColumns.slice(7, -1).map(function(col, i) {
							return '<span>' + col.title + ' ' + data['col' + (i + 7)] + '</span>';
						}).join('') + '</div>';
				};

				// The tags fit next to the facts unless there are additional ones.
				var getFactsAndTags = function(id, data, dtColumns, width) {
					if (expanded[id] || rumbleView || showsSockets || dtColumns.length > 8) return getFacts(data, dtColumns) + getTagList(id, width);
					var icons = (data.col2 || '').split(',').length + (data.col3 || '').split('\n').length;
					return '<div class="unit-line">' + getFacts(data, dtColumns) + getTagList(id, width - icons * 19 - 48) + '</div>';
				};

				// One line of tags. About 5px per letter, a wrong guess only shortens the pills.
				var getTagList = function(id, width) {
					if (!$rootScope.shownParts.tags) return '';
					var tags = Utils.getUnitTags(id);
					var getWidth = function(tag) { return tag.length * 5 + 13; };
					var total = tags.reduce(function(sum, tag) { return sum + getWidth(tag); }, 0);
					if (total > width) width -= 30; // for "+N"
					var shown = tags.filter(function(tag, i) {
						width -= getWidth(tag);
						return i === 0 || width > 0;
					});
					return tags.length ? '<div class="unit-tags' + (expanded[id] ? ' expanded' : '') + '">' + (expanded[id] ? tags : shown).map(function(tag) {
						return '<span class="unit-tag ' + Utils.getTagClass(tag) + '" title="' + tag + '">' + tag + '</span>';
					}).join('') + getRest(tags.slice(shown.length), id) + '</div>' : '';
				};

				var abilityIcons = {};
				var getAbilityIcons = function(id, target) {
					var cache = abilityIcons[target] = abilityIcons[target] || {};
					if (!(id in cache)) cache[id] = window.details[id] ? Utils.getAbilityIcons(id, target) : [];
					return cache[id];
				};

				// Cards have no columns: a line of icons for each part that is switched on.
				var getAbilityLines = function(id, width) {
					if (rumbleView) return '';
					return scope.listParts.slice(1).map(function(part) {
						if (!$rootScope.shownParts[part.field]) return '';
						var icons = getIconList(id, part.field, Math.floor((width - 31) / 25));
						return icons ? '<div class="unit-abilities icons-only" title="' + part.label + '">' + Utils.getIcon(part.icon) + icons + '</div>' : '';
					}).join('');
				};

				// Display only: in the row data they would shift the positions of the other columns.
				var getAbilityColumn = function(title, iconsPerLine, target) {
					return {
						title: title,
						field: title.toLowerCase(),
						headerSort: false,
						headerTooltip: true,
						vertAlign: 'middle',
						cssClass: 'icons-only',
						widthGrow: 1,
						minWidth: iconsPerLine * 25 + 9,
						formatter: function(cell) {
							var id = parseInt(cell.getData().col0, 10);
							return getIconList(id, target, 2 * iconsPerLine);
						}
					};
				};

				var convertColumns = function(dtColumns) {
					var columns = dtColumns.map(function(col, index) {
						var tabCol = {
							title: col.title,
							field: "col" + index,
							headerSort: col.orderable !== false,
							vertAlign: "middle",
						};
						
						// First 4 columns (ID, Name, Type, Class) fixed width
						if (index < 4) {
							// These columns stay at fixed widths
						}
						
						tabCol.headerTooltip = true;

						if (index === 0) {
							tabCol.width = 50;
							tabCol.minWidth = 50;
						} else if (index === 1) {
							tabCol.widthGrow = 2;
							tabCol.minWidth = 220;
						} else if (index === 2) {
							tabCol.width = classic ? 80 : 56;
							tabCol.minWidth = 50;
							tabCol.cssClass = 'icons-only';
						} else if (index === 3) {
							tabCol.width = classic ? 90 : 64;
							tabCol.minWidth = 60;
							tabCol.cssClass = 'icons-only';
						} else if (index === 4) {
							tabCol.width = 56;
							tabCol.minWidth = 55;
						} else if (index === 5) {
							tabCol.width = 74;
							tabCol.minWidth = 70;
						} else if (index === 6) {
							tabCol.width = 58;
							tabCol.minWidth = 55;
						} else if (index === dtColumns.length - 1) {
							tabCol.width = 40;
							tabCol.minWidth = 40;
						} else {
							tabCol.width = 74;
							tabCol.minWidth = 70;
						}
						
						if (col.render && typeof col.render === 'function') {
							tabCol.formatter = function(cell, formatterParams, onRendered) {
								var rowData = cell.getRow().getData();
								var value = rowData["col" + index];
								var mockCell = { getValue: function() { return value; }, getRow: function() { return { getData: function() { return rowData; } }; } };
								return col.render(value, 'display', mockCell);
							};
						}
						
						if (index === 1) {
							tabCol.formatter = function(cell, formatterParams, onRendered) {
								try {
									var data = cell.getRow().getData();
									var id = parseInt(data.col0, 10);
									var name = data.col1 || "";
									var paths = (window.Utils && window.Utils.getThumbnailUrl) ? window.Utils.getThumbnailUrl(id, "..") : { glo: "../api/images/common/noimage.png", jap: "../api/images/common/noimage.png" };
									var noimage = "../api/images/common/noimage.png";
									var parts = Utils.splitUnitName(name);
									cell.getElement().title = name;
									var image = '<img class="slot small" src="' + paths.glo + 
								       '" onerror="this.onerror=null; this.src=\'' + paths.jap + 
								       '\'; this.onerror=function(){this.src=\'' + noimage + '\'};"';
									if (classic) return image + ' style="width:40px;height:40px;vertical-align:middle;margin-right:8px;border-radius:4px;">' + name;
									var width = cell.getColumn().getWidth();
									var start = '<div class="unit-name">' + image + '><div><div class="unit-name-main"><span>' + parts[0] + '</span>';
									// The widths next to the column are for thumbnail and padding.
									if (!showsCards()) {
										return start + '</div>' + (parts[1] ? '<div class="unit-name-sub">' + parts[1] + '</div>' : '') +
											getTagList(id, width - 62) + '</div></div>';
									}
									var cost = rumbleView ? data.rumbleCost : data.col4;
									return start + '<span class="unit-id">' + id + '</span></div>' +
										'<div class="unit-name-sub"><span>' + (parts[1] || '') + '</span>' + (cost ? '<span class="unit-id">Cost ' + cost + '</span>' : '') + '</div>' +
										getFactsAndTags(id, data, dtColumns, width - 72) + getAbilityLines(id, width - 72) + '</div></div>';
								} catch (e) {
									var data = cell.getRow().getData();
									return '<span>' + (data.col1 || "") + '</span>';
								}
							};
						}
						
						if (index === 0) {
							// Units that only Global had got IDs far above the others, but none is newer than 2022.
							// They stay at the end in both directions, so the newest units come first.
							var isGlobalOnly = function(id) { return id >= 5013 && id <= 5056; };
							tabCol.sorter = function(a, b, aRow, bRow, column, dir) {
								a = parseInt(a, 10);
								b = parseInt(b, 10);
								if (isGlobalOnly(a) === isGlobalOnly(b)) return a - b;
								return isGlobalOnly(a) === (dir === 'asc') ? 1 : -1;
							};
						}
						
						if (index === 6) {
							tabCol.sorter = function(a, b, aRow, bRow, column, dir, sorterParams) {
								var parseStars = function(v) {
									if (v === "4+") return 4.5;
									if (v === "5+") return 5.5;
									if (v === "6+") return 6.5;
									return typeof v === "string" ? parseInt(v, 10) || 0 : (v || 0);
								};
								return parseStars(a) - parseStars(b);
							};
						}
						
						if (index === 2) {
							tabCol.formatter = function(cell) {
								var type = cell.getValue();
								cell.getElement().title = type ? type.replace(',', ', ') : '';
								return getTypeLabels(type);
							};
						}
						
						if (index === 3) {
							tabCol.formatter = function(cell) {
								var cls = cell.getValue();
								cell.getElement().title = cls ? cls.replace('\n', ', ') : '';
								return getClassLabels(cls);
							};
						}
						
						return tabCol;
					});
					if (classic) {
						// HP, ATK and RCV come first among the additional columns and used to be behind the class.
						columns.splice.apply(columns, [4, 0].concat(columns.splice(7, 3)));
						return columns;
					}

					// Hidden columns can still be sorted.
					columns[5].visible = showsSockets;
					if (rumbleView) columns.slice(4, 7).forEach(function(col) { col.visible = false; });
					columns.splice.apply(columns, [-1, 0].concat(CharUtils.rumbleColumns.map(function(col) {
						return {
							title: col.title,
							field: col.field,
							headerTooltip: 'Rumble ' + col.title,
							vertAlign: 'middle',
							width: 58,
							visible: rumbleView,
							cssClass: 'icons-only',
							formatter: col.field === 'style' ? function(cell) { return cell.getValue() ? getStyleIcon(cell.getValue()) : ''; } : 'plaintext'
						};
					})));

					if (showsCards()) {
						// The details have the checkbox of the Character Log as well.
						columns.forEach(function(col, index) {
							col.visible = index === 1;
						});
					} else if (rumbleView) {
						columns.splice(-1, 0,
							getAbilityColumn('Ability', 4, 'rumbleAbility'),
							getAbilityColumn('Special', 4, 'rumbleSpecial'),
							getAbilityColumn('Resistance', 4, 'rumbleResistance')
						);
					} else {
						// Additional columns take their room from these two.
						var iconsPerLine = dtColumns.length > 8 ? 4 : 6;
						var parts = [ getAbilityColumn('Special', iconsPerLine, 'special'), getAbilityColumn('Captain', iconsPerLine, 'captain') ];
						var isShown = function(col) { return $rootScope.shownParts[col.field]; };
						columns.splice.apply(columns, [-1, 0].concat(parts.filter(isShown)));
						// Switched off, they are empty room at the end: the others keep their width and move to the left.
						parts.filter(function(col) { return !isShown(col); }).forEach(function(col) {
							columns.push(Object.assign(col, { title: '', headerTooltip: false, cssClass: 'no-column', formatter: function() { return ''; } }));
						});
					}
					columns.unshift({
						title: 'To Crew',
						field: 'crewAdd',
						width: showsCards() ? 48 : 76,
						headerSort: false,
						vertAlign: 'middle',
						cssClass: 'crew-add',
						formatter: function() {
							return '<button type="button" class="crew-add-new" title="Add to crew" aria-label="Add to crew">' + Utils.getIcon('crew-add') + '</button>' +
								'<button type="button" class="crew-add-swap" title="Replace" aria-label="Replace"><i class="material-icons">swap_horiz</i></button>';
						}
					});
					return columns;
				};
				
				var transformData = function(data) {
					if (!data || data.length === 0) return [];
					return data.map(function(row) {
						var newRow = {};
						row.forEach(function(val, idx) {
							newRow["col" + idx] = val;
						});
						return Object.assign(newRow, CharUtils.getRumbleStats(parseInt(row[0], 10)));
					});
				};
				
				var getLogCell = function(row) { return row.getCell('col' + (scope.table.columns.length - 1)); };

				var displayed = scope.table.data;
				window.charTable = new Tabulator("#tabulator-table", {
					data: transformData(displayed),
					layout: "fitColumns",
					maxHeight: "100%",
					renderVerticalBuffer: 240, // Keep a few extra rows of icons ready while scrolling.
					persistentLayout: false,
					persistentSort: true,
					initialSort: [{ column: "col0", dir: "desc" }],
					movableColumns: true,
					columns: convertColumns(scope.table.columns),
					rowFormatter: function(row) {
						var data = row.getData();
						var id = String(parseInt(data.col0, 10)); // Normalize to integer string
						var cells = row.getCells();
						var logCell = getLogCell(row);
						var existingWrapper = logCell && logCell.getElement().querySelector('label.checkbox-cl');
						var checkbox = null;

						if (existingWrapper) {
							checkbox = existingWrapper.querySelector('input[type="checkbox"]');
							if (checkbox) {
								checkbox.checked = !!(scope.characterLog && scope.characterLog[id]);
							}
							return;
						}

						var wrapper = document.createElement('label');
						wrapper.className = 'checkbox-cl';
						wrapper.title = 'In Character Log';
						checkbox = document.createElement('input');
						checkbox.type = 'checkbox';
						checkbox.dataset.id = id;

						// Initialize checked state from characterLog
						if (scope.characterLog && scope.characterLog[id]) {
							checkbox.checked = true;
						}

						checkbox.addEventListener('change', function() {
							var unitId = this.dataset.id;
							if (this.checked) {
								scope.$apply(function() {
									scope.characterLog[unitId] = true;
									scope.checkLog();
								});
							} else {
								scope.$apply(function() {
									delete scope.characterLog[unitId];
									scope.checkLog();
								});
							}
						});

						wrapper.appendChild(checkbox);

						if (logCell) logCell.getElement().appendChild(wrapper);

						// Handle lazy-loaded images
						for (var i = 0; i < cells.length; i++) {
							var cellEl = cells[i].getElement();
							var imgs = cellEl.querySelectorAll('img[data-original]');
							for (var j = 0; j < imgs.length; j++) {
								var img = imgs[j];
								img.src = img.getAttribute('data-original');
								img.removeAttribute('data-original');
							}
						}
					},
					headerClick: function(e, column) {
						if (column.getTitle() === "CL") {
							column.getElement().setAttribute('title', 'Character Log');
						}
					},
				});
				
				window.charTable.on('rowClick', function(e, row) {
					// The checkbox of the Character Log. Selecting text ends with a click as well.
					if (getLogCell(row).getElement().contains(e.target) || String(window.getSelection())) return;
					var id = parseInt(row.getData().col0, 10);
					if (e.target.closest('.crew-add')) return $rootScope.$apply(function() { $rootScope.crew.add(id); });
					if (e.target.closest('.unit-more')) {
						var field = e.target.closest('.tabulator-cell').getAttribute('tabulator-field');
						expanded[id] = !expanded[id];
						row.reformat();
						// The button is a new one now.
						return row.getCell(field).getElement().querySelector('.unit-more').focus({ preventScroll: true });
					}
					var query = $rootScope.table && $rootScope.table.parameters && $rootScope.table.parameters.query || '';
					$state.go(".", { query: query }, { notify: false });
					$state.go("main.search.view", { id: id, previous: [] });
				});

				var rebuildColumns = function() {
					var sorters = window.charTable.getSorters().map(function(sorter) {
						return { column: sorter.field, dir: sorter.dir };
					});
					window.charTable.setColumns(convertColumns(scope.table.columns));
					window.charTable.setSort(sorters);
					// The tags need the final width of their column.
					window.charTable.redraw(true);
				};

				if (!classic) {
					// The number of tags depends on the width of their column: new window size, closed filters or a dragged column.
					var nameWidth, resizing;
					var updateTags = function() {
						clearTimeout(resizing);
						resizing = setTimeout(function() {
							if (!$rootScope.shownParts.tags) return;
							var column = window.charTable.getColumn('col1');
							if (!column || column.getWidth() === nameWidth) return;
							nameWidth = column.getWidth();
							// Unlike a redraw, this keeps the scroll position.
							window.charTable.getRows().forEach(function(row) { row.reformat(); });
						}, 150);
					};
					window.charTable.on('tableBuilt', function() { new ResizeObserver(updateTags).observe(element[0]); });
					window.charTable.on('columnResized', updateTags);

					[phone, window.matchMedia('(orientation: portrait)')].forEach(function(query) {
						query.addEventListener('change', rebuildColumns);
					});
					// Delegated, the sidebar is loaded after the table.
					var openTab;
					var showTab = function() {
						if (rumbleView === (openTab === 'rumble-filters')) return;
						rumbleView = !rumbleView;
						$rootScope.$applyAsync(function() { $rootScope.isRumbleView = rumbleView; });
						rebuildColumns();
					};
					$('#leftContainer').on('show.bs.collapse', '#pve-filters, #rumble-filters', function(e) {
						// Panels inside of the tabs send this event as well.
						if (e.target !== this) return;
						openTab = this.id;
						if (openTab === 'rumble-filters') CharUtils.loadRumble(true).then(showTab);
						else showTab();
					});
					// The rows were built without it. Changed in place, as new data would lose the scroll position.
					CharUtils.rumbleReady.then(function() {
						window.charTable.getRows().forEach(function(row) {
							var data = row.getData();
							Object.assign(data, CharUtils.getRumbleStats(parseInt(data.col0, 10)));
						});
					});
				}

				// Tabulator initializes asynchronously. A search URL may already have changed the rows.
				window.charTable.on('tableBuilt', function() {
					document.body.classList.remove('is-starting');
					// After the list is on the screen, which does not need them.
					requestAnimationFrame(function() { setTimeout(CharUtils.loadDetails); });
					if (!classic) CharUtils.detailsReady.then(function() {
						if (rumbleView || $rootScope.shownParts.special || $rootScope.shownParts.captain) window.charTable.getRows().forEach(function(row) { row.reformat(); });
					});

					function showRows(rows) {
						if (rows === displayed) return;
						displayed = rows;
						window.charTable.setData(transformData(rows));
					}
					showRows(scope.table.data);
					// Filtering selects existing rows, so a shallow comparison is enough.
					scope.$watchCollection('table.data', showRows);
				});

				// The table keeps the height of the rows. Runs after the digest, which changes the class.
				scope.$watchCollection(function() { return $rootScope.shownParts; }, function(shown, before) {
					if (shown === before) return;
					var firstRow = window.charTable.getRows('visible')[0];
					setTimeout(function() {
						if (shown.special !== before.special || shown.captain !== before.captain) rebuildColumns();
						else window.charTable.redraw(true);
						if (firstRow) window.charTable.scrollToRow(firstRow, 'top');
					});
				});

				// The initial character log is already included by rowFormatter.
				scope.$watch(function() { return $rootScope.characterLog; }, function(newLog, oldLog) {
					if (newLog && newLog !== oldLog && window.charTable) {
						scope.characterLog = newLog;
						window.charTable.redraw();
					}
				}, true);

				var lastQuery = '';
				scope.$watch('table.parameters', function(newParams, oldParams) {
					if (!newParams || !window.charTable) return;
					var query = newParams.query || '';
					var filters = newParams.filters;
					var hasSidebarFilters = filters && (
						(filters.types && filters.types.length) ||
						(filters.classes && filters.classes.length) ||
						(filters.cost && (filters.cost[0] > 0 || filters.cost[1] < 999)) ||
						(filters.stars && filters.stars.length) ||
						(filters.tags && filters.tags.length) ||
						filters.noSingleClass || filters.noBase || filters.noEvos || filters.noLB ||
						filters.drop || filters.farmable || filters.nonFarmable || filters.shop
					);
					if (query && !hasSidebarFilters) {
						var q = query.toLowerCase();
						window.charTable.setFilter(function(row) {
							var id = parseInt(row.col0, 10);
							var fullName = (window.Utils && window.Utils.getFullUnitName) ? window.Utils.getFullUnitName(id) : (row.col1 || '');
							var idStr = row.col0 || '';
							return fullName.toLowerCase().indexOf(q) !== -1 || idStr.indexOf(q) !== -1;
						});
						lastQuery = query;
					} else if (!query && lastQuery) {
						window.charTable.clearFilter();
						lastQuery = '';
					}
				}, true);

				scope.$on('$stateChangeSuccess', function() {
					$timeout(function() {
						// Temporarily disabled for testing - re-enable if issues arise
						// if (window.charTable) {
						// 	window.charTable.redraw(true);
						// }
					}, 300);
				});
			},
		};
	};

		directives.decorateSlot = function () {
		return {
			restrict: "A",
			scope: { uid: "=", big: "@" },
			link: function (scope, element, attrs) {
				var noimagePath = "../api/images/common/noimage.png";
				if (scope.big) {
					var bigUrl = Utils.getBigThumbnailUrl(scope.uid, "..");
					var img = new Image();
					img.onload = function() {
						element[0].style.backgroundImage = "url(" + bigUrl + ")";
					};
					img.onerror = function() { element[0].style.backgroundImage = "url(" + noimagePath + ")"; };
					img.src = bigUrl;
				} else {
					var paths = Utils.getThumbnailUrl(scope.uid, "..");
					var img = new Image();
					img.onload = function() { element[0].style.backgroundImage = "url(" + paths.glo + ")"; };
					img.onerror = function() {
						if (paths.jap && paths.jap !== paths.glo) {
							var img2 = new Image();
							img2.onload = function() { element[0].style.backgroundImage = "url(" + paths.jap + ")"; };
							img2.onerror = function() { element[0].style.backgroundImage = "url(" + noimagePath + ")"; };
							img2.src = paths.jap;
						} else {
							element[0].style.backgroundImage = "url(" + noimagePath + ")";
						}
					};
					img.src = paths.glo;
				}
			},
		};
	};

	// Drag the filter sheet down to close it. Only its handle reacts, so the filters in it still scroll.
	directives.sheetHandle = function ($rootScope) {
		return {
			restrict: "A",
			link: function (scope, element) {
				var handle = element[0];
				var sheet = handle.parentNode;
				var start = null;

				handle.addEventListener("pointerdown", function (e) {
					start = e.clientY;
					handle.setPointerCapture(e.pointerId);
					sheet.style.transition = "none";
				});
				handle.addEventListener("pointermove", function (e) {
					if (start !== null) sheet.style.transform = "translateY(" + Math.max(0, e.clientY - start) + "px)";
				});
				var release = function (e) {
					if (start === null) return;
					var distance = e.clientY - start;
					start = null;
					sheet.style.transition = sheet.style.transform = "";
					if (e.type === "pointerup" && distance > 60) scope.$apply(function () { $rootScope.filtersOpen = false; });
				};
				handle.addEventListener("pointerup", release);
				handle.addEventListener("pointercancel", release);
			},
		};
	};

	// Letters next to a list, like in the contacts of a phone: a click or a drag over them scrolls the list.
	directives.letterIndex = function () {
		return {
			restrict: "A",
			link: function (scope, element) {
				var rail = element[0];
				var list = rail.nextElementSibling;
				var jump = function (letter) {
					var group = list.querySelector('[data-group="' + letter + '"]');
					list.scrollTop += group.getBoundingClientRect().top - list.getBoundingClientRect().top;
				};
				rail.addEventListener("click", function (e) {
					if (e.target.dataset.letter) jump(e.target.dataset.letter);
				});
				// The section is far down in the sidebar, so the opened list would be out of view.
				if (!scope.$root.classic) $(rail).closest(".collapse, .collapsing").on("shown.bs.collapse", function (e) {
					if (e.target !== this) return;
					var phone = window.matchMedia("(max-width: 768px)").matches;
					$(this).closest(".filter-container")[0].scrollIntoView({ block: phone ? "start" : "nearest" });
				});
				rail.addEventListener("pointermove", function (e) {
					if (!e.buttons) return;
					// A touch stays with the letter it started on, so look up the one below the finger.
					var box = rail.getBoundingClientRect();
					var target = document.elementFromPoint(box.left + box.width / 2, e.clientY);
					if (target && rail.contains(target) && target.dataset.letter) jump(target.dataset.letter);
				});
			},
		};
	};

	directives.autoFocus = function ($timeout) {
		return {
			restrict: "A",
			link: function (scope, element, attrs) {
				// On phones the keyboard would cover the list.
				if (window.matchMedia("(max-width: 768px)").matches) return;
				$timeout(function () {
					element[0].focus();
				});
			},
		};
	};

// Uses Bootstrap's Collapse Component
directives.animateCollapse = function ($timeout, $document, $rootScope) {
	return {
		restrict: "E",
		transclude: true,
		template: `<span class="animate-collapse-header">
        <ng-transclude></ng-transclude>
        <i class="{{ faClasses }}">chevron_right</i>
    </span>`,
		scope: {},
		link: function (scope, element, attrs) {
			scope.faClasses = attrs.faClasses || "material-icons material-icons-chevron-right";
			// Sections that start open never send an event.
			if (element.next().hasClass("in")) scope.faClasses += " material-icons-chevron-rotated";

			// Delegate to document-level events so chevron syncs with any trigger (click, Toggle All, jQuery)
			if (!$document.isAnimateCollapseHandlerAdded) {
				$document.on("hide.bs.collapse", (e) => {
					var collapserElement = e.target.previousElementSibling;
					if (collapserElement && collapserElement.tagName === "ANIMATE-COLLAPSE") {
						var icon = collapserElement.querySelector("i");
						if (icon) icon.classList.remove("material-icons-chevron-rotated");
					}
				});
				$document.on("show.bs.collapse", (e) => {
					var collapserElement = e.target.previousElementSibling;
					if (collapserElement && collapserElement.tagName === "ANIMATE-COLLAPSE") {
						var icon = collapserElement.querySelector("i");
						if (icon) icon.classList.add("material-icons-chevron-rotated");
					}
					// Tabs show one panel at a time. The old design has no tabs.
					if (!$rootScope.classic) $(e.target).parent(".filter-tab").siblings(".filter-tab").children(".collapse.in").collapse("hide");
				});
				$document.isAnimateCollapseHandlerAdded = true;
			}

			element.on("click", () => {
				var collapsibleElement = element.next();
				if (collapsibleElement && collapsibleElement.hasClass("collapse")) {
					collapsibleElement.collapse("toggle");
				}
			});
		},
	};
};

	directives.addCustomFilters = function ($timeout, $compile) {
		return {
			restrict: "E",
			replace: true,
			templateUrl: "views/custom-filters.html",
			scope: { target: "@", filterData: "=", filters: "=" },
			link: function (scope, element, attrs) {
				// Some options show only an icon. There are thousands of them, so no binding for the tooltip.
				element.on("mouseover", ".submatcher-option", function () { this.title = this.textContent.trim(); });

				// turns off all other options in a radio group
				scope.toggleRadioGroup = function (
					matcher,
					submatcherIndex,
					radioGroup = null
				) {
					var submatchers =
						scope.filters.custom[matcher.target][matcher.group].matchers[
							matcher.name
						].submatchers;
					if (radioGroup) {
						for (const [j, submatcher] of submatchers.entries()) {
							if (
								submatcherIndex != j &&
								matcher.submatchers[j].type == "option" &&
								matcher.submatchers[j].radioGroup == radioGroup
							)
								submatcher.param = false;
						}
					}
					submatchers[submatcherIndex].param =
						!submatchers[submatcherIndex].param;
				};
				// Called when a matcher row is clicked. The submatcher panel follows
				// `enabled` instead of toggling on its own: an enabled matcher shows its
				// parameters, so opening the panel can never silently disable a filter.
				scope.toggleMatcher = function ($event, matcher) {
					var matcherObj =
						scope.filters.custom[matcher.target][matcher.group].matchers[
							matcher.name
						];
					matcherObj.enabled = !matcherObj.enabled;
					matcherObj.submatchersOpen = matcherObj.enabled;

					var panel = $event.currentTarget.nextElementSibling;
					if (panel && panel.classList.contains("collapse"))
						$(panel).collapse(matcherObj.enabled ? "show" : "hide");
				};
				scope.filterIcon = Utils.getFilterIcon;
				// Enabled matchers in one group, for that group's header badge.
				scope.groupFilterCount = function (group) {
					var filterGroup = scope.filters.custom[scope.target][group];
					if (!filterGroup || !filterGroup.matchers) return 0;
					return Object.keys(filterGroup.matchers).filter(function (name) {
						return filterGroup.matchers[name].enabled;
					}).length;
				};
				scope.getCssClasses = function (submatcher) {
					var classes = ["min-width-12"]; //default, may be overridden
					if (submatcher.cssClasses) classes = submatcher.cssClasses;
					if (submatcher.type == "option") classes = classes.concat("option-" + submatcher.description.replace(/ /g, "-"));
					return classes;
				};
			},
		};
	};

directives.goBack = function ($state, $rootScope) {
		return {
			restrict: "A",
			link: function (scope, element, attrs) {
				element.click(function (e) {
					if (!e.target || e.target.className.indexOf("inner-container") == -1)
						return;
					element.find(".modal-content").addClass("rollOut");
					$(".quick-nav").addClass("closing");
					$(".backdrop").addClass("closing");
					setTimeout(function () {
						var query = $rootScope.table && $rootScope.table.parameters && $rootScope.table.parameters.query || '';
						$state.go(".", { query: query }, { notify: false });
						$state.go("^");
					}, 300);
				});
			},
		};
	};

	directives.evolution = function ($state, $stateParams, $rootScope) {
		return {
			restrict: "E",
			replace: true,
			scope: { unit: "=", base: "=", evolvers: "=", evolution: "=", size: "@" },
			templateUrl: "views/evolution.html",
			link: function (scope, element, attrs) {
				scope.goToState = function (id) {
					if (!Number.isInteger(id)) return;
					if (id == parseInt($stateParams.id, 10)) return;
					var previous = $stateParams.previous.concat([$stateParams.id]);
					var query = $rootScope.table && $rootScope.table.parameters && $rootScope.table.parameters.query || '';
					$state.go(".", { query: query }, { notify: false });
					$state.go("main.search.view", { id: id, previous: previous });
				};
			},
		};
	};

	directives.unit = function ($state, $stateParams, $rootScope) {
		return {
			restrict: "E",
			scope: { uid: "=" },
			template:
				'<a class="slot medium" decorate-slot uid="uid" ng-click="goToState(uid)"></a>',
			link: function (scope, element, attrs) {
				scope.goToState = function (id) {
					if (id == parseInt($stateParams.id, 10)) return;
					var previous = $stateParams.previous.concat([$stateParams.id]);
					var query = $rootScope.table && $rootScope.table.parameters && $rootScope.table.parameters.query || '';
					$state.go(".", { query: query }, { notify: false });
					$state.go("main.search.view", { id: id, previous: previous });
				};
			},
		};
	};

	directives.addSuperSpecialQuery = function ($state, $stateParams) {
		return {
			restrict: "E",
			scope: { criteria: "=", excludedFamilies: "=" },
			template:
				'<a role="button" class="btn btn-default btn-sm query-button" ng-if="query" ui-sref="main.search({query:query})"><i class="material-icons">search</i> Search for these characters</a>',
			link: function (scope, element, attrs) {
				scope.query = Utils.generateSuperSpecialQuery(
					scope.criteria,
					scope.excludedFamilies
				);
			},
		};
	};

	directives.addSupportQuery = function ($state, $stateParams) {
		return {
			restrict: "E",
			scope: { criteria: "=", excludedFamilies: "=" },
			template:
				'<a role="button" class="btn btn-default btn-sm query-button" ng-if="query" ui-sref="main.search({query:query})"><i class="material-icons">search</i> Search for supported characters</a>',
			link: function (scope, element, attrs) {
				scope.query = Utils.generateSupportedCharactersQuery(
					scope.criteria,
					scope.excludedFamilies
				);
			},
		};
	};

	directives.addSupportersQuery = function () {
		return {
			restrict: "E",
			scope: { uid: "=" },
			template:
				'<a role="button" class="btn btn-default btn-sm query-button" ng-if="query" ui-sref="main.search({query:query})"><i class="material-icons">search</i> Search for attachable supports</a>',
			link: function (scope, element, attrs) {
				scope.query = Utils.generateAttachableSupportsQuery(scope.uid);
			},
		};
	};

	directives.addSuperTandemQuery = function () {
		return {
			restrict: "E",
			scope: { criteria: "=", excludedFamilies: "=" },
			template:
				'<a role="button" class="btn btn-default btn-sm query-button" ng-if="query" ui-sref="main.search({query:query})"><i class="material-icons">search</i> Search for these characters</a>',
			link: function (scope, element, attrs) {
				scope.query = Utils.generateSuperTandemQuery(
					scope.criteria,
					scope.excludedFamilies
				);
			},
		};
	};

	directives.scrollToSection = function ($state, $stateParams) {
		return {
			restrict: "A",
			link: function (scope, element, attrs) {
				element.click(function (e) {
					var target = document.getElementById(attrs.scrollToSection);
					if (target.classList.contains('modal-body')) {
						target.scrollTo({ top: 0, behavior: "smooth" });
					} else {
						target.scrollIntoView({ behavior: "smooth" });
					}
				});
			},
		};
	};

	directives.addNames = function ($stateParams, $rootScope) {
		var name = window.aliases;
		return {
			restrict: "E",
			replace: true,
			template:
				'<table class="table table-striped-column abilities"><tbody></tbody></table>',
			link: function (scope, element, attrs) {
				var id = $stateParams.id,
					data = details[id];
				var htmlToAppend = "";
				var currentAliases = name[id];
				if (currentAliases[0] != "") {
					htmlToAppend +=
						"<tr><td>Japanese</td><td><div>" +
						currentAliases[0] +
						"</div></td></tr>";
				}
				if (currentAliases[1] != "") {
					htmlToAppend +=
						"<tr><td>French</td><td><div>" +
						currentAliases[1] +
						"</div></td></tr>";
				}
				if (currentAliases[2]) {
					var otherAliases = currentAliases.slice(2).join(", ");
					htmlToAppend +=
						"<tr><td>Others</td><td><div>" + otherAliases + "</div></td></tr>";
				}
				element.append(htmlToAppend);
			},
		};
	};

	directives.addTags = function ($stateParams, $rootScope) {
		return {
			restrict: "E",
			replace: true,
			template: '<div class="tag-container"></div>',
			link: function (scope, element, attrs) {
				var id = $stateParams.id,
					data = details[id];
				// flags
				var flags = window.flags[id] || {};
				var htmlToAppend = "";

				// Tags with a matching sidebar filter are rendered as toggles.
				// Matchers are keyed the same way in `filters.custom`, so the
				// target/group/name from this loop is the whole link.				// `attrs` doubles as the "is this tag wired to a filter" flag: tags
				// without attributes (combined farmable tags) stay inert.
				var tag = function (cls, label, attrs, active) {
					var interactive = !!attrs;
					return (
						'<span class="tag ' + cls +
						(interactive ? " filterable" : "") +
						(active ? " active" : "") +
						'"' + (attrs || "") +
						(interactive
							? ' role="button" tabindex="0" aria-pressed="' +
								(active ? "true" : "false") + '"' +
								' title="Toggle this filter in the table"'
							: "") +
						">" + label + "</span>"
					);
				};

				var matcherTag = function (cls, label, target, group, key) {
					var attrs =
						' data-matcher-target="' + target +
						'" data-matcher-group="' + group +
						'" data-matcher-key="' + key + '"';
					var custom = $rootScope.filters && $rootScope.filters.custom;
					var enabled = !!(custom && custom[target] && custom[target][group] &&
						custom[target][group].matchers[key] &&
						custom[target][group].matchers[key].enabled);
					return tag(cls, label, attrs, enabled);
				};

				var filterTag = function (cls, label, field, value, key) {
					var attrs = ' data-filter-field="' + field + '"';
					if (key === undefined) attrs += ' data-filter-value="' + value + '"';
					else attrs += ' data-filter-key="' + key + '"';
					var current = $rootScope.filters && $rootScope.filters[field];
					var active = key === undefined
						? current == value
						: current == window[field + "s"][key];
					return tag(cls, label, attrs, active);
				};

				var flagFilters = {
					"Global unit": { field: "server", value: "Global units" },
					"Japan unit": { field: "server", value: "Japan exclusives" },
					"Farmable": { field: "drop", value: "Farmable" },
					"Non-farmable": { field: "drop", value: "Non-farmable" },
					"Inkable": { field: "inkable", value: "Inkable" },
					"Rare Recruit only": { field: "rr", value: "In RR pool" },
				};

				var flagTag = function (label) {
					var filter = flagFilters[label];
					return filter
						? filterTag("flag", label, filter.field, filter.value)
						: tag("flag", label);
				};

				// These correspond to the toggles in the sidebar's Non-farmable panel
				// (`filters.nonFarmable[key]`), which test the same flags.
				var nonFarmableTags = {
					"Limited Rare Recruit only": "lrr",
					"Treasure Map Sugo-fest Limited Rare Recruit only": "tmlrr",
					"Kizuna Clash Sugo-fest Limited Rare Recruit only": "kclrr",
					"Pirate Rumble Sugo-fest Limited Rare Recruit only": "pflrr",
					"Super Sugo-fest Limited Rare Recruit only": "superlrr",
					"Support Sugo-fest Limited Rare Recruit only": "slrr",
					"Anniversary Sugo-fest Limited Rare Recruit only": "annilrr",
					"Promo-code only": "promo",
					"One time only characters": "special",
					"Rayleigh Shop Unit": "shop",
					"Trade Port Unit": "tmshop",
				};

				var nonFarmableTag = function (label) {
					var key = nonFarmableTags[label];
					if (key === undefined) return tag("flag", label);
					var nonFarmable = $rootScope.filters && $rootScope.filters.nonFarmable;
					return tag("flag", label,
						' data-non-farmable-key="' + key + '"',
						!!(nonFarmable && nonFarmable[key]));
				};

				// Keys of the sidebar's Farmable panel (`filters.farmable`).
				var farmableTags = {
					"Story mode only": "Story",
					"Fortnight only": "Fortnight",
					"Raid only": "Raid",
					"Arena only": "Arena",
					"Treasure Map only": "Treasuremap",
				};

				var farmableTag = function (label) {
					var key = farmableTags[label];
					if (key === undefined) return tag("flag", label);
					var farmable = $rootScope.filters && $rootScope.filters.farmable;
					return tag("flag", label,
						' data-farmable-key="' + key + '"',
						!!(farmable && farmable[key]));
				};

				htmlToAppend += flagTag(flags.global ? "Global unit" : "Japan unit");
				htmlToAppend += flagTag(
					CharUtils.isFarmable(id) ? "Farmable" : "Non-farmable"
				);
				if (flags.rr) htmlToAppend += flagTag("Rare Recruit only");
				if (flags.lrr)
					htmlToAppend += nonFarmableTag("Limited Rare Recruit only");
				if (flags.tmlrr)
					htmlToAppend += nonFarmableTag(
						"Treasure Map Sugo-fest Limited Rare Recruit only"
					);
				if (flags.kclrr)
					htmlToAppend += nonFarmableTag(
						"Kizuna Clash Sugo-fest Limited Rare Recruit only"
					);
				if (flags.pflrr)
					htmlToAppend += nonFarmableTag(
						"Pirate Rumble Sugo-fest Limited Rare Recruit only"
					);
				if (flags.superlrr)
					htmlToAppend += nonFarmableTag(
						"Super Sugo-fest Limited Rare Recruit only"
					);
				if (flags.slrr)
					htmlToAppend += nonFarmableTag(
						"Support Sugo-fest Limited Rare Recruit only"
					);
				if (flags.annilrr)
					htmlToAppend += nonFarmableTag(
						"Anniversary Sugo-fest Limited Rare Recruit only"
					);
				if (flags.promo)
					htmlToAppend += nonFarmableTag("Promo-code only");
				if (flags.shop)
					htmlToAppend += nonFarmableTag("Rayleigh Shop Unit");
				if (flags.tmshop)
					htmlToAppend += nonFarmableTag("Trade Port Unit");
				if (flags.special)
					htmlToAppend += nonFarmableTag(
						"One time only characters"
					);
				if (flags.inkable) htmlToAppend += flagTag("Inkable");
				if (CharUtils.checkFarmable(id, { "Story Island": true }))
					htmlToAppend += farmableTag("Story mode only");
				if (CharUtils.checkFarmable(id, { Fortnight: true }))
					htmlToAppend += farmableTag("Fortnight only");
				if (CharUtils.checkFarmable(id, { Raid: true }))
					htmlToAppend += farmableTag("Raid only");
				if (CharUtils.checkFarmable(id, { Arena: true }))
					htmlToAppend += farmableTag("Arena only");
				if (CharUtils.checkFarmable(id, { Treasure: true }))
					htmlToAppend += farmableTag("Treasure Map only");
				if (
					CharUtils.checkFarmable(id, { "Story Island": true, Fortnight: true })
				)
					htmlToAppend +=
						'<span class="tag flag">Story mode & fortnight only</span>';
				if (CharUtils.checkFarmable(id, { "Story Island": true, Raid: true }))
					htmlToAppend +=
						'<span class="tag flag">Story mode & raid only</span>';
				if (CharUtils.checkFarmable(id, { Raid: true, Fortnight: true }))
					htmlToAppend += '<span class="tag flag">Raid & fortnight only</span>';

				// Shops
				Object.entries(window.shops).forEach(([key, value]) => {
					if (Object.values(value).includes(Number(id)))
						htmlToAppend += filterTag("flag", key + " Shop", "shop", null, key);
				});

				// Banners
				Object.entries(window.banners).forEach(([key, value]) => {
					if (Object.values(value).includes(Number(id)))
						htmlToAppend += filterTag("flag", key + " Banner", "banner", null, key);
				});
				
				// matchers
				if (data) {
					for (const target in window.matchers) {
						for (const group in window.matchers[target]) {
							for (var name in window.matchers[target][group]) {
								var matcher = window.matchers[target][group][name];
								var matcherKey = name;
								if (!data[matcher.target]) break;
								let targetString =
									data[matcher.target].constructor == String
										? data[matcher.target]
										: JSON.stringify(data[matcher.target]);

								// captain
								if (matcher.target == "captain" && matcher.regex.test(targetString)) {
									name = matcher.name;
									if (/Class$/.test(name)) 
										name = "Captain: " + name;
									else if (!/captains$/.test(name))
										name = "Captain: " + name.replace(/ers$/, "ing");
									else name = name.replace(/s$/, "");
									name = name.replace(/iing/, "ying");
									htmlToAppend += matcherTag("captain", name, target, group, matcherKey);
								}

								// special
								if (matcher.target.indexOf("special") === 0 && matcher.regex.test(targetString)) {
									name = matcher.name;
									if (!/specials$/.test(name))
										name = "Special: " + name.replace(/ers$/, "ing");
									else name = name.replace(/s$/, "");
									name = name.replace(/iing/, "ying");
									htmlToAppend += matcherTag("special", name, target, group, matcherKey);
								}

								// super special
								if (matcher.target === "superSpecial" && matcher.regex.test(targetString)) {
									name = matcher.name;
									if (!/specials$/.test(name))
										name = "Super Special: " + name.replace(/ers$/, "ing");
									else name = name.replace(/s$/, "").replace(/special/i, "Super Special");
									name = name.replace(/iing/, "ying");
									htmlToAppend += matcherTag("superSpecial", name, target, group, matcherKey);
								}

								// swap
								if (matcher.target.indexOf("swap") === 0 && matcher.regex.test(targetString)) {
									name = matcher.name;
									if (!/swaps$/.test(name))
										name = "Swap: " + name.replace(/ers$/, "ing");
									else name = name.replace(/s$/, "");
									name = name.replace(/iing/, "ying");
									htmlToAppend += matcherTag("swap", name, target, group, matcherKey);
								}

								// sailor
								if (matcher.target.indexOf("sailor") === 0 && !(data[matcher.target] === undefined)) {
									if (matcher.regex.test(targetString)) {
										name = matcher.name;
										if (!/sailor$/.test(name)) 
											name = "Sailor: " + name.replace(/ers$/, "ing");
										else name = name.replace(/s$/, "");
										name = name.replace(/iing/, "ying");
										if (name != "Has Sailor Ability sailor")
											htmlToAppend += matcherTag("sailor", name, target, group, matcherKey);
									}
								}

								// limit
								if (matcher.target.indexOf("limit") === 0 && matcher.regex.test(targetString)) {
									name = matcher.name;
									if (!/limit$/.test(name))
										name = "Limit Break: " + name.replace(/ers$/, "ing");
									else name = name.replace(/s$/, "");
									name = name.replace(/iing/, "ying");
									if (name != "Has Limit Break limit")
										htmlToAppend += matcherTag("limit", name, target, group, matcherKey);
								}

								// potential
								if (matcher.target.indexOf("potential") === 0 && matcher.regex.test(targetString)) {
									name = matcher.name;
									if (!/potential$/.test(name))
										name = "Potential Ability: " + name.replace(/ers$/, "ing");
									else name = name.replace(/s$/, "");
									name = name.replace(/iing/, "ying");
									htmlToAppend += matcherTag("potential", name, target, group, matcherKey);
								}

								// support
								if (matcher.target === "support" && matcher.regex.test(targetString)) {
									name = matcher.name;
									if (!/support$/.test(name))
										name = "Support: " + name.replace(/ers$/, "ing");
									else name = name.replace(/s$/, "");
									name = name.replace(/iing/, "ying");
									htmlToAppend += matcherTag("support", name, target, group, matcherKey);
								}
							}
						}
					}
				}
				element.append(htmlToAppend);

				// Matchers with submatchers render a collapsible panel in the sidebar.
				// Enabling one from here has to open that panel too, otherwise its
				// parameters stay hidden behind a click that would turn the filter off.
				var syncMatcherPanel = function (target, group, name, expand) {
					var row = document.querySelector(
						'[data-filter-id="custom-' + target + '-' + group + '-' + name + '"]'
					);
					if (!row) return;
					var panels = row.querySelectorAll(".collapse");
					for (var i = 0; i < panels.length; i++) {
						if (expand) $(panels[i]).collapse("show");
						else if (i === 0) $(panels[i]).collapse("hide");
					}
				};

				element.on("click", ".tag.filterable", function () {
					if (!$rootScope.filters) return;
					var tagElement = angular.element(this);
					var target = tagElement.attr("data-matcher-target");
					var group = tagElement.attr("data-matcher-group");
					var matcherKey = tagElement.attr("data-matcher-key");
					var field = tagElement.attr("data-filter-field");
					var active;

					scope.$apply(function () {
						if (target !== undefined) {
							var custom = $rootScope.filters.custom && $rootScope.filters.custom[target];
							var groupFilters = custom && custom[group];
							if (!groupFilters || !groupFilters.matchers[matcherKey]) return;
							var matcherObj = groupFilters.matchers[matcherKey];
							matcherObj.enabled = !matcherObj.enabled;
							active = matcherObj.enabled;
							syncMatcherPanel(target, group, matcherKey, active);
						} else if (tagElement.attr("data-non-farmable-key") !== undefined) {
							// These keys hold three states: true = "only", false = "hide",
							// null = off. The tag only expresses "only", so turning it on
							// writes true (superseding an active "hide") and turning it off
							// writes null.
							var nonFarmableKey = tagElement.attr("data-non-farmable-key");
							if (!$rootScope.filters.nonFarmable)
								$rootScope.filters.nonFarmable = {};
							active = $rootScope.filters.nonFarmable[nonFarmableKey] !== true;
							$rootScope.filters.nonFarmable[nonFarmableKey] = active ? true : null;
						} else if (tagElement.attr("data-farmable-key") !== undefined) {
							// Same three states as the Non-farmable panel above.
							var farmableKey = tagElement.attr("data-farmable-key");
							if (!$rootScope.filters.farmable)
								$rootScope.filters.farmable = {};
							active = $rootScope.filters.farmable[farmableKey] !== true;
							$rootScope.filters.farmable[farmableKey] = active ? true : null;
						} else {
							var key = tagElement.attr("data-filter-key");
							var value = key === undefined
								? tagElement.attr("data-filter-value")
								: window[field + "s"][key];
							active = $rootScope.filters[field] != value;
							$rootScope.filters[field] = active ? value : null;
						}
						tagElement.toggleClass("active", active);
						tagElement.attr("aria-pressed", active ? "true" : "false");
					});
				});

				// The pills are spans acting as buttons, so keyboard activation has to
				// be wired by hand. `this.click()` reuses the delegated handler above.
				element.on("keydown", ".tag.filterable", function (e) {
					if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
					e.preventDefault();
					this.click();
				});
			},
		};
	};

	directives.detailsCard = function ($storage) {
		return {
			restrict: "E",
			transclude: true,
			replace: true,
template: '<div class="details-card" id="card-{{sectionId}}">' +
            '<div class="details-card-header" ng-click="toggle()">' +
            '<i class="material-icons material-icons-chevron-right details-card-chevron" ng-class="{\'details-card-collapsed\': !isOpen}">chevron_right</i>' +
            '<span class="details-card-title">{{title}}</span>' +
            '</div>' +
            '<div class="details-card-content" ng-transclude ng-show="isOpen"></div>' +
            '</div>',
			scope: {
				title: "@",
				sectionId: "@",
				defaultOpen: "@?"
			},
			link: function (scope, element, attrs) {
				element.removeAttr("title");
				var storageKey = "detailsCard_" + scope.sectionId;
				var stored = $storage.get(storageKey, null);
				scope.isOpen = stored !== null ? stored : (scope.defaultOpen !== "false");

				scope.toggle = function () {
					scope.isOpen = !scope.isOpen;
					$storage.set(storageKey, scope.isOpen);
				};

				// e.g. open-when="$root.rumbleView": opens the card without changing what the user chose to keep open.
				if (attrs.openWhen) scope.$parent.$watch(attrs.openWhen, function (open) { if (open) scope.isOpen = true; });
			}
		};
	};

	directives.costSlider = function ($rootScope) {
		return {
			restrict: "A",
			link: function (scope, element, attrs) {
				var slider = element[0];
				var costMinDisplay = document.getElementById('cost-min');
				var costMaxDisplay = document.getElementById('cost-max');
				
				if (!$rootScope.filters) {
					$rootScope.filters = { cost: [1, 99] };
				}
				
				var cost = $rootScope.filters.cost || [1, 99];

				noUiSlider.create(slider, {
					start: [cost[0], cost[1]],
					connect: true,
					range: { min: 1, max: 99 },
					step: 1,
					animate: false
				});

				slider.noUiSlider.on('update', function(values) {
					var minVal = Math.round(values[0]);
					var maxVal = Math.round(values[1]);
					$rootScope.filters.cost[0] = minVal;
					$rootScope.filters.cost[1] = maxVal;
					if (!$rootScope.$$phase) {
						$rootScope.$apply();
					}
					if (costMinDisplay) costMinDisplay.textContent = minVal;
					if (costMaxDisplay) costMaxDisplay.textContent = maxVal;
				});
			},
		};
	};

			directives.rumbleCostSlider = function ($rootScope) {
		return {
			restrict: "A",
			link: function (scope, element, attrs) {
				var slider = element[0];
				var rumbleCostMinDisplay = document.getElementById('rumble-cost-min');
				var rumbleCostMaxDisplay = document.getElementById('rumble-cost-max');
				
				if (!$rootScope.filters) {
					$rootScope.filters = {};
				}
				
				if (!$rootScope.filters.rumbleCost) {
					$rootScope.filters.rumbleCost = [1, 99];
				}

				noUiSlider.create(slider, {
					start: [$rootScope.filters.rumbleCost[0], $rootScope.filters.rumbleCost[1]],
					connect: true,
					range: { min: 1, max: 99 },
					step: 1,
					animate: false
				});

				slider.noUiSlider.on('update', function(values) {
					var minVal = Math.round(values[0]);
					var maxVal = Math.round(values[1]);
					$rootScope.filters.rumbleCost[0] = minVal;
					$rootScope.filters.rumbleCost[1] = maxVal;
					if (!$rootScope.$$phase) {
						$rootScope.$apply();
					}
					if (rumbleCostMinDisplay) rumbleCostMinDisplay.textContent = minVal;
					if (rumbleCostMaxDisplay) rumbleCostMaxDisplay.textContent = maxVal;
				});
			},
		};
	};

	filters.targetToString = function () {
		return function (input) {
			if (!input) return "N/A";
			if (input.criteria == "near") {
				return `Nearby Enemies.`;
			} else {
				return `Enemies with the ${input.comparator} ${input.criteria}.`;
			}
		};
	};

	filters.patternToString = function () {
		return function (input) {
			if (!input) return "N/A";
			if (input.action == "attack") {
				let htmlWrapper = "";
				switch (input.type) {
					case "Normal":
						return `${input.type} Attack`;
					case "Power":
						return `<b><i>${input.type} Attack</i></b>`;
					case "Full":
						return `<b>${input.type} Attack</b>`;
				}
			} else if (input.action == "heal") {
				input.area = input.area[0].toUpperCase() + input.area.slice(1);
				return `<i>Level ${input.level} ${
					input.area == "Self" ? input.area : input.area + " Range"
				} Heal</i>`;
			} else {
				return "UNKNOWN";
			}
		};
	};

	filters.resilienceToString = function () {
		return function (input) {
			if (!input) return "N/A";
			switch (input.type) {
				case "dmgboost":
					return `${conditionToString(input.condition)}${
						input.amount
					}x boost to ${input.attribute} enemies.`;
					break;
				case "healing":
					return `${conditionToString(input.condition)}Heals ${
						input.amount
					} HP every ${input.interval} seconds.`;
					break;
				case "damage":
					return `${conditionToString(input.condition)}${
						input.percentage
					}% reduction to ${input.attribute} damage.`;
					break;
				case "debuff":
					return `${conditionToString(input.condition)}${
						input.chance
					}% to resist ${input.attribute}.`;
					break;
			}
		};
	};

	filters.specialToString = function () {
		return function (input) {
			if (!input) return "N/A";
			return filters.abilityToString()(input);
		};
	};

	filters.superspecialToString = function () {
		return function (input) {
			if (!input) return "N/A";
			return filters.abilityToString()(input).slice(4)
		};
	};

	filters.superspecialconditionToString = function () {
		return function (input) {
			switch (input.type) {
				case "special":
					return `After this character receives enemy's rumble special ${input.count} times`;
				default:
					return `UNKNOWN CONDITION ${JSON.stringify(input)}`;
			}
		};
	};

	filters.gpconditionToString = function () {
		return function (input) {
			switch (input.type) {
				case "time":
					return `${input.comparator == "after" ? "After" : "At Exactly"} ${
						input.count
					} seconds`;
				case "damage":
					return `After dealing damage ${input.count} times`;
				case "action":
					return `After ${input.action}ing ${input.count} times`;
				case "debuff":
					return `After landing ${input.attribute} ${input.count} times`;
				case "attack":
					return `After landing ${input.count} ${input.attack} attacks`;
				case "defeat":
					return `After ${input.count} ${input.team} are defeated`;
				case "special":
					return `After ${input.team} uses ${input.count} Rumble Specials`;
				case "dbfreceived":
					return `After ${input.count} debuffs recieved`;
				case "dmgdealt":
					return `After ${new Intl.NumberFormat().format(
						input.count
					)} damage dealt`;
				case "dmgreceived":
					return `After ${new Intl.NumberFormat().format(
						input.count
					)} damage recieved`;
				case "hitreceived":
					return `After ${input.count} hits recieved`;
				default:
					return `UNKNOWN CONDITION ${JSON.stringify(input)}`;
			}
		};
	};

	filters.abilityToString = function () {
		return function (input) {
			if (!input) return "N/A";
			//let retVal = `<ul style="margin-bottom:3px;">`;
			let retVal = ``;
			for (var effect of input) {
				//let e = `<li>${conditionToString(effect.condition)}`;
				let e = `<br>${conditionToString(effect.condition)}`;
				switch (effect.effect) {
					case "buff":
						e += `Applies Lv.${effect.level} ${arrayToString(
							effect.attributes
						)} up buff`;
						break;
					case "debuff":
						e += `Inflicts Lv.${effect.level} ${arrayToString(
							effect.attributes
						)} down debuff`;
						break;
					case "damage":
						switch (effect.type) {
							case "time":
								e += `Deals Lv.${effect.level} Damage Over Time`;
								break;
							case "atk":
								e += `Deals ${new Intl.NumberFormat().format(effect.amount)}x ${
									effect.leader ? "Leader's " : ""
								}ATK in damage`;
								break;
							case "atkbase":
								e += `Deals ${new Intl.NumberFormat().format(effect.amount)}x ${
									effect.leader ? "Leader's " : ""
								}base ATK in damage`;
								break;
							case "fixed":
								e += `Deals ${new Intl.NumberFormat().format(
									effect.amount
								)} fixed damage`;
								break;
							case "random":
								e += `Randomly deals between ${new Intl.NumberFormat().format(
									effect.amountrange[0]
								)}-${new Intl.NumberFormat().format(
									effect.amountrange[1]
								)} fixed damage`;
								break;
							case "cut":
								e += `${new Intl.NumberFormat().format(
									effect.amount
								)}% health cut`;
								break;
							default:
								e += "TODO:  " + JSON.stringify(effect);
						}
						e += effect.defbypass ? ` that will ignore DEF` : ``;
						break;
					case "recharge":
						switch (effect.type) {
							case "RCV":
								e += `Restores ${new Intl.NumberFormat().format(
									effect.amount
								)}x RCV of HP`;
								break;
							case "percentage":
								e += `Restores ${new Intl.NumberFormat().format(
									effect.amount
								)}% of HP`;
								break;
							case "fixed":
								e += `Restores ${new Intl.NumberFormat().format(
									effect.amount
								)} fixed HP`;
								break;
							case "Special CT":
								e += `Reduces ${new Intl.NumberFormat().format(
									effect.amount
								)}% of ${effect.type}`;
								break;
							default:
								e += "TODO:  " + JSON.stringify(effect);
						}
						if (effect.interval)
							e += ` every ${effect.interval} ${
								effect.interval == 1 ? "second" : "seconds"
							}`;
						break;
					case "hinderance":
						e += effect.amount
							? `Removes ${new Intl.NumberFormat().format(
									effect.amount
							  )}% of ${arrayToString(effect.attributes)}`
							: `${effect.chance}% chance to inflict ${
									effect.level ? "Lv." + effect.level + " " : ""
							  }${arrayToString(effect.attributes)}`;
						break;
					case "boon":
						e += `${effect.chance ? effect.chance + "% chance to " : ""}`;
						let attrStr = arrayToString(effect.attributes);
						switch (attrStr) {
							case "Provoke":
								e += "Provoke enemies";
								break;
							case "Haste":
								e += `${effect.chance ? "g" : "G"}rant Haste`;
								break;
							case "Counter":
								e += `${effect.chance ? "g" : "G"}rant ${
									effect.amount
								}x Counter`;
								break;
							case "Revive":
								e += `${effect.chance ? "r" : "R"}evive to ${
									effect.amount
								}% HP after death`;
								break;
							case "On Death":
								e += `On Death launches rumble special`;
								break;
							default:
								e += `${"Reduce " + attrStr}`;
								break;
						}
						break;
					case "penalty":
						let tmpStr = arrayToString(effect.attributes);
						if (tmpStr == "HP" && effect.amount)
							e += `${new Intl.NumberFormat().format(
								effect.amount
							)}% health cut`;
						else if (effect.level)
							e += `Inflicts Lv.${new Intl.NumberFormat().format(
								effect.level
							)} ${arrayToString(effect.attributes)} down penalty`;
						else
							e += `${effect.chance || 100}% chance to ${arrayToString(
								effect.attributes
							)}`;
						break;
					case "cleanse":
						e += `${effect.chance}% chance to cleanse ${arrayToString(
							effect.attributes
						)} debuffs`;
						break;
					default:
						e = "UNKNOWN EFFECT " + JSON.stringify(effect);
						break;
				}
				retVal +=
					e +
					`${targetToString(effect.targeting)}${rangeToString(effect.range)}${
						effect.duration ? " for " + effect.duration + " seconds" : ""
					}` +
					(effect.repeat
						? ` ${new Intl.NumberFormat().format(effect.repeat)} times`
						: ``) +
					`.</li>`;
			}
			return retVal + "</ul>";
		};
	};

	function arrayToString(array) {
		let tmpStr = new Intl.ListFormat("en").format(array);
		return tmpStr;
	}

	function arrayToStringOr(array) {
		let tmpStr = new Intl.ListFormat("en", { type: "disjunction" }).format(
			array
		);
		return tmpStr;
	}

	function conditionToString(condition, suffix) {
		if (!condition) return "";

		switch (condition.type) {
			case "stat":
				return `When ${condition.stat} is ${condition.comparator} ${condition.count}%, `;
			case "time":
				switch (condition.comparator) {
					case "first":
						return `For the first ${condition.count} seconds, `;
					case "after":
						return `After the first ${condition.count} seconds, `;
					case "remaining":
						return `When there are ${condition.count} seconds or less remaining, `;
					default:
						return `UNKNOWN TIME CONDITION ${JSON.stringify(condition)}`;
				}
			case "crew":
			case "enemies":
				return `When there is ${
					condition.comparator == "exactly"
						? `${condition.comparator} ${condition.count} ${condition.type}`
						: `${condition.count} or ${condition.comparator} ${condition.type}`
				} ${
					condition.targets
						? arrayToString(condition.targets) + " characters"
						: ""
				} ${
					condition.relative
						? condition.type == "crew"
							? " than the enemy team"
							: " than your crew"
						: ""
				} ${condition.composition ? "" : " remaining"}, `;
			case "trigger":
				return `The first ${condition.count} times ${
					condition.stat.includes("defeated")
						? condition.team
							? condition.team +
							  (condition.targets ? arrayToString(condition.targets) : "") +
							  " characters are "
							: ""
						: "this character "
				}${
					condition.stat == "takes damage" ||
					condition.stat.includes("receives") ||
					condition.stat.includes("defeated")
						? condition.stat
						: "lands a " + condition.stat
				}, `;
			case "debuff":
				return `If this character has ${condition.stat}, `;
			case "defeat":
				return `When ${condition.count} characters ${
					condition.team == "enemies"
						? "on the enemy team "
						: condition.team == "crew"
						? "on your crew "
						: ""
				}are defeated, `;
			case "character":
				return `When ${arrayToStringOr(condition.families)} ${
					condition.families.length > 1 ? "are" : "is"
				} ${
					condition.team == "enemies"
						? "on the enemy team"
						: condition.team == "crew"
						? "on your crew"
						: ""
				}, `;
			default:
				return `UNKNOWN CONDITION ${JSON.stringify(condition)}`;
		}
	}

	function rangeToString(range) {
		if (!range) return "";
		return ` in a ${range.size}, ${range.direction} range`;
	}

	function targetToString(target) {
		if (!target) return "";
		let targetStr = arrayToString(target.targets);
		let excludeStr = arrayToString(target.excludes);
		if (targetStr == "crew") targetStr = "crew member(s)";
		if (targetStr == "enemies") {
			if (!target.count) targetStr = "all enemies";
			else if (target.count == 1) targetStr = "enemy";
		}
		let retVal = ` to ${target.count ? target.count + " " : ""}${targetStr}${
			target.families ? " " + arrayToStringOr(target.families) : ""
		}${
			target.targets.includes("self") ||
			target.targets.includes("crew") ||
			target.targets.includes("enemies")
				? ""
				: target.count == 1
				? " character"
				: " characters"
		}`;
		retVal =
			retVal +
			`${target.excludes ? ", excluding " : ""}${
				target.excludes ? excludeStr : ""
			}${
				target.excludes
					? target.excludes.includes("self") ||
					  target.excludes.includes("crew") ||
					  target.excludes.includes("enemies")
						? ""
						: target.count == 1
						? " character"
						: " characters"
					: ""
			}`;
		retVal =
			retVal +
			`${
				target.stat
					? " with " +
					  (target.percentage
							? (target.priority == "above" || target.priority == "below" || target.priority == "exactly" ? target.priority + " " : "a ") +
							  target.percentage +
							  "%"
							: "the " + target.priority) +
					  " " +
					  target.stat
					: ""
			}`;
		return retVal;
	}

	/******************
	 * Initialization *
	 ******************/

	for (var directive in directives)
		app.directive(directive, directives[directive]);

	for (var filter in filters) app.filter(filter, filters[filter]);
})();
