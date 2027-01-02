(function() {

var CharUtils = { };

/* * * * * Reverse drop map * * * * */

var reverseDropMap = null;
var alternateDropMap = null;
var marks = { 'Story Island': 1, 'Booster and Evolver Island': 2, 'Rookie Mission': 4, 'Fortnight': 8, 'Raid': 16, 'Coliseum': 32, 'Treasure Map': 64, 'Ambush': 128, 'Kizuna Clash': 256, 'Arena': 512, 'Pirate Rumble': 1024, 'Special': 2048, 'Pirate King Adventure': 4096, 'Co-Op': 8192 };

var comparators = {
    "<": (a, b) => a < b,
    "<=": (a, b) => a <= b,
    ">": (a, b) => a > b,
    ">=": (a, b) => a >= b,
    "=": (a, b) => a == b,
}

var generateReverseDropMap = function() {
    reverseDropMap = { };
    for (var type in drops) {
        for (var island in drops[type]) {
            for (var stage in drops[type][island]) {
                var data = drops[type][island][stage];
                if (!data || data.constructor != Array) continue;
                for (var i=0;i<data.length;++i) {
                    if (data[i] < 0 || CharUtils.isFarmable(data[i], type)) continue;
                    else
                        flagUnit(data[i], type);
                }
            }
        }
    }
};


var addMark = function(value, type) {
    if (!value) value = 0;
    return (value | (marks[type] || 32));
};

var flagUnit = function(id, type) {
    reverseDropMap[id] = addMark(reverseDropMap[id], type);
    if (!evolutions[id]) return;
    if (evolutions[id].evolution.constructor != Array)
        flagUnit(evolutions[id].evolution, type);
    else for (var i=0;i<evolutions[id].evolution.length;++i)
        flagUnit(evolutions[id].evolution[i], type);
};


/* * * * * Public methods * * * * */

CharUtils.generateSearchParameters = function(query, filters) {
    var result = Utils.generateSearchParameters(query);
    if (result === null && Object.keys(filters).length === 0) return null;
    if (filters.class && filters.class.constructor != RegExp) filters.class = new RegExp(filters.class,'i');
    var temp = jQuery.extend({ },filters);
    temp.custom = [ ];
    for (const target in filters.custom) {
        for (const group in filters.custom[target]) {
            for (const name in filters.custom[target][group].matchers) {
                if (filters.custom[target][group].matchers[name].enabled) {
                    var matcherTemp = {...window.matchers[target][group][name]}; // clone to avoid affecting window.matchers
                    if (matcherTemp.submatchers) {
                        for (const [j, submatcher] of matcherTemp.submatchers.entries()) {
                            // avoid affecting submatchers in window.matchers
                            matcherTemp.submatchers[j] = {...submatcher, ...{param: filters.custom[target][group].matchers[name].submatchers[j].param}};
                        }
                    }
                    temp.custom.push(matcherTemp);
                }
            }
        }
    }
    if (Object.keys(temp).length > 0 || temp.custom.length > 0) {
        if (!result) result = { };
        result.filters = temp;
    }
    return result;
};

CharUtils.searchEvolverEvolutions = function(id) {
    var result = { }, current = parseInt(id,10);
    for (var key in evolutions) {
        var evolutionObj = Object.assign({}, evolutions[key]);
        var paddedId = ('000' + key).slice(-4);
        if (!evolutionObj.evolution) continue;
        if (evolutionObj.evolvers.indexOf(current) != -1) {
            if (!result[paddedId])
                result[paddedId] = [];
            result[paddedId].push(evolutionObj);
        }
        for (var i=0;i<evolutionObj.evolution.length;++i) { // Multiple evos
            if (evolutionObj.evolvers[i].indexOf(current) != -1) {
                if (!result[paddedId])
                    result[paddedId] = [];
                result[paddedId].push({
                    evolution: evolutionObj.evolution[i],
                    evolvers: evolutionObj.evolvers[i]
                });
            }
        }
    }
    return result;
};

CharUtils.getEvolversOfEvolution = function(from,to,withID) {
    if (!to) return [ ];
    from = parseInt(from,10);
    to = parseInt(to,10);
    if (evolutions[from].evolution == to) return evolutions[from].evolvers;
    if (!withID) return evolutions[from].evolvers[evolutions[from].evolution.indexOf(to)];
    for (var i=0;i<evolutions[from].evolution.length;++i) {
        if (evolutions[from].evolution[i] != to) continue;
        if (evolutions[from].evolvers[i].indexOf(withID) == -1) continue;
        return evolutions[from].evolvers[i];
    }
    return [ ];
};

CharUtils.searchDropLocations = function(id) {
    var result = [ ];
    for (var type in window.drops) {
        for (var island=0;island<window.drops[type].length;++island) {
            var temp = [ ];
            for (var stage in window.drops[type][island]) {
                if (stage == 'thumb' || stage == 'name' || stage == 'shortName' || stage == 'day' || stage == 'global' || stage == 'condition' || stage == 'completion' || stage == 'challenge' || stage == 'challengeData' || stage == 'showManual' || stage == 'gamewith'|| stage == 'slefty' || stage == 'nakama' || stage == 'dropID' || stage == 'boosters' || stage == 'gimmicks') continue;
                if (window.drops[type][island][stage].indexOf(id) != -1)
                    temp.push(stage);
            }
            if (temp.length > 0) {
                temp.sort();
                var name = window.drops[type][island].name;
                /*if (type == 'Fortnight') name += ' Fortnight';
                else if (type == 'Raid') name += ' Raid';
                else if (type == 'Coliseum') name += ' Coliseum';
                else if (type == 'Arena') name += ' Arena';
                else if (type == 'Treasure Map') name += ' Treasure Map';
                else if (type == 'Kizuna Clash') name += ' Kizuna';*/
                var data = { name: name + " | " + type, thumb: window.drops[type][island].thumb, data: temp };
                if (type == 'Story Island' || window.drops[type][island].hasOwnProperty('day'))
                    data.bonuses = CharUtils.getIslandBonuses(island, window.drops[type][island].day);
                result.push(data);
            }
        }
    }
    return result;
};

/**
 * @param {number|string} id Unit ID (1-based)
 * @returns {Object[]|null} Array of objects of farmable versions of the unit
 * with the structure {id: number, name: string, location: object}
 */
CharUtils.getFarmableVersions = function (ids) {
    let farmableVersions = [];

    for (let id of ids) {
        if (!CharUtils.isFarmable(id)) continue;

        let name = window.units[String(id)].name;
        if (name.length > 25) name = name.slice(0,22) + '...';
        
        CharUtils.searchDropLocations(id).forEach(function(location) {
            farmableVersions.push({
                uid: id,
                name: name,
                location: location
            });
        });
    }

    return farmableVersions;
}

CharUtils.isFarmable = function(id, type) {
    if (reverseDropMap === null) generateReverseDropMap();
    if (!reverseDropMap.hasOwnProperty(id)) return false;
    return (!type ? true : (reverseDropMap[id] & (marks[type] || 32)) > 0);
};

CharUtils.checkFarmable = function(id, locations) {
    if (reverseDropMap === null) generateReverseDropMap();
    if (!reverseDropMap.hasOwnProperty(id)) return false;
    var data = reverseDropMap[id], include = data, exclude = data, included = false;
    for (var loc in locations) {
        var mark = marks[loc];
        if (locations[loc]) {
            if ((include & mark) === 0) return false;
            include = include & ~mark;
            included = true;
        } else if ((exclude & mark) == exclude) return false;
    }
    return (!included || include === 0);
};

CharUtils.getDayOfWeek = function(japan, ignore) {
    var now = new Date(), utc = new Date(now.getTime() + now.getTimezoneOffset() * 60000), today;
    if (!japan) today = new Date(utc.getTime() - 8 * 3600000);
    else today = new Date(utc.getTime() + 9 * 3600000);
    if (japan && today.getHours() < 12 && !ignore) return -1;
    return (today.getDay() === 0 ? 6 : today.getDay() - 1);
};

CharUtils.getIslandBonuses = function(y, day) {
    var result = [ ];
    if (day !== undefined) {
        if (day == CharUtils.getDayOfWeek(false)) result.push('GL:today');
        if (day == CharUtils.getDayOfWeek(true, true)) result.push('JP:today');
    } else {
        var getBonus = function(x) {
            if (x < 0) return null;
            return bonuses.filter(function(data) {
                return y >= data.y && x <= data.x && x + y == data.x + data.y &&
                    (!data.hasOwnProperty('stop') || x >= data.stop);
            })[0];
        };
        var global = getBonus(CharUtils.getDayOfWeek(false)), japan = getBonus(CharUtils.getDayOfWeek(true, false));
        if (global && drops['Story Island'][y] && drops['Story Island'][y].global) result.push('GL:' + global.type);
        if (japan) result.push('JP:' + japan.type);
    }
    return result;
};


/***********
 * Caching *
 ***********/

var orbControllerCache = { }, regexCache = { }, jsonCache = { }, classCache = { captain: { }, special: { }, sailor: { } };

CharUtils.getFromRegexCache = function(cacheKey, unitId) {
    if (regexCache[cacheKey] && regexCache[cacheKey].hasOwnProperty(unitId))
        return regexCache[cacheKey][unitId];
    return undefined;
}

CharUtils.saveToRegexCache = function(cacheKey, unitId, value) {
    if (!regexCache.hasOwnProperty(cacheKey))
        regexCache[cacheKey] = { };
    regexCache[cacheKey][unitId] = value;
}

CharUtils.checkMatcher = function(matcher, id) {
    var target = matcher.target;
    var targetString = window.details[id][matcher.target];

    // It is unlikely for VS units to get a super special, so combine them when matching
    if (matcher.target == "superSpecial" && window.details[id].VSSpecial) {
        target = "VSSpecial";
        targetString = window.details[id]["VSSpecial"];
    }
    else if (matcher.target == "superSpecialCriteria" && window.details[id].VSCondition) {
        target = "VSCondition";
        targetString = window.details[id]["VSCondition"];
    };

    // 
    if (matcher.target == "potential" && window.details[id].potential) {
        targetString = targetString.slice(); // the details view shows the original list
        if (window.details[id].lastTap) targetString.push(window.details[id].lastTap.description);
        if (window.details[id].superTandem) targetString.push(window.details[id].superTandem.description);
        if (window.details[id].rush) targetString.push(window.details[id].rush.stats);
        if (window.details[id].superTandemBoost) targetString.push(window.details[id].superTandemBoost.description);
    };

    // Use rumble.js for rumble and grand party filters
    if (matcher.target == "rumbleCost" && window.rumble[id]) {
        targetString = window.rumble[id].character1 ? [ window.rumble[id].character1.festCost, window.rumble[id].character2.festCost ]  : window.rumble[id].festCost;
    }
    if (matcher.target == "rumbleAbility" && window.rumble[id]) {
        targetString = window.rumble[id].character1 ? [ window.rumble[id].character1.festAbility, window.rumble[id].character2.festAbility ]  : window.rumble[id].festAbility;
    }
    else if (matcher.target == "rumbleSpecial" && window.rumble[id]) {
        targetString = window.rumble[id].character1 ? [ window.rumble[id].character1.festSpecial, window.rumble[id].character2.festSpecial ]  : window.rumble[id].festSpecial;
    }
    else if (matcher.target == "rumbleResistance" && window.rumble[id]) {
        targetString = window.rumble[id].character1 ? [ window.rumble[id].character1.festResistance, window.rumble[id].character2.festResistance ]  : window.rumble[id].festResistance;
    }
    else if (matcher.target == "gpAbility" && window.rumble[id]) {
        targetString = window.rumble[id].character1 ? [ window.rumble[id].character1.festGPAbility, window.rumble[id].character2.festGPAbility ] : [ window.rumble[id].festGPAbility ];
    }
    else if (matcher.target == "gpSpecial" && window.rumble[id]) {
        targetString = window.rumble[id].character1 ? [ window.rumble[id].character1.festGPSpecial, window.rumble[id].character2.festGPSpecial ] : [ window.rumble[id].festGPSpecial ];
    };

    // Overrides
    if (matcher.name == "Has Level Limit Break" && window.details[id].lLimit) { // Override for Search by Level Limit Break (To keep it with other Limit Break filters)
        return true;
    }
    else if (matcher.name == "Has No Level Limit Break" && !window.details[id].lLimit) { // Override for Search by Level Limit Break (To keep it with other Limit Break filters)
        return true;
    }
    else if (matcher.name == "Has Super Special" && window.rumble[id]) { // Override for Search by Rumble Super Special (To keep it with other Rumble Special filters)
        if ((window.rumble[id].character1 && window.rumble[id].character1.festSuperSpecial) || window.rumble[id].festSuperSpecial) {
            return true;
        };
    };

    var name = target + '.' + matcher.group + '.' + matcher.name;
    var result = false;

    if (!targetString)
        return false;
    else if (matcher.include && matcher.include.indexOf(id) != -1) // specified units
        result = true;

    if (targetString.constructor != String)
        targetString = JSON.stringify(targetString);
    if (matcher.submatchers) {
        // only exit if false, because even if it's true, the submatcher params
        // can be different (may become false when submatchers are evaluated)
        if (CharUtils.getFromRegexCache(name, id) === false) {
            return false;
        }
        // RegExp.exec() because some ability descriptions have more than 1 value, like captain abilities.
        // in such cases, if at least one matches, return true ("OR" behavior)
        // regex objects should have the 'global' flag to match multiple times
        // DON'T use the global flag in `window.matchers` as that will break
        // `CharUtils.addTags` and potentially in other areas due to `RegExp:lastIndex`.
        // so we recompile here instead.

        // If you need the extra performance improvement from not recompiling,
        // make sure that all code that use the regex with the global flag
        // set the `lastIndex` of the regex object to 0 after all operations.
        var regex = new RegExp(matcher.regex, 'ig');
        var match, matchIndex = -1;
        while ((match = regex.exec(targetString)) !== null) {
            matchIndex += 1;

            // for matchers with multiple submatchers, execute an "AND" operation.
            // this makes it possible to search for a specific multiplier and turns.
            var allSubmatchersSuccess = true;
            for (var [i, submatcher] of matcher.submatchers.entries()){
                // must include matchIndex as there can be many matches for a unit,
                // and the first ones may be false for the submatchers, but the
                // last one returns true
                var cacheKey = name + '.match' + matchIndex + '.sub' + i;
                if (!CharUtils.checkSubmatcher(target, submatcher, match, cacheKey, id)) {
                    allSubmatchersSuccess = false;
                    break;
                }
            }

            if (allSubmatchersSuccess) {
                result = true;
                break;
            }
        }
        CharUtils.saveToRegexCache(name, id, matchIndex > -1);
    } else {
        if ((result = CharUtils.getFromRegexCache(name, id)) !== undefined) {
            return result;
        }

        result = matcher.regex.test(targetString);
        CharUtils.saveToRegexCache(name, id);
    }
    return result;
};

/**
 * @param {string} value What a group of a number-type submatcher has captured in an ability
 * @returns {number} Infinity for "completely", "99+" and "MAX"
 */
CharUtils.parseCapturedNumber = function(value) {
    value = value.replace(/\?/g, "0"); // "?x", "0.?x"
    value = value.replace(/,/g, ""); // for "1,500"
    return value == "completely" || value == "99+" || value == "MAX" ? Infinity : Number(value);
};

/**
 * Evaluates a submatcher against the match object returned by evaluating the main
 * regex. This performs an "OR" operation among the `groups` specified in the
 * submatcher, as the different groups will likely yield different values, and some
 * are optional groups.
 *
 * Submatcher operations will not be executed if the user has not yet entered
 * any value in a number-type submatcher, or if an option-type submatcher is turned off.
 * @param {string} target The property in window.details that will be checked against, e.g. "captain", "special"
 * @param {object} submatcher One of `window.matchers[n].submatchers`
 * @param {object} matchObj The match object returned by matching the main matcher's regex
 * @param {string} cacheKey A prefix for the key to be used for storing/reading from the
 * `regexCache` for submatchers. Only the value of `param` will be appended inside
 * the function, so the prefix must already have the matchIndex and submatcherIndex
 * appended to it
 * @param {number} id 1-based unit ID number
 * @returns {boolean}
 */
CharUtils.checkSubmatcher = function(target, submatcher, matchObj, cacheKey, id) {
    var param = submatcher.param;
    if (typeof param === 'string')
        param = param.trim();
    else if (param) // non-null non-string
        param = JSON.stringify(param);
    if (!param) { // "separator"-type submatchers also won't have `param`.
        return true;
    }

    // Use result for cache if the submatcher with the same `param` was already evaluated for the unit
    cacheKey += '.param=' + param;
    if (regexCache[cacheKey] && regexCache[cacheKey].hasOwnProperty(id))
        return regexCache[cacheKey][id];

    var result = false;

    if (submatcher.type == 'number') {
        // operators are optional
        var rangeRegex = /^((?:<|>)?=?)?(.*)$/; // for input values

        var rangeMatch = param.match(rangeRegex);
        if (!rangeMatch) {
            CharUtils.saveToRegexCache(cacheKey, id, false);
            return false;
        }

        var op = rangeMatch[1] || '>=';
        // parseFloat instead of coercion to Number, in case user inputs symbols
        // at the end, like "99+" will be 99, "50%" will be 50, "3.5x" will be "3.5"
        // remove commas from "1,000,000"
        var inputValue = parseFloat(rangeMatch[2].replace(/,/g, '')); // value entered by user
        if (isNaN(inputValue)){
            CharUtils.saveToRegexCache(cacheKey, id, false);
            return false;
        }

        // matchers like "bind reducers" have two groups, one for
        // fixed turns, the other for "completely", which will be
        // interpreted as Infinity. For those, only one of those groups
        // will be present, so we execute an "OR" operation for
        // these (at least one match in all the captured groups)
        // variable multipliers also use more than 1 group
        for (var groupIndex of submatcher.groups) {
            var capturedValue = matchObj[groupIndex]; // value in the ability being checked
            if (!capturedValue) // skip empty groups (they can be optional groups)
                continue;
            capturedValue = CharUtils.parseCapturedNumber(capturedValue);
            if (isNaN(capturedValue)) { // if the regex group catches a non-numerical string
                console.error(`${matchObj[groupIndex]} is not a number. \nMatcher Name: ${cacheKey}\nGroup Index: ${groupIndex}`)
                continue;
            }

            if (comparators[op](capturedValue, inputValue)){
                result = true;
                break;
            }
        }
    } else if (submatcher.type == 'text') {
        // "OR" operation
        for (var groupIndex of submatcher.groups) {
            // optional groups that did not match (will evaluate to undefined)
            // should be changed to empty strings, so /^$/ can match the empty string
            var capturedValue = matchObj[groupIndex] || '';
            var regex = new RegExp(submatcher.param, 'i');
            if (regex.test(capturedValue)){
                result = true;
                break;
            }
        }
    } else if (submatcher.type == 'option') {
        // "OR" operation
        for (var groupIndex of submatcher.groups) {
            // optional groups that did not match (will evaluate to undefined)
            // should be changed to empty strings, so /^$/ can match the empty string
            var capturedValue = matchObj[groupIndex] || '';
            if (submatcher.regex.test(capturedValue)){
                result = true;
                break;
            }
        }
    }
    CharUtils.saveToRegexCache(cacheKey, id, result);
    return result;
}

CharUtils.hasFarmableSocket = function(id) {
    //return false if unit has no Sockets
    var unit = window.units[String(id)];
    if (unit.slots<1 || !unit.families)
        return false;

    for (let family of unit.families) {
        let unitIds = Utils.getUnitsInFamily(family);
        if (unitIds && unitIds.some(id => CharUtils.isFarmable(id))) {
            return true;
        }
    };

    return false;
}

CharUtils.getFilteredUnitIds = function () {
    // Tabulator - get all visible/filtered row data
    if (window.charTable) {
        var data = window.charTable.getData();
        return data.map(function(row) { return Number(row.col0); });
    }
    return [];
}

/** Whether any filter of `target` finds a unit that has `ability` (a key in `window.details`). */
CharUtils.hasMatchingUnit = function (ability, target) {
    var matchers = Object.values(window.matchers[target]).flatMap(function (group) { return Object.values(group); });
    return Object.keys(window.details).some(function (id) {
        return window.details[id].hasOwnProperty(ability) &&
            matchers.some(function (matcher) { return CharUtils.checkMatcher(matcher, Number(id)); });
    });
};

// Empty until `loadRumble` and `loadDetails` are done.
window.rumble = window.rumble || {};
window.details = window.details || {};
CharUtils.rumbleStyles = ['ATK', 'DEF', 'RCV', 'SPT', 'DBF', 'BAL'];

/**
 * For data that the list does not need at the start.
 * @param {string} name File in common/data. Sets `CharUtils[name + 'Loaded']` and resolves `CharUtils[name + 'Ready']`.
 * @param {string} label Name of the data in the error message
 * @param {function} [prepare] Runs before anybody sees the data
 * @returns {function(boolean=): Promise} Loads the data once, whoever asks for it. Pass `true` if the page has to wait for it.
 */
var createLoader = function (name, label, prepare) {
    var finish, worker;
    CharUtils[name + 'Ready'] = new Promise(function (resolve) { finish = resolve; });
    return function (isWaiting) {
        if (CharUtils[name + 'Loaded']) return CharUtils[name + 'Ready'];
        if (isWaiting) document.body.classList.add('waits-for-data');
        if (!worker) {
            worker = new Worker('js/data-worker.js?' + name);
            document.body.classList.add('loading-' + name);
            worker.onmessage = function (e) {
                if (e.data) {
                    e.data.forEach(function (entry) { window[name][entry[0]] = entry[1]; });
                    return;
                }
                worker.terminate();
                if (prepare) prepare();
                CharUtils[name + 'Loaded'] = true;
                document.body.classList.remove('waits-for-data', 'loading-' + name);
                finish();
            };
            worker.onerror = function () {
                worker = null; // The next one who asks tries again.
                document.body.classList.remove('waits-for-data', 'loading-' + name);
                noty({ text: 'Could not load the ' + label + '. Please try again.', timeout: 5000, type: 'error', layout: 'topRight', theme: 'relax' });
            };
        }
        return CharUtils[name + 'Ready'];
    };
};

/** About 500 KB compressed that most visits do not need. Only the Rumble filters and columns and the details load it. */
CharUtils.loadRumble = createLoader('rumble', 'Rumble data');

/** The ability texts, about 1 MB compressed. They load right after the list is visible, see `characterTable`. */
CharUtils.loadDetails = createLoader('details', 'abilities', function () {
    // Again with the limit breaks and supports.
    Utils.parseUnits();
});

/**
 * Whether `run` reads the ability texts. If it does not, its result is right without them.
 * @param {function} run Must not be asynchronous.
 */
CharUtils.readsDetails = function (run) {
    var details = window.details, isRead = false;
    Object.defineProperty(window, 'details', { configurable: true, get: function () { isRead = true; return details; } });
    try {
        run();
    } catch (error) {
        // Some filters fail without the texts.
        if (!isRead) throw error;
    } finally {
        Object.defineProperty(window, 'details', { configurable: true, enumerable: true, writable: true, value: details });
    }
    return isRead;
};

/** Whether `filters` (the parameters of the table) need the Rumble data. */
CharUtils.usesRumble = function (filters) {
    if (!filters) return false;
    var cost = filters.rumbleCost;
    return CharUtils.rumbleStyles.some(function (style) { return filters['style' + style]; }) ||
        !!cost && (cost[0] !== 1 || cost[1] !== 99) ||
        (filters.custom || []).some(function (matcher) { return /^(rumble|gp)/.test(matcher.target); });
};

/** Columns of the Rumble view, see `getRumbleStats` for their values. */
CharUtils.rumbleColumns = [
    { title: 'Style', field: 'style' },
    { title: 'Cost', field: 'rumbleCost' },
    { title: 'SPD', field: 'spd' },
    { title: 'DEF', field: 'def' },
];

/** "4529-2" is the second character of a VS unit, 4529 stands for the first one, like in the cost filter. */
CharUtils.getRumble = function (id) {
    var rumble = window.rumble[parseInt(id, 10)] || {};
    return rumble[/-2$/.test(id) ? 'character2' : 'character1'] || rumble;
};

CharUtils.getRumbleStats = function (id) {
    var rumble = CharUtils.getRumble(id);
    if (!rumble.festStats) return {};
    return {
        style: rumble.festStats.style,
        rumbleCost: rumble.festCost,
        spd: rumble.festStats.spd,
        def: rumble.festStats.def,
    };
};

/** Choices of the sort menu on phones, where the table has no header to tap. */
CharUtils.getSortOptions = function (columns) {
    var options = [];
    var icons = { ID: 'schedule', Name: 'sort_by_alpha', Cost: 'monetization_on', Stars: 'star', HP: 'favorite', ATK: 'sports_mma', RCV: 'healing', SPD: 'speed', DEF: 'security' };
    var addOption = function (title, label, field, dir) { options.push({ label: label, icon: icons[title] || 'sort', field: field, dir: dir }); };
    columns.forEach(function (column, i) {
        var add = function (label, dir) { addOption(column.title, label, 'col' + i, dir); };
        if (column.title === 'ID') {
            add('Newest first', 'desc');
            add('Oldest first', 'asc');
        } else if (column.title === 'Name') {
            add('Name', 'asc');
        } else if (!['Type', 'Class', 'CL'].includes(column.title)) {
            add('Highest ' + column.title, 'desc');
            add('Lowest ' + column.title, 'asc');
        }
    });
    CharUtils.rumbleColumns.slice(1).forEach(function (column) {
        addOption(column.title, 'Highest Rumble ' + column.title, column.field, 'desc');
        addOption(column.title, 'Lowest Rumble ' + column.title, column.field, 'asc');
    });
    return options;
};

/**
 * EX Super in the game: the Super Special makes at least two types or classes super at once, e.g. "transforms [INT]
 * characters into Super [INT] characters, and transforms Cerebral characters into Super Cerebral characters".
 * The data has no field for it.
 */
CharUtils.isExSuper = function (id) {
    var details = window.details[id];
    if (!details || !details.superSpecial) return false;
    var names = [ 'STR', 'DEX', 'QCK', 'PSY', 'INT' ].concat(window.availableClasses).join('|');
    // Not "Super [STR] orbs".
    var matches = JSON.stringify(details.superSpecial).match(new RegExp('Super \\[?(' + names + ')(?!\\]? orb)', 'g'));
    return new Set(matches).size > 1;
};

/**
 * Sorts by name and groups by first letter.
 * @param {Object[]} items Objects with a `name`
 * @returns {Object[]} One {letter, items} per letter
 */
CharUtils.groupByLetter = function (items) {
    var groups = {};
    items.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'en'); }).forEach(function (item) {
        var letter = item.name[0].toUpperCase();
        (groups[letter] = groups[letter] || { letter: letter, items: [] }).items.push(item);
    });
    return Object.values(groups);
};

