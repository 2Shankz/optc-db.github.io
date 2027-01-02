(function() {

// Which debuffs of a fight a crew can remove.
var DebuffCheck = { };

// The filters of the sidebar that read the turns from the texts. These come first, the others in the order of the sidebar.
var COMMON = {
    'Reduce Status Effects': [ 'Bind', 'Despair', 'Paralysis', 'Special Bind', 'ATK DOWN', 'Burn', 'Chain Coefficient Reduction', 'Chain Multiplier Limit/Chain Lock' ],
    'Reduce Enemy Effects': [ 'Percent Damage Reduction', 'Threshold Damage Reduction', 'Increased Defense', 'Barrier', 'Resilience', 'Damage Nullification' ]
};

/** @returns {Object[]} {name, debuffs} for the crew and the enemies, a debuff has `name`, `group`, `icon` and a `label` if the icon alone is not clear */
DebuffCheck.getDebuffs = function() {
    return Object.keys(COMMON).map(function(group) {
        var matchers = window.matchers.special[group], icons = { };
        var names = COMMON[group].concat(Object.keys(matchers).filter(function(name) { return !COMMON[group].includes(name); }));
        return {
            name: group === 'Reduce Enemy Effects' ? 'Enemies' : 'Crew',
            debuffs: names.filter(function(name) {
                return CrewCheck.getNumberGroups(matchers[name], 'Turns:').length && Utils.getFilterIcon(group, name);
            }).map(function(name) {
                var icon = Utils.getFilterIcon(group, name), isClear = !icons[icon];
                icons[icon] = true;
                return { name: name, group: group, icon: icon, label: isClear ? '' : name.replace(/ \(.*/, '') };
            })
        };
    });
};

var getMatcher = function(name, source) {
    return Object.keys(COMMON).map(function(group) { return (window.matchers[source][group] || { })[name]; }).find(Boolean);
};

/**
 * @param {string} source Where the text is from, each has its own filters: "special", "captain", "sailor", "potential" or "support"
 * @returns {number} By how many turns a text reduces a debuff of the whole crew or the enemies, Infinity for "completely"
 */
DebuffCheck.getTurns = function(text, name, source) {
    var matcher = getMatcher(name, source);
    if (!matcher) return 0;
    return Array.from(text.matchAll(new RegExp(matcher.regex, 'gi'))).reduce(function(best, match) {
        // "... by 5 turns on this character" leaves the others with it, "... for one character" helps nobody for sure.
        var rest = match[0].slice(match[0].lastIndexOf('duration')) + text.slice(match.index + match[0].length);
        if (/^duration (?:by [\d?-]+ turns?|completely) (?:on|for|of) (?!all characters)[^.,;]*?characters?\b/i.test(rest)) return best;
        return Math.max.apply(null, CrewCheck.getNumberGroups(matcher, 'Turns:').map(function(group) {
            return match[group] ? CharUtils.parseCapturedNumber(match[group]) : 0;
        }).concat(best));
    }, 0);
};

/**
 * Who can remove a debuff. Only reads the abilities: cooldowns, triggers and how many turns are necessary are up to the player.
 * @param {string} name
 * @param {Array.<?number>} crew IDs in the order of `CrewCheck.SLOTS`
 * @param {Array.<?number>} supports IDs of the supports in the same order
 * @returns {Object[]} {id, source, turns}, `source` is "special", "captain", "sailor", "potential" or "support"
 */
DebuffCheck.getHelpers = function(name, crew, supports) {
    return crew.map(function(id, slot) {
        if (!id) return [ ];
        // Captain abilities only work for both captains, sailor abilities only for the others.
        return [ 'special', slot < 2 ? 'captain' : 'sailor', 'potential' ].map(function(source) {
            return { id: id, source: source, turns: DebuffCheck.getTurns(CrewCheck.getActiveText(crew, slot, supports, source), name, source) };
        }).concat(supports[slot] ? {
            id: supports[slot], source: 'support', turns: DebuffCheck.getTurns(CrewCheck.getSupportText(supports[slot]), name, 'support')
        } : [ ]);
    }).flat().filter(function(helper) { return helper.turns; });
};

var removed = { };

/** @returns {number} How many of the debuffs the special of a character removes at once. Of a VS unit, the better one counts. */
DebuffCheck.countRemoved = function(id, names) {
    var character = CrewCheck.choose(id);
    return Math.max.apply(null, [ character, CrewCheck.getOther(character) ].filter(Boolean).map(function(character) {
        return names.filter(function(name) {
            var key = character + name;
            if (key in removed) return removed[key];
            var isRemoved = DebuffCheck.getTurns(CrewCheck.getSpecialText(character), name, 'special') > 0;
            // Until then, the text can be missing.
            if (CharUtils.detailsLoaded) removed[key] = isRemoved;
            return isRemoved;
        }).length;
    }));
};

/**
 * Who removes several debuffs saves places in the crew.
 * @param {string[]} names The debuffs of one stage
 * @returns {Object[]} {names, min} for the three highest numbers of debuffs that a special removes at once, for `filters.debuffs`
 */
DebuffCheck.getSearches = function(names) {
    if (names.length < 2) return [ ];
    var counts = new Set(Object.keys(window.units).filter(function(id) { return !id.includes('-'); }).map(function(id) {
        return DebuffCheck.countRemoved(id, names);
    }));
    return Array.from(counts).filter(function(count) { return count > 1; }).sort(function(a, b) { return b - a; }).slice(0, 3)
        .map(function(min) { return { names: names, min: min }; });
};

window.DebuffCheck = DebuffCheck;

})();
