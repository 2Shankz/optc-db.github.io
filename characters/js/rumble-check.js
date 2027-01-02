(function() {

// The crew check for Pirate Rumble. Nothing overlaps there: the levels of all boosts add up without a limit, and what the enemies
// take away counts against them. So the question is not which boost is too much, but who ends up with how many levels.
var RumbleCheck = { };

RumbleCheck.SLOTS = [ 'Main 1', 'Main 2', 'Main 3', 'Main 4', 'Main 5', 'Sub 1', 'Sub 2', 'Sub 3' ];
RumbleCheck.MAINS = 5;
RumbleCheck.MAX_COST = 300;

// The order on the screen and what one level is worth, as measured by https://github.com/jack-berry4/OPTC-Rumble-Sim
var STATS = {
    ATK: 75, HP: 250, DEF: 25, SPD: 5, RCV: 50, 'Critical Hit': '5%', Guard: '5%', 'Blow Away': '5%', 'Special CT': '3%', Accuracy: '2.5%', Shield: ''
};

// The sentences of the highest level, with the limit break if there is one.
var getTexts = function(ability) {
    var version = ability && (ability.llbbase || ability.base) || [ ];
    var levels = version.descriptions || version.description || version;
    var last = levels[levels.length - 1];
    return Array.isArray(last) ? last : levels;
};

// "[DEX]", "ATK-Style" or "Cerebral/Free Spirit [Straw Hat Pirates]": one of each part has to fit.
var parseTerm = function(term) {
    return term.match(/\[[^\]]+\]?|[^\[\s][^\[]*/g).map(function(part) {
        return (part[0] === '[' ? [ part ] : part.split('/')).map(function(name) {
            var style = name.match(/^\s*([A-Z]{3})-Style\s*$/);
            return style ? { field: 'style', value: style[1] } :
                CrewCheck.parseKind(name) || CrewCheck.parseKind(name.replace(/[\[\]]/g, '')) || { field: 'unknown', value: name.trim() };
        });
    });
};

var parseTarget = function(text) {
    var list = text.replace(/,? excluding self,?/i, '').replace(/,? in an? \w+, \w+ range/i, '').replace(/ with .*$/i, '')
        .replace(/^\d+ /, '').replace(/ ?\b(crew members?|enem(y|ies))\b/i, '').trim();
    return {
        self: list === 'self',
        excludesSelf: /excluding self/i.test(text),
        // "2 crew members with the lowest HP": who that is changes in the fight.
        limit: parseInt(text, 10) || Infinity,
        // "with Shield", "in a medium, radial range"
        depends: / with | range/i.test(text),
        terms: /^(self|all|)$/i.test(list) ? [ ] : list.split(/\s*,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+/).filter(Boolean).map(parseTerm)
    };
};

// "When there is 4 or more [Navy] crew members" counts the whole crew, "... crew members remaining" only who is left in the fight.
// "... or When Yasopp is on your crew" is one more alternative. "5 or more Shooter enemies" counts the other team.
var parseCondition = function(text) {
    var groups = [ ].concat.apply([ ], text.split(/ or (?=When )/).map(function(part) {
        var names = part.match(/^When (.+) (?:is|are) on (?:your crew|the enemy team)$/);
        var counts = part.match(/^(?:During Assault Rumble and|When there (?:is|are)) (\d or more .+ (?:crew members|enemies))$/i);
        var found = names ? [ CrewCheck.parseGroup(1, names[1]) ] :
            counts ? CrewCheck.parseCounts(counts[1].replace(/ (crew members|enemies)/g, ' characters')).groups : [ ];
        return found.map(function(group) { return Object.assign(group, { ofEnemies: /enem(y team|ies)$/.test(part) }); });
    }));
    return { text: text, isMode: /^During Assault Rumble/i.test(text), groups: groups };
};

var sections = { 'Rumble Ability': 'festAbility', 'Rumble Special': 'festSpecial', 'Super Special': 'festSuperSpecial' };
var sentences = { };

// All that the Rumble texts of a unit say, as {section, text, condition}.
var getSentences = function(id) {
    if (!CharUtils.rumbleLoaded) return [ ];
    return sentences[id] = sentences[id] || [ ].concat.apply([ ], Object.keys(sections).map(function(section) {
        return getTexts(CharUtils.getRumble(id)[sections[section]]).map(function(text) {
            // The effect after the comma starts in lower case or with a number, names in a list do not.
            var condition = text.match(/^((?:During|When|For|After|The first|If) .*?), (?=[a-z\d])/);
            return { section: section, text: text, condition: condition && parseCondition(condition[1]) };
        });
    }));
};

/**
 * What a unit does to the stats of its own crew and of the enemies.
 * @param {number|string} id of a unit or of the chosen character of a VS unit
 * @returns {Object[]} {section, text, condition, stats, level, seconds, onEnemies, target}, `level` is negative for "down" and counts
 *      everything that the text repeats.
 */
RumbleCheck.getEffects = function(id) {
    return getSentences(id).map(function(sentence) {
        var match = sentence.text.match(/(applies|inflicts) Lv\. ([\d.]+) (.+?) (?:up buff|down debuff) to (.+?)(?: for ([\d.]+) seconds)?(?: (\d+) times?)?\.$/i);
        if (!match) return null;
        // "The first 2 times this character lands a hit, applies ...": every time adds to the ones before.
        var times = sentence.condition && sentence.condition.text.match(/^The first (\d+) times/);
        return Object.assign({
            stats: match[3].split(/, | and /),
            level: (/^applies/i.test(match[1]) ? 1 : -1) * match[2] * (times ? times[1] : 1) * (match[6] || 1),
            seconds: match[5] ? parseFloat(match[5]) : null,
            onEnemies: /\benem(y|ies)\b/i.test(match[4]),
            target: parseTarget(match[4])
        }, sentence);
    }).filter(Boolean);
};

var isKind = function(id, kind) {
    if (kind.field === 'style') return CharUtils.getRumbleStats(id).style === kind.value;
    return kind.field !== 'unknown' && CrewCheck.isKind(id, kind);
};

var isTarget = function(target, id) {
    return !target.terms.length || target.terms.some(function(term) {
        return term.every(function(kinds) { return kinds.some(function(kind) { return isKind(id, kind); }); });
    });
};

var isAboutEnemies = function(condition) { return condition.groups.every(function(group) { return group.ofEnemies; }); };

/**
 * The `rules` for `CrewCheck.check`: conditions about the crew and whether it meets them.
 * @param {Array.<?number>} enemies Without them nothing is said about conditions that need enemies.
 */
RumbleCheck.getRules = function(enemies) {
    return {
        getConditions: function(id) {
            return RumbleCheck.getConditions(id).filter(function(condition) { return enemies.some(Boolean) || !isAboutEnemies(condition); });
        },
        evaluate: function(condition, crew) { return RumbleCheck.evaluate(condition, crew, enemies); }
    };
};

RumbleCheck.getConditions = function(id) {
    return getSentences(id).filter(function(sentence) { return sentence.condition && sentence.condition.groups.length; }).map(function(sentence) {
        var isMode = sentence.condition.isMode;
        return { section: sentence.section, text: sentence.text, groups: sentence.condition.groups, required: [ ],
            other: isMode ? 'During Assault Rumble' : '', needsOther: isMode };
    });
};

RumbleCheck.evaluate = function(condition, crew, enemies) {
    var groups = condition.groups.map(function(group) {
        var members = (group.ofEnemies ? enemies : crew).filter(Boolean);
        return Object.assign({ }, group, {
            have: members.filter(function(id) { return group.kinds.some(function(kind) { return isKind(id, kind); }); }).length,
            present: group.kinds.filter(function(kind) { return members.some(function(id) { return isKind(id, kind); }); })
        });
    });
    var isMet = groups.some(function(group) { return group.have >= group.count; });
    var isUnclear = groups.some(function(group) { return group.unknown.length; });
    // The player cannot do anything about the enemies.
    var failed = !isAboutEnemies(condition) ? 'missing' : enemies.some(Boolean) ? 'inactive' : 'unsure';
    return { status: isMet ? (condition.other ? 'unsure' : 'met') : isUnclear ? 'unsure' : failed, groups: groups, required: [ ], buffs: [ ], activation: null };
};

// "always" as long as the unit is on the field, "temporary" for a special or a moment of the fight, "missing" if the crew does not
// meet the condition, "inactive" if the enemies do not or if it belongs to another mode.
var getStatus = function(effect, crew, enemies) {
    var condition = effect.condition;
    if (condition && condition.isMode) return 'inactive';
    var status = condition && condition.groups.length ? RumbleCheck.evaluate(condition, crew, enemies).status : '';
    if (status === 'missing' || status === 'inactive') return status;
    return effect.section === 'Rumble Ability' && !effect.seconds && !effect.target.depends && (!condition || status === 'met') ? 'always' : 'temporary';
};

var getSlots = function(crew) { return Object.keys(crew).map(Number).filter(function(slot) { return crew[slot]; }); };

var isOnField = function(slot) { return slot < RumbleCheck.MAINS; };

// Everybody with what they do to the own crew and to the enemies.
var getMembers = function(crew, enemies) {
    return getSlots(crew).map(function(giver) {
        var effects = RumbleCheck.getEffects(crew[giver]).filter(function(effect) { return !effect.onEnemies || enemies.some(Boolean); });
        return { id: crew[giver], slot: giver, boosts: effects.map(function(effect) {
            var team = effect.onEnemies ? enemies : crew, target = effect.target;
            var reached = getSlots(team).filter(function(slot) {
                return target.self ? slot === giver : !(target.excludesSelf && slot === giver) && isTarget(target, team[slot]);
            });
            return Object.assign({ status: getStatus(effect, crew, enemies), reached: reached,
                isPartial: reached.filter(isOnField).length > target.limit }, effect);
        }) };
    });
};

/**
 * Who gives which levels and what everybody of a crew ends up with.
 * @param {Array.<?number>} crew IDs in the order of `RumbleCheck.SLOTS`
 * @param {Array.<?number>} enemies IDs of the other team, in the same order
 * @returns {{members: Object[], totals: Object[]}} `members`: {id, slot, boosts} for everybody of the crew who boosts somebody or
 *      weakens enemies, a boost is an effect with its `status`, `reached` (slots) and `isPartial` if only some of them get it.
 *      `totals`: {name, cells} per stat, a cell has the `slot` and `id`, the `level` at the start of the fight, `up` and `down` for what
 *      specials and conditions of both teams can change at most, and `parts`.
 */
RumbleCheck.getBoosts = function(crew, enemies) {
    var members = getMembers(crew, enemies), opponents = getMembers(enemies, crew);
    var getCell = function(name, slot) {
        var cell = { slot: slot, id: crew[slot], level: 0, up: 0, down: 0, parts: [ ] };
        var add = function(member, isEnemy) {
            // The ability of a sub does nothing before it enters the field.
            if (!isOnField(member.slot) && (isEnemy || member.slot !== slot)) return;
            var boosts = member.boosts.filter(function(boost) {
                return boost.onEnemies === isEnemy && /always|temporary/.test(boost.status) && !boost.isPartial &&
                    boost.stats.includes(name) && boost.reached.includes(slot);
            });
            var sum = function(section) {
                return boosts.reduce(function(sum, boost) { return boost.section === section ? sum + boost.level : sum; }, 0);
            };
            // A super special replaces the special.
            var weaker = Math.abs(sum('Super Special')) > Math.abs(sum('Rumble Special')) ? 'Rumble Special' : 'Super Special';
            boosts.forEach(function(boost) {
                if (boost.section === weaker) return;
                cell[boost.status === 'always' ? 'level' : boost.level < 0 ? 'down' : 'up'] += boost.level;
                cell.parts.push({ id: member.id, boost: boost, isEnemy: isEnemy });
            });
        };
        members.forEach(function(member) { add(member, false); });
        opponents.forEach(function(member) { add(member, true); });
        return cell;
    };
    return {
        members: members.filter(function(member) { return member.boosts.length; }),
        totals: Object.keys(STATS).map(function(name) {
            return { name: name, cells: getSlots(crew).map(function(slot) { return getCell(name, slot); }) };
        }).filter(function(stat) { return stat.cells.some(function(cell) { return cell.parts.length; }); })
    };
};

/**
 * Both teams side by side.
 * @returns {Object[]} {name, crew, enemy} per stat. Both have the average `level`, `up` and `down` of those on the field, as in
 *      `getBoosts`, and how much of the level they `gain` from their own team and `lose` to the other one.
 */
RumbleCheck.compare = function(crew, enemies) {
    var getAverages = function(team, others) {
        var totals = RumbleCheck.getBoosts(team, others).totals;
        return function(name) {
            var stat = totals.find(function(stat) { return stat.name === name; });
            var cells = stat ? stat.cells.filter(function(cell) { return isOnField(cell.slot); }) : [ ];
            var average = function(getLevel) {
                return cells.length ? Math.round(cells.reduce(function(sum, cell) { return sum + getLevel(cell); }, 0) / cells.length) : 0;
            };
            var getLost = function(cell) {
                return cell.parts.reduce(function(sum, part) {
                    return part.isEnemy && part.boost.status === 'always' ? sum + part.boost.level : sum;
                }, 0);
            };
            var level = average(function(cell) { return cell.level; }), lose = average(getLost);
            return { level: level, up: average(function(cell) { return cell.up; }), down: average(function(cell) { return cell.down; }),
                gain: level - lose, lose: lose };
        };
    };
    var getOwn = getAverages(crew, enemies), getEnemy = getAverages(enemies, crew);
    return Object.keys(STATS).map(function(name) { return { name: name, crew: getOwn(name), enemy: getEnemy(name) }; })
        .filter(function(stat) {
            return [ stat.crew, stat.enemy ].some(function(team) { return team.gain || team.lose || team.up || team.down; });
        });
};

/** @returns {string} What levels are worth, e.g. "+900" or "+60%", empty if that is not known */
RumbleCheck.getValue = function(stat, level) {
    if (!STATS[stat]) return '';
    return (level < 0 ? '-' : '+') + (Math.abs(level) * parseFloat(STATS[stat])).toLocaleString('en') + (/%/.test(STATS[stat]) ? '%' : '');
};

RumbleCheck.getCost = function(crew) {
    return crew.reduce(function(sum, id) { return sum + (CharUtils.getRumbleStats(id).rumbleCost || 0); }, 0);
};

/** @returns {string[]} Characters that are in the crew more than once, which the game does not allow. Both of a VS unit count. */
RumbleCheck.getRepeated = function(crew) {
    var members = crew.filter(Boolean);
    return members.map(function(id, i) {
        var before = [ ].concat.apply([ ], members.slice(0, i).map(function(other) { return window.families[CrewCheck.getUnitId(other)] || [ ]; }));
        return (window.families[CrewCheck.getUnitId(id)] || [ ]).find(function(name) { return before.includes(name); });
    }).filter(Boolean);
};

window.RumbleCheck = RumbleCheck;

})();