/**
 * Groups the tags by color, in the order of the game (`window.tagOrder`).
 * @returns {Object[]} One {category, items} per color
 */
CharUtils.groupByColor = function (tags) {
    var getPlace = function (tag) { return (window.tagOrder.indexOf(tag.name) + 1) || Infinity; };
    return [1, 2, 3, 4].map(function (category) {
        return {
            category: category,
            items: tags.filter(function (tag) { return tag.category === category; })
                .sort(function (a, b) { return getPlace(a) - getPlace(b) || 0; })
        };
    });
};

// Mutates the filters object in place so all scopes keep their reference.
CharUtils.resetFilters = function (filters) {
    if (!filters) return;

    filters.types = [];
    filters.classes = [];
    filters.tags = [];
    filters.stars = [];
    filters.cost = [1, 99];
    filters.rumbleCost = [1, 99];
    filters.farmable = {};
    filters.nonFarmable = {};
    filters.debuffs = null; // from the Debuff Check, {names, min}
    filters.toggle = false;

    var labels = window.exclusiveFilterLabels || {};
    Object.keys(labels).forEach(function (key) {
        filters[key] = labels[key] && labels[key].indexOf(': ') > 0 ? null : false;
    });

    Object.keys(filters.custom || {}).forEach(function (target) {
        Object.keys(filters.custom[target] || {}).forEach(function (group) {
            var filterGroup = filters.custom[target][group];
            filterGroup.expanded = false;
            Object.keys(filterGroup.matchers || {}).forEach(function (name) {
                var matcher = filterGroup.matchers[name];
                matcher.enabled = false;
                matcher.submatchersOpen = false;
                (matcher.submatchers || []).forEach(function (submatcher) {
                    delete submatcher.param;
                });
            });
        });
    });
};

/******************
 * Initialization *
 ******************/

window.CharUtils = CharUtils;

})();
