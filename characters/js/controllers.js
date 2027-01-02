(function () {
  /***************
   * Controllers *
   ***************/

  var app = angular.module("optc");

  // Reset the sidebar after Clear All, including the panels and cost sliders.
  function resetFilterUI() {
    var $container = $("#leftContainer");
    if (!$container.length) return;

    // Type, Class and the PvE tab stay open by default; close every other panel.
    var openByDefault = "#type-filter > .collapse, #class-filter > .collapse, #pve-filters";
    $container.find(".collapse.in").not(openByDefault).collapse("hide");
    $container.find(openByDefault).not(".in").collapse("show");

    ["cost-slider", "rumble-cost-slider"].forEach(function (id) {
      var slider = document.getElementById(id);
      if (slider && slider.noUiSlider) slider.noUiSlider.set([1, 99]);
    });
  }

  app.controller(
    "MainCtrl",
    function (
      $scope,
      $rootScope,
      $state,
      $stateParams,
      $timeout,
      $storage,
      $controller
    ) {

      $scope.query = $state.params.query || '';

      var updateUrlTimeout = null;

      function updateUrl(query) {
        if (updateUrlTimeout) $timeout.cancel(updateUrlTimeout);
        updateUrlTimeout = $timeout(function() {
          $state.go('.', { query: query || '' }, { notify: false, reload: false });
        }, 300);
      }

      function otherSource(matcher, state) {
        var crew = $rootScope.crew;
        if (!state.fromReplace || !crew || crew.swapping === null) return;
        var role = crew.swapping < 2 ? 'captain' : 'sailor';
        if (matcher.target !== 'special' && matcher.target !== role) return;
        var other = matcher.target === 'special' ? role : 'special';
        // Only reuse the options when both sources share the same matcher definition.
        if (matcher.targets.includes(other)) return other;
      }

      // A filter can change before the delayed URL update catches up with the input.
      function updateSearch() {
        $rootScope.table.parameters = CharUtils.generateSearchParameters(
          $scope.query,
          jQuery.extend({}, $rootScope.filters)
        );
        var params = $rootScope.table.parameters;
        if (!params || !params.filters) return;
        params.filters.custom.forEach(function (matcher) {
          var state = $rootScope.filters.custom[matcher.target][matcher.group].matchers[matcher.name];
          var other = otherSource(matcher, state);
          if (other) matcher.alternative = { ...matcher, target: other };
        });
      }

      $scope.$watch("query", function (query) {
        if (query === null || query === undefined) return;
        updateUrl(query);
        updateSearch();
      });

      $scope.$on("$locationChangeSuccess", function() {
        $scope.$evalAsync(function() {
          $scope.query = $state.params.query || '';
        });
      });

      document.addEventListener('keydown', function(e) {
        var tag = e.target.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea') return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'Backspace' && e.target.id !== 'picker') {
          $scope.$apply(function() {
            $scope.query = '';
          });
        } else if (e.key.length === 1 && e.key !== ' ') {
          // The letter itself then goes into the box, which also opens the suggestions.
          document.getElementById('picker').focus();
        }
      });

      $scope.getRandChar = function () {
        var range = parseInt($rootScope.table.data.length) + 1;
        return $rootScope.table.data[Math.floor(Math.random() * range)][0];
      };

      $scope.clearQuery = function () {
        $scope.query = "";
      };

      $scope.screenshots = null;

      // Until the player searches for something else.
      $scope.isScreenshotShown = function () {
        return !!$scope.screenshots && $scope.screenshots.query === $scope.query;
      };

      async function findInScreenshots(files) {
        var search = $scope.screenshots = { query: $scope.query, previews: [], text: 'Looking for characters…' };
        var ids = new Set(), count = 0, lost = 0, isOutdated = false;
        for (var file of files) {
          // The player searches for something else meanwhile.
          if ($scope.screenshots !== search || $scope.query !== search.query) break;
          try {
            var result = await ImageSearch.find(file);
            result.ids.forEach(function (id) { ids.add(id); });
            count += result.count;
            search.previews.push(result.preview);
          } catch (error) {
            console.error(error);
            lost++;
            isOutdated = isOutdated || error.message === ImageSearch.OUTDATED;
          }
        }
        $scope.$applyAsync(function () {
          if ($scope.screenshots !== search) return;
          if ($scope.query !== search.query) {
            $scope.screenshots = null;
            return;
          }
          if (ids.size) $scope.query = search.query = 'units:' + Array.from(ids).join('|');
          search.isOwnQuery = ids.size > 0;
          search.text = isOutdated ? ImageSearch.OUTDATED
            : lost && !search.previews.length ? 'Could not read the screenshot'
            : (!count ? 'No characters recognized. Use an unedited screenshot of the game with whole portraits.'
              : count + (count === 1 ? ' portrait' : ' portraits') + ' recognized')
            + (lost ? ', ' + lost + (lost === 1 ? ' file' : ' files') + ' could not be read' : '');
        });
      }

      $scope.pickScreenshots = function () {
        document.getElementById('screenshotInput').click();
      };

      $scope.showScreenshots = function () {
        document.getElementById('screenshotDialog').showModal();
      };

      $scope.closeScreenshots = function () {
        if ($scope.screenshots.isOwnQuery) $scope.clearQuery();
        $scope.screenshots = null;
      };

      // From the button, the clipboard or dropped onto the page.
      function takeScreenshots(e, files) {
        var images = Array.from(files).filter(function (file) { return file.type.startsWith('image/'); });
        if (!images.length) return;
        e.preventDefault();
        $scope.$applyAsync(function () { findInScreenshots(images); });
      }
      document.addEventListener('change', function (e) {
        if (e.target.id !== 'screenshotInput') return;
        takeScreenshots(e, e.target.files);
        e.target.value = ''; // The same file again is a change, too.
      });
      document.addEventListener('paste', function (e) { takeScreenshots(e, e.clipboardData.files); });
      // A portrait dragged within the page, e.g. between crew slots, can carry its picture as a file as well.
      var isOwnDrag = false;
      document.addEventListener('dragstart', function () { isOwnDrag = true; }, true);
      document.addEventListener('dragend', function () { isOwnDrag = false; }, true);
      document.addEventListener('dragover', function (e) { if (!isOwnDrag && e.dataTransfer.types.includes('Files')) e.preventDefault(); });
      document.addEventListener('drop', function (e) {
        var isOwn = isOwnDrag;
        isOwnDrag = false; // The crew replaces the dragged portrait, then `dragend` may never come.
        if (isOwn || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        takeScreenshots(e, e.dataTransfer.files);
      });

      // Both the picker and Crew Check replace the text, even before the URL catches up. The picker keeps its operators.
      $scope.keepOperators = FilterSearch.keepOperators;
      $rootScope.applySuggestion = function (suggestion, query) {
        $scope.query = query || "";
        FilterSearch.apply($rootScope.filters, suggestion.chosen || suggestion[0]);
      };

      $rootScope.$watch("filtersOpen", function (isOpen) { if (isOpen) $scope.filtersWereOpen = true; });

      $scope.sortOptions = CharUtils.getSortOptions($rootScope.table.columns);
      $scope.sort = { by: $scope.sortOptions[0] };

      $scope.sortTable = function () {
        var sort = function () {
          // The newest first among equals.
          window.charTable.setSort([
            { column: 'col0', dir: 'desc' },
            { column: $scope.sort.by.field, dir: $scope.sort.by.dir }
          ]);
        };
        if (CharUtils.rumbleColumns.some(function (column) { return column.field === $scope.sort.by.field; })) CharUtils.loadRumble(true).then(sort);
        else sort();
      };

      // What the list can hide. The first one is also there in the Rumble view, the others belong to the PvE view.
      $scope.listParts = [
        { field: 'tags', label: 'Tags' },
        { field: 'special', label: 'Special', icon: 'SCD' },
        { field: 'captain', label: 'Captain', icon: 'section-captain' }
      ];
      // Phones have their own choice and start without all of them, as each one makes the cards higher.
      var phone = window.matchMedia('(max-width: 768px)');
      var getPartsKey = function () { return phone.matches ? 'optc-shown-parts-phone' : 'optc-shown-parts'; };
      var loadParts = function () {
        $rootScope.shownParts = Object.assign({ tags: false, special: !phone.matches, captain: !phone.matches }, $storage.get(getPartsKey(), {}));
      };
      loadParts();
      phone.addEventListener('change', function () { $scope.$applyAsync(loadParts); });
      $scope.togglePart = function (field) {
        $rootScope.shownParts[field] = !$rootScope.shownParts[field];
        $storage.set(getPartsKey(), $rootScope.shownParts);
      };

      $scope.toggleDesign = function () {
        $storage.set('optc-design', $rootScope.classic ? 'new' : 'classic');
        window.location.reload();
      };

      $scope.saveFuzzy = function () {
        $storage.set("fuzzy", $rootScope.table.fuzzy);
        $rootScope.table.refresh();
      };

      $scope.theme = $storage.get('optc-theme', 'dark');
      var applyTheme = function(theme, target) {
        target.classList.remove('light-mode', 'dark-mode', 'frappe', 'macchiato', 'modal-light', 'modal-dark', 'modal-frappe', 'modal-macchiato');
        // The colors of the character details.
        target.classList.add('modal-' + theme);
        if (theme === 'frappe') {
          target.classList.add('light-mode', 'frappe');
        } else if (theme === 'macchiato') {
          target.classList.add('dark-mode', 'macchiato');
        } else if (theme === 'light') {
          target.classList.add('light-mode');
        } else {
          target.classList.add('dark-mode');
        }
      };

      applyTheme($scope.theme, document.documentElement);

      var themeCycle = ['light', 'frappe', 'macchiato', 'dark'];
      var themeIcons = {
        'dark': 'dark_mode',
        'light': 'light_mode',
        'frappe': 'brightness_medium',
        'macchiato': 'nightlight_round'
      };

      $scope.toggleTheme = function() {
        var currentIndex = themeCycle.indexOf($scope.theme);
        var nextIndex = (currentIndex + 1) % themeCycle.length;
        $scope.theme = themeCycle[nextIndex];
        $storage.set('optc-theme', $scope.theme);
        applyTheme($scope.theme, document.documentElement);
      };

      $scope.getThemeIcon = function() {
        return themeIcons[$scope.theme] || 'dark_mode';
      };

      // Options and values set inside an ability filter, e.g. "Free Spirit, Turns: 3".
      function describeSubfilters(matcher, state) {
        return (matcher.submatchers || []).reduce(function (parts, submatcher, i) {
          var param = state.submatchers[i].param;
          if (param) parts.push(submatcher.description + (submatcher.type === 'option' ? '' : ' ' + param));
          return parts;
        }, []).join(', ');
      }

      function computeActiveFilters(filters) {
        var active = [];
        filters.types.forEach(function (t) {
          active.push({ id: 'type-' + t, category: 'types', value: t, label: 'Type: ' + t });
        });
        filters.classes.forEach(function (c) {
          active.push({ id: 'class-' + c, category: 'classes', value: c, label: 'Class: ' + c });
        });
        filters.tags.forEach(function (t) {
          active.push({ id: 'tag-' + t.name, category: 'tags', value: t, label: 'Tag: ' + t.name });
        });
        filters.stars.forEach(function (s) {
          active.push({ id: 'star-' + s, category: 'stars', value: s, label: s + '\u2605' });
        });
        if (filters.cost[0] !== 1 || filters.cost[1] !== 99) {
          active.push({ id: 'cost', category: 'cost', value: filters.cost, label: 'Cost: ' + filters.cost[0] + '-' + filters.cost[1] });
        }
        if (filters.rumbleCost[0] !== 1 || filters.rumbleCost[1] !== 99) {
          active.push({ id: 'rumbleCost', category: 'rumbleCost', value: filters.rumbleCost, label: 'Rumble Cost: ' + filters.rumbleCost[0] + '-' + filters.rumbleCost[1] });
        }
        Object.keys(window.exclusiveFilterLabels).forEach(function (key) {
          if (filters[key]) {
            var label = window.exclusiveFilterLabels[key];
            if (label.indexOf(': ') > 0) {
              if (key === 'shop') {
                var shopName = Object.keys(window.shops || {}).find(function (k) { return window.shops[k] === filters[key]; });
                label += (shopName || 'Unknown');
              } else {
                label += filters[key];
              }
            }
            active.push({ id: 'excl-' + key, category: key, value: filters[key], label: label });
          }
        });
        if (filters.debuffs) {
          var names = filters.debuffs.names, min = filters.debuffs.min;
          active.push({ id: 'debuffs', category: 'debuffs', label: 'Removes ' + (min < names.length ? min + '+ of ' : '') + names.join(', ') });
        }
        Object.keys(filters.farmable || {}).forEach(function (key) {
          var val = filters.farmable[key];
          if (val !== null && val !== undefined) {
            var opt = (window.farmableOptions || []).find(function (o) { return o.key === key; });
            if (opt) {
              active.push({ id: 'farmable-' + key, category: 'farmable', value: key, label: val ? opt.label : opt.hideLabel });
            }
          }
        });
        Object.keys(filters.nonFarmable || {}).forEach(function (key) {
          var val = filters.nonFarmable[key];
          if (val !== null && val !== undefined) {
            var opt = (window.nonFarmableOptions || []).find(function (o) { return o.key === key; });
            if (opt) {
              active.push({ id: 'nonfarmable-' + key, category: 'nonFarmable', value: key, label: val ? opt.label : opt.hideLabel });
            }
          }
        });
        Object.keys(filters.custom || {}).forEach(function (target) {
          Object.keys(filters.custom[target] || {}).forEach(function (group) {
            Object.keys(filters.custom[target][group].matchers || {}).forEach(function (name) {
              var matcher = filters.custom[target][group].matchers[name];
              if (matcher.enabled) {
                var definition = window.matchers[target][group][name];
                var options = describeSubfilters(definition, matcher);
                var other = otherSource(definition, matcher);
                var source = other ? target + ' or ' + other : target;
                active.push({ id: 'custom-' + target + '-' + group + '-' + name, category: 'custom', target: target, group: group, name: name, label: source + ': ' + name + (options ? ' (' + options + ')' : '') });
              } else if (matcher.fromReplace) delete matcher.fromReplace;
            });
          });
        });
        return active;
      }

      // Which sidebar section owns each filter. Used twice: header badges show
      // how many active filters sit under a section, and active-filter chips
      // jump to the section that owns them. Those with a `label` are the ability rows.
      var filterSections = [
        { id: 'tmkc-filter', categories: ['globalTM', 'globalKC', 'globalPKA', 'comodorevsempress'] },
        { id: 'type-filter', categories: ['types'] },
        { id: 'class-filter', categories: ['classes', 'dualUnits', 'vsUnits', 'superTypeUnits', 'exSuperUnits', 'classInclusive', 'noSingleClass', 'nodualUnits'] },
        { id: 'rarity-filter', categories: ['stars'] },
        { id: 'tag-filter', categories: ['tags', 'tagsStrict'] },
        // `banner` never reaches activeFilters: it is not an exclusiveFilterLabels key.
        { id: 'drop-filter', categories: ['drop', 'server', 'rr', 'socket', 'inkable', 'shop', 'farmable', 'nonFarmable'], extras: ['banner'], niche: true },
        { id: 'exclusion-filter', categories: ['noBase', 'noFodder', 'noEvos'], niche: true },
        { id: 'limit-container', custom: ['limit'], niche: true },
        { id: 'cost-container', categories: ['cost'], niche: true },
        { id: 'specCapt-filter', categories: ['katakuri', 'katakuriplus', 'katakuriv2', 'TMlaw', 'carrotwanda'], niche: true },
        { id: 'special-container', custom: ['special'], tab: 'pve-filters', label: 'Special', icon: 'SCD' },
        { id: 'captain-container', custom: ['captain'], tab: 'pve-filters', label: 'Captain Ability', icon: 'section-captain' },
        { id: 'super-container', custom: ['superSpecialCriteria', 'superSpecial'], tab: 'pve-filters', label: 'Super/VS Special', icon: 'section-vs' },
        { id: 'swap-container', custom: ['swap'], tab: 'pve-filters', label: 'Swap', icon: 'section-swap' },
        { id: 'sailor-container', custom: ['sailor'], tab: 'pve-filters', label: 'Sailor', icon: 'section-sailor' },
        { id: 'potential-container', custom: ['potential'], tab: 'pve-filters', label: 'Potential', icon: 'section-potential' },
        { id: 'support-container', custom: ['support'], tab: 'pve-filters', label: 'Support', icon: 'section-support' },
        { id: 'rumble-style-filter', categories: ['styleATK', 'styleDEF', 'styleRCV', 'styleSPT', 'styleDBF', 'styleBAL'], tab: 'rumble-filters' },
        { id: 'rumble-cost-container', categories: ['rumbleCost'], tab: 'rumble-filters' },
        { id: 'rumble-ability-container', custom: ['rumbleAbility'], tab: 'rumble-filters', label: 'Rumble Ability', icon: 'style-ATK' },
        { id: 'rumble-special-container', custom: ['rumbleSpecial'], tab: 'rumble-filters', label: 'Rumble Special', icon: 'SCD' },
        { id: 'rumble-resistance-container', custom: ['rumbleResistance'], tab: 'rumble-filters', label: 'Rumble Resistance', icon: 'BND' },
        { id: 'gp-ability-container', custom: ['gpAbility'], tab: 'rumble-filters', label: 'Grand Party Leader', icon: 'section-gp' },
        { id: 'gp-special-container', custom: ['gpSpecial'], tab: 'rumble-filters', label: 'Grand Party Burst', icon: 'effect-special-charge' },
        { id: 'charLog-container', categories: ['noLog', 'noMissing'] }
      ];

      var sectionById = {};
      var sectionByCategory = {};
      filterSections.forEach(function (section) {
        sectionById[section.id] = section;
        (section.categories || []).forEach(function (category) {
          sectionByCategory[category] = section;
        });
      });

      // These sections are nested inside Drop, so their inner panel has to be
      // opened as well before scrolling to them.
      var nestedSections = {
        shop: 'shops-filter',
        farmable: 'farmable-filter',
        nonFarmable: 'non-farmable-filter'
      };

      // Nested Drop panels carry their own count, so the badge hierarchy keeps
      // going from the section down to the panel a filter actually lives in.
      var dropPanels = [
        { id: 'shops-filter', categories: ['shop'] },
        { id: 'farmable-filter', categories: ['farmable'], extras: ['banner'] },
        { id: 'non-farmable-filter', categories: ['nonFarmable'] }
      ];
      var panelById = {};
      dropPanels.forEach(function (panel) { panelById[panel.id] = panel; });

      var filtersIn = function (section) {
        return ($scope.activeFilters || []).filter(function (filter) {
          return section.custom
            ? filter.category === 'custom' && section.custom.indexOf(filter.target) !== -1
            : section.categories.indexOf(filter.category) !== -1;
        });
      };

      var countFilters = function (section) {
        var count = filtersIn(section).length;
        (section.extras || []).forEach(function (key) {
          if ($rootScope.filters && $rootScope.filters[key]) count++;
        });
        return count;
      };

      $scope.sectionFilterCount = function (sectionId) {
        var section = sectionById[sectionId];
        return section ? countFilters(section) : 0;
      };

      $scope.filterIcon = Utils.getFilterIcon;
      $scope.abilitySections = filterSections.filter(function (section) { return section.label; });
      // Their filters are thousands of elements, so each section gets them when it opens for the first time.
      $(document).on("show.bs.collapse", ".ability-row > .collapse", function () {
        var scope = angular.element(this).scope();
        if ($rootScope.classic || scope.section.wasOpened) return;
        scope.section.wasOpened = true;
        scope.$digest();
      });
      $scope.sectionFilters = function (sectionId) {
        return filtersIn(sectionById[sectionId]);
      };

      // `ability` is what table.js looks for in the details of these units.
      var unitKinds = {
        dualUnits: { name: 'Dual', ability: 'swap' },
        vsUnits: { name: 'VS', ability: 'VSSpecial' }
      };
      var missingAbilities = {};

      // Why no filter in a section can match while only Dual or only VS is selected,
      // e.g. "Dual characters have no Support". Empty if the section is usable.
      $scope.missingAbility = function (section) {
        var filters = $rootScope.filters;
        if (!filters || !filters.dualUnits === !filters.vsUnits || section.id === 'potential-container') return '';
        if (!CharUtils.detailsLoaded || section.tab === 'rumble-filters' && !CharUtils.rumbleLoaded) return '';
        var kind = unitKinds[filters.dualUnits ? 'dualUnits' : 'vsUnits'];
        var key = kind.name + section.id;
        if (!missingAbilities.hasOwnProperty(key)) {
          var usable = section.custom.some(function (target) { return CharUtils.hasMatchingUnit(kind.ability, target); });
          missingAbilities[key] = usable ? '' : kind.name + ' characters have no ' + section.label;
        }
        return missingAbilities[key];
      };

      var countSections = function (condition) {
        return filterSections.filter(condition).reduce(function (count, section) { return count + countFilters(section); }, 0);
      };
      $scope.tabFilterCount = function (tabId) {
        return countSections(function (section) { return section.tab === tabId; });
      };
      $scope.moreFilterCount = function () {
        return countSections(function (section) { return section.niche; });
      };

      $scope.dropPanelFilterCount = function (panelId) {
        var panel = panelById[panelId];
        return panel ? countFilters(panel) : 0;
      };

      // The row/pill that renders a given active filter, so a chip can land on the
      // filter itself instead of the section that contains it.
      var findFilterElement = function (filter) {
        var nodes, i, fallback = null;
        if (filter.category === 'farmable' || filter.category === 'nonFarmable') {
          var panel = document.getElementById(
            filter.category === 'farmable' ? 'farmable-filter' : 'non-farmable-filter'
          );
          if (!panel) return null;
          nodes = panel.querySelectorAll('[data-key]');
          for (i = 0; i < nodes.length; i++) {
            if (nodes[i].getAttribute('data-key') !== filter.value) continue;
            if (nodes[i].classList.contains('active')) return nodes[i];
            if (!fallback) fallback = nodes[i];
          }
          return fallback;
        }
        if (filter.category === 'shop') {
          // Only one shop can be active at a time.
          nodes = document.querySelectorAll('#shops-filter .filter');
          for (i = 0; i < nodes.length; i++)
            if (nodes[i].classList.contains('active')) return nodes[i];
          return null;
        }
        var selector = '[data-filter-id="' + filter.id + '"]';
        return document.querySelector(selector + '.active') || document.querySelector(selector);
      };

      var flashElement = function (element, className) {
        element.classList.add(className);
        $timeout(function () {
          element.classList.remove(className);
        }, 1000);
      };

      // Opens one collapsed panel, reporting whether it was actually closed.
      var showCollapse = function (element) {
        if (!element) return false;
        var wasClosed = !element.classList.contains('in');
        $(element).collapse('show');
        return wasClosed;
      };

      $scope.revealFilter = function (filter) {
        if (filter.category === 'debuffs') return Object.assign($rootScope.crew, { open: true, tab: 'debuffs' });
        var section = filter.category === 'custom'
          ? filterSections.filter(function (s) { return s.custom && s.custom.indexOf(filter.target) !== -1; })[0]
          : sectionByCategory[filter.category];
        if (!section) return;

        var sectionElement = document.getElementById(section.id);
        if (!sectionElement) return;

        $rootScope.filtersOpen = true;
        if (section.label && !$rootScope.classic && !section.wasOpened) {
          // Its filters have to be there first.
          section.wasOpened = true;
          $timeout(function () { $scope.revealFilter(filter); });
          return;
        }

        var opened = false;
        var children = sectionElement.children || [];
        for (var c = 0; c < children.length; c++) {
          if (children[c].classList.contains('collapse'))
            opened = showCollapse(children[c]) || opened;
        }

        var nestedId = nestedSections[filter.category];
        if (nestedId) {
          var nested = document.getElementById(nestedId);
          if (nested) {
            var nestedChildren = nested.children || [];
            for (var n = 0; n < nestedChildren.length; n++) {
              if (nestedChildren[n].classList.contains('collapse'))
                opened = showCollapse(nestedChildren[n]) || opened;
            }
          }
        }

        var item = findFilterElement(filter);
        if ((item || sectionElement).closest('.niche')) $rootScope.moreFilters = true;
        // Open collapsed ancestors (PvE/Rumble tab, nested panels, custom filter groups).
        for (var node = (item || sectionElement).parentElement; node && node !== document.body; node = node.parentElement) {
          if (node.classList.contains('collapse') && !node.classList.contains('in')) {
            $(node).collapse('show');
            opened = true;
          }
        }
        if (item) {
          // An enabled matcher keeps its submatcher panel open, so reveal that too.
          var panels = item.querySelectorAll('.collapse');
          for (var i = 0; i < panels.length; i++) opened = showCollapse(panels[i]) || opened;
        }

        var applyReveal = function () {
          // A section without the selected kind of units (see missingAbility) stays closed.
          var visibleItem = item && item.offsetParent ? item : null;
          var focus = visibleItem || (nestedId && document.getElementById(nestedId)) || sectionElement;
          focus.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          flashElement(focus, visibleItem ? 'filter-item-flash' : 'filter-section-flash');
        };
        // Bootstrap animates collapse over ~350ms, so scrolling in the same tick
        // would measure the pre-animation layout and land at a stale offset.
        if (opened) $timeout(applyReveal, 360);
        else applyReveal();
      };

      $scope.$watch(
        function () { return $rootScope.filters; },
        function (filters) {
          if (!filters || Object.keys(filters).length === 0) {
            $scope.activeFilters = [];
            return;
          }
          $scope.activeFilters = computeActiveFilters(filters);
          updateSearch();
        },
        true
      );

      $scope.removeFilter = function (filter) {
        switch (filter.category) {
          case 'types':
          case 'classes':
          case 'tags':
          case 'stars':
            var arr = $rootScope.filters[filter.category];
            var idx = arr.indexOf(filter.value);
            if (idx > -1) arr.splice(idx, 1);
            break;
          case 'cost':
            $rootScope.filters.cost = [1, 99];
            break;
          case 'rumbleCost':
            $rootScope.filters.rumbleCost = [1, 99];
            break;
          case 'farmable':
            delete $rootScope.filters.farmable[filter.value];
            break;
          case 'nonFarmable':
            delete $rootScope.filters.nonFarmable[filter.value];
            break;
          case 'custom':
            $rootScope.filters.custom[filter.target][filter.group].matchers[filter.name].enabled = false;
            break;
          default:
            if (filter.category === 'shop' || (typeof filter.value === 'string' && window.exclusiveFilterLabels[filter.category] && window.exclusiveFilterLabels[filter.category].indexOf(': ') > 0)) {
              $rootScope.filters[filter.category] = null;
            } else {
              $rootScope.filters[filter.category] = false;
            }
        }
      };

      $scope.clearAllFilters = function () {
        if (!$rootScope.filters) return;
        CharUtils.resetFilters($rootScope.filters);
        resetFilterUI();
      };
    }
  );

  app.controller(
    "SidebarCtrl",
    function ($scope, $rootScope, $storage) {
      var isRareClass = function (name) { return name === "Evolver" || name === "Booster"; };
      $scope.moreClasses = window.availableClasses.filter(isRareClass);
      $scope.mainClasses = window.availableClasses.filter(function (name) { return $rootScope.classic || !isRareClass(name); });
      $scope.mainStars = $rootScope.classic ? [] : ['5', '5+', '6', '6+'];
      $scope.moreStars = ['1', '2', '3', '4', '4+', '5', '5+', '6', '6+'].filter(function (stars) { return $scope.mainStars.indexOf(stars) < 0; });
      $scope.showsClassOptions = function () {
        var filters = $rootScope.filters;
        return $rootScope.classic || filters.classes.length > 0 || filters.classInclusive || filters.noSingleClass;
      };
      $scope.sortTags = function (byColor) {
        $scope.tagsByColor = byColor;
        $scope.tagGroups = byColor ? CharUtils.groupByColor(window.availableTags) : CharUtils.groupByLetter(window.availableTags);
        $storage.set('optc-tags-by-color', byColor);
      };
      $scope.sortTags(!$rootScope.classic && $storage.get('optc-tags-by-color', false));
      $scope.farmableOptions = window.farmableOptions;
      $scope.nonFarmableOptions = window.nonFarmableOptions;
      $scope.shops = window.shops;
      $scope.banners = window.banners;

      $scope.clearFilters = function (resetUI) {
        if (!$rootScope.filters || Object.keys($rootScope.filters).length === 0) {
          $rootScope.filters = { custom: {} };
          for (const target in window.matchers) {
            $rootScope.filters.custom[target] = {};
            for (const group in window.matchers[target]) {
              $rootScope.filters.custom[target][group] = { expanded: false, matchers: {} };
              for (const name in window.matchers[target][group]) {
                $rootScope.filters.custom[target][group].matchers[name] = { enabled: false };
                if (window.matchers[target][group][name].submatchers) {
                  $rootScope.filters.custom[target][group].matchers[name].submatchers = [];
                  for (const j in window.matchers[target][group][name].submatchers) {
                    $rootScope.filters.custom[target][group].matchers[name].submatchers[j] = {};
                  }
                }
              }
            }
          }
        }

        CharUtils.resetFilters($rootScope.filters);
        if (resetUI !== false) resetFilterUI();
      };

      // Build the filter tree before the sidebar exists, so skip its DOM reset.
      $scope.clearFilters(false);

      $scope.toggleFilters = function () {
        var expand = !$rootScope.filters.toggle;
        // Tabs show one panel at a time, so they keep their state.
        $("#leftContainer animate-collapse + div.collapse").not($rootScope.classic ? ".filter-tabs-2 > * > .collapse" : ".filter-tab > .collapse").collapse(
          expand ? "show" : "hide"
        );
        $rootScope.filters.toggle = expand;
      };

      $scope.onFilterClick = function (e, value) {
        var type = null;
        if (e.target.hasAttribute("ng-model"))
          type = e.target.getAttribute("ng-model");
        else {
          var target = $(e.target);
          var child = target.find(".filter[ng-model]").first();
          if (child.length > 0) type = child.attr("ng-model");
          else {
            var parent = target.closest(".filter[ng-model]").first();
            if (parent.length > 0) type = parent.attr("ng-model");
          }
        }
        if (type === null) return;
        type = type.split(/\./)[1];
        $rootScope.filters[type] =
          $rootScope.filters[type] == value ? null : value;
      };

      $scope.onTypeClick = function (e, value) {
        if ($rootScope.filters.types.indexOf(value) == -1) {
          $rootScope.filters.types.push(value);
        } else
          $rootScope.filters.types.splice(
            $rootScope.filters.types.indexOf(value),
            1
          );
      };

      $scope.onClassClick = function (e, clazz) {
        if ($rootScope.filters.classes.indexOf(clazz) == -1) {
          $rootScope.filters.classes.push(clazz);
        } else
          $rootScope.filters.classes.splice(
            $rootScope.filters.classes.indexOf(clazz),
            1
          );
      };

      $scope.onTagsClick = function (e, tags) {
        if ($rootScope.filters.tags.indexOf(tags) == -1) {
          $rootScope.filters.tags.push(tags);
        } else
          $rootScope.filters.tags.splice(
            $rootScope.filters.tags.indexOf(tags),
            1
          );
      };

      $scope.onStarsClick = function (e, stars) {
        if ($rootScope.filters.stars.indexOf(stars) == -1)
          $rootScope.filters.stars.push(stars);
        else
          $rootScope.filters.stars.splice(
            $rootScope.filters.stars.indexOf(stars),
            1
          );
      };

      $scope.onDropFilterClick = function (e, type, key, value) {
        if (!$rootScope.filters.hasOwnProperty(type))
          $rootScope.filters[type] = {};
        $rootScope.filters[type][key] =
          $rootScope.filters[type][key] == value ? null : value;
      };

      $scope.filterData = window.matchers;

      $scope.repeat = function (n) {
        return n < 1 ? [] : new Array(n);
      };
    }
  );

  app.controller(
    "DetailsCtrl",
    function (
      $scope,
      $rootScope,
      $state,
      $stateParams,
      $timeout,
      $storage,
      $http
    ) {
      $scope.characterLog = $rootScope.characterLog;
      $scope.checkLog = $rootScope.checkLog;

      $scope.rumble = undefined;
      $scope.styleName = Utils.getStyleName;

      // data - use string ID for ById lookups
      var id = $stateParams.id;
      $scope.id = id;
      $scope.unit = window.units[id];
      $scope.hybrid = $scope.unit.class && Array.isArray($scope.unit.class);
      $scope.dualunit = $scope.unit.type === null && $scope.unit.id && !$scope.unit.id.includes('-');
      $scope.char1 = null;
      $scope.char2 = null;

      if ($scope.dualunit && $scope.unit.id) {
        var baseId = $scope.unit.id;
        $scope.char1 = window.units[baseId + '-1'];
        $scope.char2 = window.units[baseId + '-2'];
      }

      $scope.getTagsForUnit = function (unit) {
        if (unit.id.includes('-')) {
          const baseId = unit.id.slice(0, -2);
          const index = parseInt(unit.id.slice(-1)) - 1;
          const tags = window.tags?.[baseId];
          return tags[index] || [];
        }
        const tags = window.tags?.[unit.id];
        return tags || [];
      };

      $scope.getCategoryClass = function (tag) {
        const match = window.availableTags.find((t) => t.name === tag);
        return match ? `tag-category-${match.category}` : "";
      };

      $scope.details = window.details[id];
      $scope.cooldown = window.cooldowns[String(id)] || null;
      $scope.evolution = window.evolutions[id];
      $scope.families = window.families[id];
      $scope.farmableVersions = CharUtils.getFarmableVersions(Utils.searchEvolutionTree(id));
      $scope.displayFamily = $scope.families ? $scope.families.join(" & ") : "";

      var showRumble = function () {
        if (!window.rumble[id]) return;
        $scope.rumble = window.rumble[id].character1 ? window.rumble[id].character1 : window.rumble[id];
        $scope.rumble2 = window.rumble[id].character2;
      };
      showRumble();
      if (!CharUtils.rumbleLoaded) CharUtils.loadRumble().then(function () { $scope.$applyAsync(showRumble); });

      $scope.showAllRumbleLevels = false;

      $scope.hasRumbleLLB = function(data) {
        return data && (data.festResistance?.llbbase || data.festAbility?.llbbase || data.festSpecial?.llbbase);
      };

      $scope.hasGrandPartyLLB = function(data) {
        return data && (data.festGPAbility?.llbbase || data.festGPSpecial?.llbbase);
      };

      $scope.isArray = Array.isArray;

      // derived data
      var evolvesFrom = Utils.searchBaseForms(id);
      $scope.evolvesFrom = [];
      for (var from in evolvesFrom) {
        for (var i = 0; i < evolvesFrom[from].length; ++i)
          $scope.evolvesFrom.push({
            from: parseInt(from, 10),
            to: $scope.id,
            via: evolvesFrom[from][i],
          });
      }
      $scope.usedBy = CharUtils.searchEvolverEvolutions(id);
      $scope.drops = CharUtils.searchDropLocations(id);
      $scope.manuals = CharUtils.searchDropLocations(-id);
      $scope.collapsed = {
        to: true,
        from: true,
        used: true,
        drops: true,
        manuals: true,
        families: true,
      };

      // hidden elements
      var hasStats = [
        "minHP",
        "minATK",
        "minRCV",
        "maxHP",
        "maxATK",
        "maxRCV",
      ].some(function (x) {
        return $scope.unit[x];
      });
      $scope.hidden = {
        stats: !hasStats,
        abilities: !window.details.hasOwnProperty($scope.id),
      };

      // events/functions
      $scope.getEvos = CharUtils.getEvolversOfEvolution;
      $scope.sizeOf = function (target) {
        return Object.keys(target).length;
      };
      $scope.withButton = $stateParams.previous.length > 0;
      $scope.onBackClick = function () {
        var previous = $stateParams.previous.splice(-1)[0];
        $state.go("main.search.view", {
          id: previous,
          previous: $stateParams.previous,
          query: $stateParams.query || ''
        });
      };
      $scope.openBigThumbTab = function (id) {
        console.log(Utils.getBigThumbnailUrl(id, ".."));
        window.open(Utils.getBigThumbnailUrl(id, ".."), "_blank");
      };
      $scope.getPrevious = function () {
        return $stateParams.previous.concat($scope.id);
      };
      $scope.isCaptainHybrid =
        $scope.details &&
        $scope.details.captain &&
        ($scope.details.captain.global ||
          $scope.details.captain.base ||
          $scope.details.captain.combined ||
          $scope.details.captain.character1);
$scope.isSailorHybrid =
        $scope.details &&
        $scope.details.sailor &&
        ($scope.details.sailor.global ||
          $scope.details.sailor.level1 ||
          $scope.details.sailor.combined ||
          $scope.details.sailor.character1);
      $scope.isString = function(value) {
        return typeof value === 'string';
      };
      $scope.isSpecialHybrid =
        $scope.details &&
        $scope.details.special &&
        ($scope.details.special.global ||
          $scope.details.special.base ||
          $scope.details.special.character1);
      $scope.isCooldownHybrid =
        $scope.cooldown && Array.isArray($scope.cooldown[0]);
      $scope.isSpecialStaged =
        $scope.details &&
        $scope.details.special &&
        (($scope.details.special.base &&
          Array.isArray($scope.details.special.base)) ||
          Array.isArray($scope.details.special));
      $scope.isLLBSpecialStaged = [false, false, false, false, false];
      if ($scope.details && $scope.details.lLimit) {
        for (const [key, value] of Object.entries($scope.details.lLimit)) {
          $scope.isLLBSpecialStaged[key] =
            $scope.details.lLimit[key] &&
            $scope.details.lLimit[key].special &&
            $scope.details.lLimit[key].special.base &&
            Array.isArray($scope.details.lLimit[key].special.base)
              ? true
              : false;
        }
      }
      $scope.isLimitStaged =
        $scope.details &&
        $scope.details.limit &&
        Array.isArray($scope.details.limit);
      $scope.isPotentialStaged =
        $scope.details &&
        $scope.details.potential &&
        Array.isArray($scope.details.potential);
      $scope.isSupportStaged =
        $scope.details &&
        $scope.details.support &&
        Array.isArray($scope.details.support);
      $scope.isLastTapStaged =
        $scope.details &&
        $scope.details.lastTap &&
        Array.isArray($scope.details.lastTap);
      $scope.isSwapHybrid =
        $scope.details && $scope.details.swap && $scope.details.swap.base;
      $scope.isVSConditionHybrid =
        $scope.details &&
        $scope.details.VSCondition &&
        $scope.details.VSCondition.character1;
      $scope.isVSSpecialHybrid =
        $scope.details &&
        $scope.details.VSSpecial &&
        $scope.details.VSSpecial.character1;

      $scope.statPreference = 0;
      $scope.$watch("statPreference", function (value) {
        $scope.statPreference = value;
        return;
      });

      if (!$rootScope.classic) addCharacterFrame();

      // Data of the new design: the frame around the image, icons and cooldowns above the abilities.
      function addCharacterFrame() {
        var unit = $scope.unit;
        var details = $scope.details || {};
        var forms = $scope.dualunit ? [$scope.char1, $scope.char2] : [];
        var name = Utils.splitUnitName(unit.name);
        var differs = function (stage, other) {
          return ["HP", "ATK", "RCV"].some(function (stat) { return unit[stage + stat] !== unit[other + stat]; });
        };

        $scope.stage = { llb: true };

        $scope.frame = {
          name: name[0],
          subtitle: name[1],
          image: Utils.getBigThumbnailUrl(unit.id, ".."),
          forms: forms,
          // VS units have no class of their own.
          classOwners: unit.class ? [unit] : forms,
          marks: [
            { icon: "filter-dual", name: "Dual", section: "swap" },
            // The game labels characters that can only support, no tag says so.
            details.captain || details.special || details.sailor ?
              { icon: "section-support-button", name: "Support", section: "support" } :
              { icon: "card-supporter", name: "Supporter", section: "support" },
            { icon: "card-super-tandem", name: "Super Tandem", section: "superTandem" },
            { icon: "card-super-tandem-boost", name: "Super Tandem Boost", section: "superTandemBoost" },
            { icon: "card-rush", name: "Rush", section: "rush" },
            { icon: "card-final-tap", name: "Last Tap", section: "lastTap" }
          ].filter(function (mark) {
            var ability = details[mark.section];
            return ability && ability.length !== 0; // a few units have an empty support list
          }),
          kind: getKind(details),
          // `CharUtils.checkMatcher` appends texts without a name to the potentials.
          potentials: [].concat(details.potential || []).filter(function (potential) { return potential.Name; })
            .map(function (potential) {
              return {
                name: potential.Name,
                icon: getPotentialIcon(potential.Name),
                text: potential.Name.replace("Damage Limit Break:", "DMG"), // has no icon yet
                level: potential.description.length
              };
            }),
          // The stats of the last Limit Break, at the level of the unit without Level Limit Break.
          stats: ["HP", "RCV", "ATK"].map(function (stat) {
            return { name: stat, value: unit["limitex" + stat] || unit["max" + stat] };
          }),
          limitBreak: differs("limitex", "limit") ? "LB+" : differs("limit", "max") ? "LB" : "",
          combo: unit.combo || forms.map(function (form) { return form.combo; }).join(" / "),
          stars: "\u2605".repeat(parseInt(unit.stars, 10)),
          plus: /\+$/.test(unit.stars),
          // Staged specials list the cooldown of each stage in their text.
          cooldowns: $scope.cooldown && !$scope.isSpecialStaged ? getCooldowns($scope.cooldown) : []
        };

        function getKind(details) {
          if (details.VSSpecial) return { icon: "card-vs", name: "VS", section: "vsSpecial" };
          if (!details.superSpecial) return null;
          if (CharUtils.isExSuper(id)) return { icon: "card-ex-super", name: "EX Super", section: "superSpecial" };
          // e.g. "transforms [STR] characters into Super [STR] characters", some say "to Super Shooter"
          return /to Super \[/.test(JSON.stringify(details.superSpecial)) ?
            { icon: "card-super-type", name: "Super Type", section: "superSpecial" } :
            { icon: "card-super-class", name: "Super Class", section: "superSpecial" };
        }

        // Finds "[PSY] Damage Reduction" and "Reduce No Healing duration" under the names of the filters.
        function getPotentialIcon(name) {
          var icons = Object.assign({}, window.filterIcons.any, window.textIcons, {
            "No Healing": "NHR", "Sailor Despair": "SDP", "Healing Reduction": "effect-healing-reduction",
            "Ship Bind Resistance": "SHBD", "Super Tandem Boost": "STND", "Triple Special Activation": "DBS"
          });
          var key = name.replace(/^\[(\w+)\] (.+)/, "$2: $1").replace(/^Reduce | duration$/g, "");
          return icons[key] || icons[key.split("/")[0]] || "";
        }

        function getCooldowns(cooldown) {
          return [
            { name: "", less: 0 },
            { name: "LB", less: unit.limitCD },
            { name: "LB+", less: unit.limitexCD }
          ].filter(function (row, i, rows) {
            return i === 0 || (row.less && row.less !== rows[i - 1].less);
          }).map(function (row) {
            return { name: row.name, turns: [].concat(cooldown).map(function (turns) { return turns - row.less; }).join(" \u2192 ") };
          });
        }
      }
    }
  );

  app.controller(
    "ColumnsCtrl",
    function ($scope, $rootScope, $state, $stateParams, $storage) {
      $scope.columns = {
        HP: false,
        ATK: false,
        RCV: false,
        Sockets: false,
        "Limit Break HP": false,
        "Limit Break ATK": false,
        "Limit Break RCV": false,
        "Limit Break: Expansion HP": false,
        "Limit Break: Expansion ATK": false,
        "Limit Break: Expansion RCV": false,
        "HP/ATK": false,
        "HP/RCV": false,
        "ATK/RCV": false,
        "ATK/CMB": false,
        CMB: false,
        "ATK/cost": false,
        "HP/cost": false,
        "Minimum cooldown": false,
        "Initial cooldown": false,
        "Minimum Limit Break cooldown": false,
        "Initial Limit Break cooldown": false,
        "Minimum Limit Break Expansion cooldown": false,
        "Initial Limit Break Expansion cooldown": false,
        "MAX EXP": false,
        "Limit Break Sockets": false,
      };

      if ($rootScope.classic) delete $scope.columns.Sockets; // always visible there

      var additionalColumns = $storage.get("charColumns", []);

      additionalColumns.forEach(function (x) {
        if ($scope.columns.hasOwnProperty(x)) $scope.columns[x] = true;
      });

      $scope.save = function () {
        var result = Object.keys($scope.columns).filter(function (x) {
          return $scope.columns[x];
        });
        $storage.set("charColumns", result);
        window.location.reload();
      };
    }
  );
})();
