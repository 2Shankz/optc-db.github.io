(function() {

var FilterSearch = { };

var MAX_SUGGESTIONS = 8;

// Display name of each matcher target, best first. `rumbleCost` is left out: it has a slider, not a filter.
var AREAS = {
    captain: 'Captain', special: 'Special',
    superSpecial: 'Super/VS Special', superSpecialCriteria: 'Super/VS Special Criteria',
    potential: 'Potential', sailor: 'Sailor', swap: 'Swap', support: 'Support', limit: 'Limit Break',
    rumbleSpecial: 'Rumble Special', rumbleAbility: 'Rumble Ability', rumbleResistance: 'Rumble Resistance',
    gpAbility: 'Grand Party Leader', gpSpecial: 'Grand Party Burst'
};

var TYPES = [ 'STR', 'DEX', 'QCK', 'PSY', 'INT' ];
var STARS = [ '1', '2', '3', '4', '4+', '5', '5+', '6', '6+' ];

// Everyday words that no filter name starts with.
var ALIASES = { cd: 'cooldown', dmg: 'damage', lb: 'limit break', remove: 'reduce', 'for': '' };

var getWords = function(text) {
    return Utils.normalizeText(text.toLowerCase()).replace(/['’]/g, '').match(/[a-z0-9]+\+?/g) || [ ];
};

/**
 * Lists every filter that can be suggested.
 * @returns {{entries: Object[], vocabulary: string[], unitNames: string, fuse: Fuse}} Each entry has `area`, `name`, `group` and `icon`
 * (HTML) to display it, and either `field` and `value` or `target`, `group`, `matcher` and `option` to find its state in
 * `$rootScope.filters`.
 */
FilterSearch.buildIndex = function() {
    var entries = [ ], vocabulary = new Set();

    var add = function(entry, rank, context) {
        entry.icon = entry.icon && Utils.getIcon(entry.icon);
        entry.rank = rank;
        entry.nameWords = getWords(entry.name);
        entry.areaWords = getWords(entry.area);
        entry.contextWords = getWords((entry.group || '') + ' ' + (context || ''));
        if (entry.group == 'Uncategorized') entry.contextWords = [ ];
        entry.nameWords.concat(entry.areaWords, entry.contextWords).forEach(function(word) { vocabulary.add(word); });
        entries.push(entry);
    };

    TYPES.forEach(function(type) {
        add({ area: 'Type', name: type, icon: 'type-' + type, field: 'types', value: type }, 0);
    });
    window.availableClasses.forEach(function(name) {
        add({ area: 'Class', name: name, icon: 'class-' + name, field: 'classes', value: name }, 0);
    });
    [ [ 'dualUnits', 'dual' ], [ 'vsUnits', 'vs' ], [ 'superTypeUnits', 'super' ], [ 'exSuperUnits', 'ex' ] ].forEach(function(x) {
        add({ area: 'Character', name: window.exclusiveFilterLabels[x[0]], icon: 'filter-' + x[1], field: x[0], value: true }, 0);
    });
    STARS.forEach(function(stars) {
        add({ area: 'Stars', name: stars, field: 'stars', value: stars }, 0);
    });
    window.availableTags.forEach(function(tag) {
        add({ area: 'Tag', name: tag.name, field: 'tags', value: tag }, 0);
    });

    var optionNames = new Set(TYPES.concat(window.availableClasses));
    Object.keys(AREAS).forEach(function(target, i) {
        Object.values(window.matchers[target]).flatMap(Object.values).forEach(function(matcher) {
            var addMatcher = function(name, option, context, stage) {
                add({
                    area: AREAS[target] + (stage ? ' · ' + stage + ' Stage' : ''), name: name, stage: stage,
                    icon: Utils.getFilterIcon(matcher.group, matcher.name) || Utils.getFilterIcon(matcher.group),
                    target: target, group: matcher.group, matcher: matcher.name, option: option,
                    optionWords: option === undefined || stage ? null : getWords(matcher.submatchers[option].description)
                }, i + 1, context);
            };
            addMatcher(matcher.name);

            var submatchers = matcher.submatchers || [ ], context = '';
            submatchers.forEach(function(submatcher, j) {
                if (submatcher.type == 'separator') context = submatcher.description;
                if (matcher.group === 'Auto+' && submatcher.type === 'option')
                    return addMatcher(matcher.name, j, context, submatcher.description);
                if (submatcher.type != 'option' || !optionNames.has(submatcher.description)) return;
                // "STR" can be there twice, e.g. below "From orbs:" and "To orbs:".
                var ambiguous = submatchers.some(function(other, k) {
                    return k != j && other.type == 'option' && other.description == submatcher.description;
                });
                addMatcher(matcher.name + ' > ' + (ambiguous && context ? context + ' ' : '') + submatcher.description, j, context);
            });
        });
    });

    vocabulary = Array.from(vocabulary);
    return {
        entries: entries,
        vocabulary: vocabulary,
        unitNames: Object.values(window.units).map(function(unit) { return getWords(unit.name).join(' '); }).join(' '),
        fuse: new window.Fuse(vocabulary, { threshold: 0.3, distance: 200, includeScore: true })
    };
};

// Map of every indexed word that `word` can stand for: 0 is the same word, 0.5 its beginning, from 1 on a similar word.
var matchWord = function(index, word) {
    var scores = new Map();
    // A part of a character name ("Enel") is no typo. Fuse throws on patterns longer than 32 characters.
    if (word.length > 3 && word.length <= 32 && !index.unitNames.includes(word)) {
        index.fuse.search(word).forEach(function(result) {
            var candidate = index.vocabulary[result.item];
            // Short words with a much longer match are no typos either.
            var isTypo = candidate[0] == word[0] && candidate.length - word.length <= word.length - 3;
            if (isTypo) scores.set(candidate, 1 + result.score);
        });
    }
    index.vocabulary.forEach(function(candidate) {
        if (candidate.startsWith(word)) scores.set(candidate, candidate == word ? 0 : 0.5);
    });
    return scores;
};

var isOperator = function(word) { return /[<>=]|\S:\S/.test(word); };

/**
 * @param {Object} index Result of `FilterSearch.buildIndex`
 * @param {string} query Text in the search box
 * @returns {Object[][]} The best filters that match every word of the query, in any order. One list per filter with
 * its entry for each ability that has it, e.g. Captain and Special.
 */
FilterSearch.search = function(index, query, limit = MAX_SUGGESTIONS) {
    // Operators ("type:str", "cost>20") and IDs only belong to the table search, the other words can be filters.
    query = query.split(/\s+/).filter(function(word) { return !isOperator(word); }).join(' ');
    if (/^\s*\d+\s*$/.test(query)) return [ ];

    var words = getWords(query).flatMap(function(word) {
        return ALIASES.hasOwnProperty(word) ? getWords(ALIASES[word]) : word;
    });
    if (words.length === 0) return [ ];

    var scoresPerWord = words.map(function(word) { return matchWord(index, word); });
    var best = function(scores, candidates) {
        return candidates.reduce(function(min, candidate) {
            return scores.has(candidate) ? Math.min(min, scores.get(candidate)) : min;
        }, Infinity);
    };

    var results = [ ];
    index.entries.forEach(function(entry) {
        // `typos` adds up the similar words, `distance` grows with every word of the name that was not asked for.
        var typos = 0, distance = entry.nameWords.length;
        // "Captain: ATK Boost" only covers boosts for a few turns. The usual captain boost is "Passive ATK Boost",
        // so that one comes first.
        if (entry.nameWords[0] == 'passive') distance -= 1.5;
        // "atk boost" means the filter itself, not one of its 13 types and classes.
        if (entry.optionWords && !scoresPerWord.some(function(scores) { return best(scores, entry.optionWords) < Infinity; }))
            return;
        for (var scores of scoresPerWord) {
            var inName = best(scores, entry.nameWords);
            var score = Math.min(inName, best(scores, entry.areaWords));
            if (score >= 1) {
                var inContext = best(scores, entry.contextWords);
                if (inContext < score) {
                    score = inContext;
                    distance += 1;
                }
            }
            if (score == Infinity) return;
            if (score >= 1) typos += score;
            if (score == inName) distance -= 1;
            distance += score;
        }
        // Captain and Special (and the unit filters) come before all other abilities.
        results.push({ entry: entry, typos: typos, other: entry.rank > 2, distance: distance });
    });

    var filters = new Map();
    results.sort(function(a, b) {
        return a.typos - b.typos || a.other - b.other || a.distance - b.distance || a.entry.rank - b.entry.rank;
    }).forEach(function(result) {
        var key = result.entry.name + '|' + result.entry.group;
        if (!filters.has(key)) filters.set(key, [ ]);
        filters.get(key).push(result.entry);
    });
    return Array.from(filters.values()).slice(0, limit);
};

/**
 * Turns a suggested filter on, with the same state as a click in the sidebar.
 * @param {Object} filters `$rootScope.filters`
 * @param {Object} entry One of the entries in the results of `FilterSearch.search`, also with a `multiplier` like ">=8"
 *      or with `params`, the values of the options by their index
 */
FilterSearch.apply = function(filters, entry) {
    if (entry.field) {
        if (!Array.isArray(filters[entry.field])) filters[entry.field] = entry.value;
        else if (filters[entry.field].indexOf(entry.value) == -1) filters[entry.field].push(entry.value);
        return;
    }

    var state = filters.custom[entry.target][entry.group].matchers[entry.matcher];
    // Turning a filter off keeps its options, they would narrow the result without the user asking for it.
    if (!state.enabled) (state.submatchers || [ ]).forEach(function(submatcher) { delete submatcher.param; });
    state.enabled = true;
    state.submatchersOpen = true;
    // Replace supplies indexed parameters. Picker suggestions and manual filters stay source-specific.
    if (entry.params && /^Reduce /.test(entry.group)) state.fromReplace = true;
    else delete state.fromReplace;

    var submatchers = window.matchers[entry.target][entry.group][entry.matcher].submatchers;
    if (entry.multiplier) {
        state.submatchers[submatchers.findIndex(function(submatcher) { return submatcher.description == 'Multiplier:'; })].param = entry.multiplier;
    }
    Object.keys(entry.params || { }).forEach(function(i) { state.submatchers[i].param = entry.params[i]; });
    if (entry.option === undefined) return;

    var radioGroup = submatchers[entry.option].radioGroup;
    submatchers.forEach(function(submatcher, i) {
        if (radioGroup && submatcher.type == 'option' && submatcher.radioGroup == radioGroup)
            state.submatchers[i].param = false;
    });
    state.submatchers[entry.option].param = true;
};

/** @returns {string} The operators of a query, e.g. "supports:4571", which stay when a filter replaces the other words */
FilterSearch.keepOperators = function(query) { return (query || '').split(/\s+/).filter(isOperator).join(' '); };

window.FilterSearch = FilterSearch;

angular.module('optc').run(function($rootScope, $timeout) {
    var index = null;

    $rootScope.suggestFilters = function(query) {
        if (!index) index = FilterSearch.buildIndex();
        return FilterSearch.search(index, query, Infinity);
    };

    // Opens the list again for the text in the search box, e.g. after a tap beside it has closed the list.
    $rootScope.showSuggestions = function() {
        var picker = document.getElementById('picker');
        picker.focus();
        // After the click, which closes the list, has reached the document.
        $timeout(function() {
            var model = angular.element(picker).controller('ngModel');
            var query = model.$viewValue;
            // uib-typeahead only looks for matches when the text changes.
            model.$setViewValue('');
            model.$setViewValue(query);
        });
    };
});

})();
