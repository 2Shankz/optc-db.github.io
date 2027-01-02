(function() {

// What a crew loses with a character that the player does not have, and the filters of the sidebar that find replacements.
var CrewSwap = { };

// Conditions and disadvantages, and what others in the list say better.
var IGNORED = /^(Ability Requirements|Bad Team Effects): |: (Delayed Effect|ATK Boost: |Status ATK Boost$|Healer: (?!End-of-Turn|Overheal))/;
// Many have it by the way.
var MINOR = /^(Damage Dealer: |Healer$|Enemy Status Displayer$)/;
// Of other effects only the best one counts.
var ADDS = /^(Special Cooldown Charge|Switch Effect Charge|VS Gauge Charge)$/;
// The number that tells which one is better, and how it looks.
var NUMBERS = [
    [ /^Fixed value:$/, ' damage' ], [ /Multiplier:$/, 'x' ], [ /Upper Bound:$/, 'x' ], [ /Lower Bound:$/, 'x' ], [ /Percentage:$/, '%' ], [ /Static Boost:$/, '' ], [ /Turns:$/, ' turns' ]
];
var FOR_ALL = /^(Universal|All enemy damage)$/;
var ORBS = /^(STR|DEX|QCK|PSY|INT|G|RCV|TND|BOMB|EMPTY|SUPERBOMB|RAINBOW|SEMLA|WANO|Matching)$/;

var effects = null;

// What the filters of the sidebar know about specials.
var getEffects = function() {
    if (effects) return effects;
    effects = [ { key: 'captain', group: 'Boost Damage and Stats', name: 'Passive ATK Boost', icon: 'section-captain', isCaptain: true,
        matcher: window.matchers.captain['Boost Damage and Stats']['Passive ATK Boost'] } ];
    Object.keys(window.matchers.special).forEach(function(group) {
        Object.keys(window.matchers.special[group]).forEach(function(name) {
            var icon = Utils.getFilterIcon(group, name), key = group + ': ' + name;
            if (IGNORED.test(key) || !icon && group !== 'Boost Damage and Stats') return;
            effects.push({ key: key, group: group, name: name, icon: icon, isDebuff: /^Reduce /.test(group), isMinor: MINOR.test(name), adds: ADDS.test(name),
                matcher: window.matchers.special[group][name] });
        });
    });
    effects.forEach(function(effect) {
        effect.numbers = flatten((effect.isDebuff ? NUMBERS.slice(-1) : NUMBERS).map(function(number) {
            return (effect.matcher.submatchers || [ ]).filter(function(submatcher) {
                return submatcher.type === 'number' && number[0].test(submatcher.description);
            }).map(function(submatcher) { return { name: submatcher.description, unit: number[1], groups: submatcher.groups }; });
        }));
    });
    return effects;
};

var flatten = function(value) { return [ ].concat.apply([ ], value); };

// Which options of the filter a text fulfills: for whom the effect is, which orbs, buffs or enemies it is about, and which orbs it takes.
var getOptions = function(effect, match) {
    var section = '', options = [ ];
    (effect.matcher.submatchers || [ ]).forEach(function(submatcher, index) {
        var name = submatcher.description;
        if (submatcher.type === 'separator') section = name;
        if (submatcher.type !== 'option') return;
        var isFor = FOR_ALL.test(name) || /types:$|classes:$/i.test(section);
        var isFrom = /^From/.test(section);
        var isAbout = !isFor && !isFrom && (name === 'All enemies' || (section ? /orbs:$|buffs$|^Others$/i.test(section) : ORBS.test(name)));
        if ((isFor || isFrom || isAbout) && submatcher.groups.some(function(group) { return submatcher.regex.test(match[group] || ''); }))
            options.push({ index: index, name: name, isAbout: isAbout, isFrom: isFrom });
    });
    // "All characters" fulfills each of the types and classes as well.
    var isForAll = options.some(function(option) { return FOR_ALL.test(option.name); });
    return options.filter(function(option) { return !isForAll || option.isAbout || option.isFrom || FOR_ALL.test(option.name); });
};

var getNames = function(options, field) {
    return options.filter(function(option) { return option[field]; }).map(function(option) { return option.name; });
};

/** @returns {Object[]} {value, unit, number, list, options, about, from, source} for each time that a text has an effect. `list`: for whom. */
var parse = function(effect, text, source) {
    // It knows what only helps the character itself.
    if (effect.isDebuff && effect.numbers.length) {
        var turns = DebuffCheck.getTurns(text, effect.name, source);
        return turns ? [ Object.assign({ value: turns, options: [ ], about: [ ], from: [ ], source: source }, getUnit(effect.numbers[0])) ] : [ ];
    }
    return Array.from(text.matchAll(new RegExp(effect.matcher.regex, 'gi'))).map(function(match) {
        var list = match[0].match(/Territory: ([^.;,]+?)(?: to the field|$)/) || match[0].match(/\bof ((?:(?! of )[^.;])+?) characters?\b/i);
        var options = getOptions(effect, match);
        return Object.assign({
            list: list && list[1], options: options, source: source, about: getNames(options, 'isAbout'), from: getNames(options, 'isFrom')
        }, getNumber(effect, match));
    });
};

var getUnit = function(number) { return { number: number.name, unit: number.unit }; };

var getNumber = function(effect, match) {
    return effect.numbers.map(function(number) {
        return Object.assign({ value: Math.max.apply(null, number.groups.map(function(group) {
            return match[group] && CharUtils.parseCapturedNumber(match[group]) || 0;
        }).concat(0)) }, getUnit(number));
    }).find(function(number) { return number.value; }) || { unit: '', value: 0 };
};

// How strong an effect is if it can stand in for another one: for everybody in the crew who has that one now, and about the same.
var getSubstituteValue = function(found, need, members) {
    if (need.value && found.unit !== need.unit) return 0;
    var isSame = !need.about.length || need.about[need.effect.name === 'Orb Control: Change' ? 'some' : 'every'](function(name) {
        return found.about.includes(name);
    });
    var isForAll = !found.list || members.every(function(id) {
        return need.list && !CrewCheck.isTarget(need.list, id) || CrewCheck.isTarget(found.list, id);
    });
    if (!isSame || !isForAll) return 0;
    // "All orbs" leaves these out, unless the text names them.
    var takesSame = need.from.every(function(name) { return found.from.includes(name) || found.from.includes('Any') && !/BLOCK/.test(name); });
    // Without a number, having it is all that counts.
    return need.value ? found.value : takesSame ? 1 : 0.5;
};

// All effects of one kind in a slot. Reading the conditions takes time, so the crew keeps its texts for the next effect.
var getEntries = function(effect, crew, slot) {
    if (!crew.slots[slot]) return [ ];
    var read = function(source) {
        var texts = crew.texts[slot];
        return texts[source] = texts[source] || CrewCheck.getActiveText(crew.slots, slot, crew.supports, source);
    };
    if (effect.isCaptain) return slot < 2 ? parse(effect, read('captain'), 'captain') : [ ];
    var support = crew.supports[slot];
    return flatten([ 'special' ].concat(effect.isDebuff ? [ slot < 2 ? 'captain' : 'sailor', 'potential' ] : [ ]).map(function(source) {
        return parse(effect, read(source), source);
    })).concat(!support ? [ ] : parse(effect, effect.isDebuff ? CrewCheck.getSupportText(support) :
        CrewCheck.getActiveSupport(support, crew.slots[slot]), 'support'));
};

// How much of an effect the crew has. Both captains boost ATK, so the other one cannot stand in.
var getNow = function(need, crew, ignored) {
    var entries = flatten(crew.slots.map(function(id, slot) {
        return slot === ignored || need.effect.isCaptain && slot !== need.slot ? [ ] : getEntries(need.effect, crew, slot);
    }));
    var members = crew.slots.filter(function(id, slot) { return id && slot !== need.slot; });
    var values = entries.map(function(entry) { return getSubstituteValue(entry, need, members); });
    if (!need.effect.adds) return Math.max.apply(null, values.concat(0));
    var sum = values.reduce(function(sum, value) { return sum + value; }, 0);
    // "To MAX" stays that, whatever the others have.
    return sum === Infinity ? sum : Math.max(sum - need.others, 0);
};

var copy = function(crew) { return { slots: crew.slots, supports: crew.supports, texts: crew.slots.map(function() { return { }; }) }; };

/**
 * What the crew needs from a slot to do the same as before.
 * @param {{slots: Array.<?number>, supports: Array.<?number>}} goal The crew before the first character was replaced
 * @param {{slots: Array.<?number>, supports: Array.<?number>}} crew The crew now
 * @param {number} slot Who should be replaced
 * @returns {Object[]} {effect, value, unit, list, about, source, full, now, isLost}: what the character brought, and what is missing since
 *      others were replaced. `now`: the value in the crew, `full` is the one from before. `isLost`: nobody else has it.
 */
CrewSwap.getNeeds = function(goal, crew, slot) {
    var needs = [ ];
    goal = copy(goal);
    crew = copy(crew);
    // Without the character, others can also lose a condition and what it does.
    var rest = copy({ slots: crew.slots.map(function(id, i) { return i === slot ? null : id; }), supports: crew.supports });
    getEffects().forEach(function(effect) {
        var found = goal.slots.map(function(id, i) {
            var isChanged = id !== crew.slots[i] || goal.supports[i] !== crew.supports[i];
            if (i !== slot && (!isChanged || effect.isCaptain)) return null;
            var best = getEntries(effect, goal, i).sort(function(a, b) { return b.value - a.value; })[0];
            if (!best) return null;
            // `value` becomes the sum of those that add up, a filter only finds one of them.
            var need = Object.assign(best, { effect: effect, slot: i, searched: best.value });
            if (effect.adds) {
                need.others = 0;
                need.others = getNow(need, goal, i);
                need.value = getNow(need, goal);
            }
            // Without a number, 1 is for having it.
            need.full = need.value || 1;
            need.now = getNow(need, crew);
            need.isLost = getNow(need, rest) < need.full;
            return i === slot || need.isLost ? need : null;
        }).filter(Boolean);
        // There is one filter for all of them.
        if (found.length) needs.push(found.sort(function(a, b) { return b.full - a.full; })[0]);
    });
    return needs;
};

/** @returns {boolean} Whether those who stayed lose one of their conditions */
CrewSwap.breaksConditions = function(goal, crew) {
    return goal.slots.some(function(id, i) {
        return id && id === crew.slots[i] && CrewCheck.getConditions(id).some(function(condition) {
            var isMissing = function(members) { return CrewCheck.evaluate(condition, members.slots, i, members.supports).status === 'missing'; };
            return (!condition.captainOnly || i < 2) && isMissing(crew) && !isMissing(goal);
        });
    });
};

/**
 * @param {string} [source] Where to search, by default where the effect came from
 * @returns {?Object} Entry for `FilterSearch.apply` that finds others with the effect, null if there is no such filter
 */
CrewSwap.getFilter = function(need, source) {
    // A character can only bring a support if somebody has it, so the special has to do the same.
    source = source || (need.source === 'support' ? 'special' : need.source);
    var effect = need.effect, matcher = (window.matchers[source][effect.group] || { })[effect.name];
    if (!matcher || source === 'support' && effect.isCaptain) return null;
    var params = { }, submatchers = matcher.submatchers || [ ];
    var number = submatchers.findIndex(function(submatcher) { return submatcher.description === need.number; });
    if (need.searched && number >= 0) params[number] = need.searched === Infinity ? '99' : String(need.searched);
    // Filters with the same name can have other options elsewhere.
    need.options.forEach(function(option) {
        // Others can take different orbs for the same result.
        if (!option.isFrom && (submatchers[option.index] || { }).description === option.name) params[option.index] = true;
    });
    // `DebuffCheck` only counts what helps everybody.
    var crewOption = submatchers.findIndex(function(submatcher) { return submatcher.description === 'Whole crew'; });
    if (effect.isDebuff && crewOption >= 0) params[crewOption] = true;
    return { target: source, group: effect.group, matcher: effect.name, params: params, hasNumber: number >= 0 };
};

// What a support can have that the crew does not lose: whom it supports (the search for supports does that), and its drawbacks.
var SKIPPED = [ 'Uncategorized', 'Bad Team Effects', 'Exclude Passive Base Stat Boost Only' ];
var isSkipped = function(matcher) { return SKIPPED.includes(matcher.group) || SKIPPED.includes(matcher.name) || /^Supporting Group/.test(matcher.name); };
var getMatcher = function(filter) { return window.matchers[filter.target][filter.group][filter.matcher]; };
// The sidebar keeps what is chosen in `param`.
var withParams = function(matcher, params) {
    return Object.assign({ }, matcher, { submatchers: (matcher.submatchers || [ ]).map(function(submatcher, i) {
        return params[i] ? Object.assign({ }, submatcher, { param: params[i] }) : submatcher;
    }) });
};

/**
 * What a support brings, as the filters of the sidebar that find it.
 * shortcut: numbers like turns or percentages are left out, any value counts; add them if players miss them.
 * @returns {Object[]} Entries for `FilterSearch.apply`
 */
CrewSwap.getSupportFilters = function(id) {
    var matchers = Object.values(window.matchers.support).flatMap(Object.values).filter(function(matcher) {
        return !isSkipped(matcher) && CharUtils.checkMatcher(matcher, id);
    });
    // Auto+ already tells the stage.
    var isAuto = matchers.some(function(matcher) { return matcher.group === 'Auto+'; });
    return matchers.filter(function(matcher) { return !isAuto || !/Stage Activated/.test(matcher.name); }).map(function(matcher) {
        var options = (matcher.submatchers || [ ]).map(function(submatcher, i) { return submatcher.type === 'option' ? i : -1; }).filter(function(i) { return i >= 0; });
        var found = options.filter(function(i) { return CharUtils.checkMatcher(withParams(matcher, { [i]: true }), id); });
        // When all options fit, as with "all characters", they tell nothing.
        var params = { };
        if (found.length < options.length) found.forEach(function(i) { params[i] = true; });
        return { target: 'support', group: matcher.group, matcher: matcher.name, params: params };
    });
};

/** @returns {boolean} Whether a unit has what a filter of `getSupportFilters` finds */
CrewSwap.hasFilter = function(id, filter) { return CharUtils.checkMatcher(withParams(getMatcher(filter), filter.params), id); };

window.CrewSwap = CrewSwap;

})();
