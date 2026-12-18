(function() {

var CrewCheck = { };

// The first one is the own captain, the only one that "your Captain is a ..." means.
CrewCheck.SLOTS = [ 'Captain', 'Friend Captain', 'Crew 1', 'Crew 2', 'Crew 3', 'Crew 4' ];

var normalize = function(name) { return Utils.normalizeText(name).toLowerCase().trim(); };

var flatten = function(value) { return [ ].concat.apply([ ], value); };

var traits = { };

// What a condition can ask for. Dual and VS units count with both of their characters.
var getTraits = function(id) {
    if (traits[id]) return traits[id];
    var forms = [ id, id + '-1', id + '-2' ].map(function(key) { return window.units[key]; }).filter(Boolean);
    var collect = function(key) { return flatten(forms.map(function(form) { return form[key] || [ ]; })); };
    return traits[id] = {
        type: collect('type'),
        'class': collect('class'),
        tag: Utils.getUnitTags(id),
        family: (window.families[id] || [ ]).map(normalize)
    };
};

var names = null;

// Texts shorten tags: "[Royalty]" is "Former / Royalty", "[Logia-type]" is "Logia-type / Devil Fruit User".
var getNames = function() {
    if (names) return names;
    names = { tag: { }, family: { }, 'class': { } };
    window.availableTags.forEach(function(tag) {
        tag.name.split(' / ').concat(tag.name).forEach(function(part) { names.tag[normalize(part)] = tag.name; });
    });
    window.availableClasses.forEach(function(name) { names['class'][normalize(name)] = name; });
    Object.values(window.families).forEach(function(families) {
        (families || [ ]).forEach(function(family) { names.family[normalize(family)] = family; });
    });
    return names;
};

// "[STR]", "Free Spirit", "[Straw Hat Pirates]" or "Crocodile (Mr. 0)"
var parseKind = function(term) {
    var name = term.replace(/[\[\]]/g, '').trim();
    if (/^(STR|DEX|QCK|PSY|INT)$/.test(name)) return { field: 'type', value: name };
    var candidates = [ name, name.replace(/\s*\(.*\)/, ''), (name.match(/\((.+)\)/) || [ ])[1] ].filter(Boolean).map(normalize);
    var fields = term.trim()[0] === '[' ? [ 'tag' ] : [ 'class', 'family', 'tag' ];
    for (var i = 0; i < fields.length; ++i) {
        for (var j = 0; j < candidates.length; ++j) {
            var value = getNames()[fields[i]][candidates[j]];
            if (value) return { field: fields[i], value: value };
        }
    }
    return null;
};

// "Striker or [INT] characters", "Nami, Usopp and Franky."
var parseGroup = function(count, list) {
    var group = { count: parseInt(count, 10), kinds: [ ], unknown: [ ] };
    list = list.replace(/^characters? with (.+) classes$/i, '$1');
    // "6 [TND] orbs" or "5+ turns of ATK UP": nothing that the crew tells.
    if (/\b(orbs?|buffs?|turns|fewer|more of)\b/i.test(list)) return Object.assign(group, { fight: true });
    if (/^(characters? )?of the same Type$/i.test(list.trim())) return Object.assign(group, { sameType: true });
    list.replace(/,? excluding supports/i, '').replace(/[.;]\s*$/, '').replace(/\bcharacters?\b/gi, '').split(/\s*,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+/).forEach(function(term) {
        if (!term.trim()) return;
        var kind = parseKind(term);
        if (kind) group.kinds.push(kind);
        else group.unknown.push(term.trim());
    });
    return group;
};

// "a [STR], [DEX] and [INT] character": one unit for each of them.
var parseEach = function(list) {
    var group = parseGroup(0, list);
    group.each = true;
    group.count = group.kinds.length + group.unknown.length;
    return group;
};

// "3+ [Blackbeard Pirates] or 6 [Egghead Arc] characters and a crew member uses a special"
var parseCounts = function(text) {
    var groups = [ ], match;
    text = text.replace(/^only /i, '6 ');
    while ((match = text.match(/^(?:,? or )?(\d)(?:\+| or more)? (characters? of the same Type|(?:(?!\d).)+?)(?: characters?\b|(?= or \d)|$)/i))) {
        groups.push(parseGroup(match[1], match[2]));
        text = text.slice(match[0].length);
    }
    text = text.replace(/^ (in|on) your crew/, '');
    return { groups: groups, other: text.replace(/^[\s,]*((and|or)\s+)?/, ''), needsOther: !/^[\s,]*or\s/.test(text) };
};

// "any 6 or 1 of the following, ...: Striker characters or King, Queen" asks for 6 Strikers or 1 of the names.
var parseFollowing = function(text) {
    var match = text.match(/^(?:(\d)(?: or (\d))?|all) of the following([^:]*):\s*(.*)$/i);
    if (!match) return [ ];
    var lists = match[4].match(/^([^,]+?) characters;? or (.+)$/i) || match[4].match(/^([^,]+?) or ([^,]+)$/i);
    var groups = !match[1] ? [ parseEach(match[4]) ] :
        !match[2] ? [ parseGroup(match[1], match[4]) ] :
        lists ? [ parseGroup(match[1], lists[1]), parseGroup(match[2], lists[2]) ] : [ ];
    groups.forEach(function(group) { group.onePerUnit = /only 1 per unit/i.test(match[3]); });
    return groups;
};

// "any 2 of the following: Nami, Usopp or Sanji. 1 of the following is required: Sanji" has to meet both lists,
// "any 2 of the following: Nami, Usopp or Sanji or any 3 of the following: ..." only one of them.
var parseLists = function(text) {
    var result = { groups: [ ], required: [ ], other: '' }, isRequired = false;
    (text.match(/(?:\d(?: or \d)?|all) of the following.*?(?=(?:any )?\d(?: or \d)? of the following|$)/gi) || [ ]).forEach(function(list) {
        var groups = parseFollowing(list.replace(/[\s.;,]*((and|or) )?(\wour crew must consist of )?$/i, ''));
        result[isRequired ? 'required' : 'groups'] = result[isRequired ? 'required' : 'groups'].concat(groups);
        isRequired = !/ or $/i.test(list);
    });
    return result;
};

// "This character must be captain and HP must be below 50% or your crew must consist of any 4 of the following, ..."
var parseCriteria = function(section, text) {
    var start = text.search(/your crew must consist of|any \d/i);
    var list = start < 0 ? '' : text.slice(start);
    var counts = /of the following/i.test(list) ? parseLists(list) :
        parseCounts(list.replace(/^your crew must consist of /i, ''));
    var before = (start < 0 ? text : text.slice(0, start))
        .replace(/^(This character must be captain|Can be launched as crewmate)\W*(and\s+)?/i, '');
    return {
        section: section,
        text: text,
        captainOnly: /must be captain/i.test(text),
        groups: counts.groups,
        required: counts.required || [ ],
        other: [ before.replace(/[\s,;.]*(\b(and|or)\s*)?$/i, ''), counts.other.replace(/\.$/, '') ].filter(Boolean).join(', '),
        needsOther: !/\bor\s*$/i.test(before)
    };
};

// Only the highest level, the ones before are weaker versions of it.
var getTexts = function(value) {
    if (!value) return [ ];
    if (typeof value === 'string') return [ value ];
    if (Array.isArray(value)) return getTexts(value[value.length - 1]);
    if (value.description) return getTexts(value.description);
    var keys = Object.keys(value);
    var levels = keys.filter(function(key) { return /^level\d$/.test(key); });
    if (levels.length) return getTexts(value[levels[levels.length - 1]]);
    var limitBreak = keys.filter(function(key) { return /^llb/.test(key); });
    return flatten((limitBreak.length ? limitBreak : keys).map(function(key) { return getTexts(value[key]); }));
};

// Buffs: the names that texts use for them and the filter of the sidebar that finds the specials with them.
var BUFFS = {
    'ATK UP': { names: /^ATK( UP| Boost(ing)?)?$/i, filter: 'ATK Boost' },
    'Orb Amplification': { names: /^Orb (Amplification|Ampiflication|Boost(ing)?|Effects?)$/i, filter: 'Orb Effect: Boost' },
    'Color Affinity': { names: /^(the )?Color Affinity( Boost)?$/i, filter: 'Color Affinity Boost' },
    'HP Overfill': { names: /^HP Overfill$/i, filter: 'HP Overfill Enablers' },
    'Base ATK Boost': { names: /^Base ATK (UP|Boost(ing)?)$/i, filter: 'Base ATK Boost' },
    'Status ATK Boost': { names: /^Status ATK Boost$/i, filter: 'Status ATK Boost' },
    'Delay Status ATK Boost': { names: /^Delay Status ATK Boost$/i, filter: 'Status ATK Boost: Delay' },
    'Additional Damage': { names: /^Additional Damage$/i, filter: 'Additional Damage' },
    'Advantageous Class Effect': { names: /^Advantageous Class Effect$/i, filter: 'Advantageous Class Effect' },
    'Chain Lock': { names: /^Chain Lock$/i, filter: 'Chain Limit: Lock' },
    'Chain Boundary': { names: /^Chain (Boundary|Limit)$/i, filter: 'Chain Limit: Boundary' },
    'Chain Addition': { names: /^Chain Addition$/i, filter: 'Chain Boost: Additive' },
    'Chain Multiplication': { names: /^Chain Multiplication$/i, filter: 'Chain Boost: Multiplicative' },
    'Chain Tap Timing Bonus': { names: /^Chain Tap Timing Bonus$/i, filter: 'Chain Boost: Tap Timing' },
    'End of Turn Healing': { names: /^End of Turn Healing$/i, filter: 'Healer: End-of-Turn' },
    'HP Guard': { names: /^HP Guard$/i, filter: 'HP Guard' },
    'Percent Damage Reduction': { names: /^Percent Damage Reduction$/i, filter: 'Damage Reduction: Percentage' },
    'Threshold Damage Reduction': { names: /^Threshold Damage Reduction$/i, filter: 'Damage Reduction: Threshold' }
};

var getMatcher = function(name) {
    var groups = window.matchers.special;
    var group = Object.keys(groups).find(function(group) { return groups[group][name]; });
    return { group: group, matcher: groups[group][name] };
};

/** @returns {Object} Entry for `FilterSearch.apply` that finds the specials with a buff or "Territory: [INT]" */
CrewCheck.getBuffFilter = function(name, min) {
    var territory = (name.match(/^Territory: \[?(.+?)\]?$/) || [ ])[1];
    var filter = territory ? 'Territory' : BUFFS[name].filter, found = getMatcher(filter);
    var getOption = function(description) {
        var index = (found.matcher.submatchers || [ ]).findIndex(function(submatcher) { return submatcher.description === description; });
        return index < 0 ? undefined : index;
    };
    return {
        target: 'special',
        group: found.group,
        matcher: filter,
        option: territory && getOption(territory === 'Crew' ? 'Universal' : territory),
        // "Status ATK Boost" cannot search for one.
        multiplier: min && getOption('Multiplier:') !== undefined ? '>=' + min : undefined
    };
};

// "ATK Up, Orb Amplification and the Color Affinity"
var getBuffs = function(list) {
    var terms = list.split(/\s*,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+/).map(function(term) {
        return term.replace(/^(both )?(an? )?/i, '').replace(/ (buffs?|status)$/i, '').trim();
    });
    return terms.map(function(term) {
        return Object.keys(BUFFS).find(function(name) { return BUFFS[name].names.test(term); });
    });
};

// "field has Territory: [STR] and Cerebral or Territory: Crew"
var parseTerritories = function(text) {
    var match = text.match(/^(?:if )?field has (Territory: [^.;]+?)(?: when the special is activated)?$/i);
    return match && match[1].split(/\s*,\s*(?:or\s+)?|\s+or\s+/).map(function(both) {
        return both.split(/\s+and\s+/).map(function(name) { return { name: 'Territory: ' + name.replace(/^Territory: /i, ''), min: null }; });
    });
};

/**
 * "If your crew has an ATK Up or Orb Amplification buff with an effect of 8x or more"
 * @returns {?Array.<Object[]>} Alternatives, each with all of the buffs that it needs. null if there is anything else in the text.
 */
var parseBuffs = function(text) {
    var territories = parseTerritories(text);
    if (territories) return territories;
    var match = text.match(/^(?:(?:if|when) )?(?:your (?:crew|team)|you) (?:has|must have) ([^.;]+?)(?: applied)?(?: with an? (?:effect|multiplier) of ([\d.]+)x or more)?(?: when the special is activated)?$/i);
    var buffs = match ? getBuffs(match[1]) : [ undefined ];
    if (buffs.includes(undefined)) return null;
    var options = buffs.map(function(name) {
        return { name: name, min: match[2] && name !== 'HP Overfill' ? parseFloat(match[2]) : null };
    });
    return / and /.test(match[1]) ? [ options ] : options.map(function(option) { return [ option ]; });
};

// Boosts in a text and what it does to the boosts of others, always at their highest value.
var parseEffects = function(text) {
    var result = { boosts: { }, enhances: [ ] };
    if (/allow(s|ing) HP Overfill/i.test(text)) result.boosts['HP Overfill'] = 1;
    Array.from(text.matchAll(/boosts ((?:(?!boosts)[^.;])*?) of [^.;]*? by ([\d.]+)x(?:-([\d.]+)x)?/gi)).forEach(function(match) {
        getBuffs(match[1]).filter(Boolean).forEach(function(name) {
            result.boosts[name] = Math.max(result.boosts[name] || 0, parseFloat(match[3] || match[2]));
        });
    });
    // "by +0.5x" adds, "by 1.2x (up to 6x)" multiplies.
    Array.from(text.matchAll(/increases boost effects of ([^.;]*?) buffs[^.;]*? by (\+?)([\d.]+)x?(?: \(up to ([\d.]+)x\))?([^.;]*)/gi)).forEach(function(match) {
        getBuffs(match[1]).filter(Boolean).forEach(function(name) {
            result.enhances.push({ name: name, adds: !!match[2], by: parseFloat(match[3]), max: parseFloat(match[4]) || Infinity,
                own: /including effects activated in the same/i.test(match[5]) });
        });
    });
    Array.from(text.matchAll(/applies (Territory: [^.;,]+?) to the field/gi)).forEach(function(match) { result.boosts[match[1]] = 1; });
    Object.keys(BUFFS).forEach(function(name) {
        if (result.boosts[name]) return;
        // Only the filters for the kinds of Status ATK Boost read the multiplier.
        var filters = name !== 'Status ATK Boost' ? [ BUFFS[name].filter ] : Object.keys(window.matchers.special[BOOSTS])
            .filter(function(filter) { return /^Status ATK Boost/.test(filter); });
        var found = filters.map(function(filter) { return getStrength(text, getMatcher(filter).matcher); }).filter(Boolean);
        // 1 if the multiplier is not known.
        if (found.length) result.boosts[name] = Math.max.apply(null, found.map(function(strength) { return strength.value || 1; }));
    });
    return result;
};

var BOOSTS = 'Boost Damage and Stats';

// What lets a second boost of the same kind count.
var STACKABLE = {
    'ATK Boost': 'Stackable: ATK Boost',
    'Orb Effect: Boost': 'Stackable: Orb Boost',
    'Color Affinity Boost': 'Stackable: Color Affinity'
};

// The strongest boost that the filter finds in a text, 0 for what the filter does not read.
var getStrength = function(text, matcher) {
    var getNumber = function(match, description) {
        var number = (matcher.submatchers || [ ]).find(function(submatcher) { return submatcher.description === description; });
        return Math.max.apply(null, (number ? number.groups : [ ]).map(function(group) { return parseFloat(match[group]) || 0; }).concat(0));
    };
    return Array.from(text.matchAll(new RegExp(matcher.regex, 'gi'))).map(function(match) {
        return { value: getNumber(match, 'Multiplier:'), turns: getNumber(match, 'Turns:'), override: /allowing override/i.test(match[0]) };
    }).sort(function(a, b) { return b.value - a.value || b.turns - a.turns; })[0];
};

// The special without the sentences whose condition the crew does not meet.
var getActiveSpecial = function(crew, slot, supports) {
    var special = (window.details[crew[slot]] || { }).special;
    return parseAbility('Special', special, false).filter(function(condition) {
        // "If ..., boosts ATK by 2x, by 1.5x otherwise" does something in any case.
        return /^If/.test(condition.text) && !/\botherwise\b/i.test(condition.text) &&
            CrewCheck.evaluate(condition, crew, slot, supports).status === 'missing';
    }).reduce(function(text, condition) { return text.replace(condition.text, ''); }, getTexts(special).join('\n'));
};

/**
 * Boosts that the specials of a crew bring. Only one of each kind is active at a time: the first one stays.
 * @param {Array.<?number>} crew IDs in the order of `CrewCheck.SLOTS`
 * @param {Array.<?number>} [supports] IDs of the supports in the same order
 * @returns {Object[]} {name, icon, label, members, stackable, unused} per kind, those with the most unused boosts first. `label` is
 *      empty if the icon alone is clear. `members` have `id`, `isSupport`, `value`, `turns` and `override` if they replace the first one.
 */
CrewCheck.getBoosts = function(crew, supports) {
    var sources = flatten(crew.map(function(id, slot) {
        var support = id && supports && supports[slot];
        // Supports only bring their support ability, not their special.
        return (id ? [ { id: id, isSupport: false, text: getActiveSpecial(crew, slot, supports) } ] : [ ])
            .concat(support ? { id: support, isSupport: true, text: getActiveSupport(support, id) } : [ ]);
    }));
    var icons = { };
    return Object.keys(window.matchers.special[BOOSTS]).filter(function(name) {
        // "Status ATK Boost" has all of its kinds. A territory belongs to the field.
        return !/^(Status ATK Boost: |Territory$)/.test(name);
    }).map(function(name) {
        var icon = Utils.getFilterIcon(BOOSTS, name), isClear = icon && !icons[icon];
        icons[icon] = true;
        var matcher = window.matchers.special[BOOSTS][name];
        var members = sources.filter(function(source) { return matcher.regex.test(source.text); }).map(function(source) {
            return Object.assign({ id: source.id, isSupport: source.isSupport }, getStrength(source.text, matcher));
        });
        var stackable = !!STACKABLE[name] && sources.some(function(source) {
            return window.matchers.special['Modify Buff'][STACKABLE[name]].regex.test(source.text);
        });
        return { name: name, icon: icon, label: isClear ? '' : name, members: members, stackable: stackable,
            unused: Math.max(members.length - (stackable ? 2 : 1), 0) };
    }).filter(function(boost) { return boost.members.length; }).sort(function(a, b) { return b.unused - a.unused; });
};

var specials = { };

var getSpecialEffects = function(id) {
    return specials[id] = specials[id] || parseEffects(getTexts((window.details[id] || { }).special).join('\n'));
};

var getSupportText = function(id) {
    var support = (window.details[id] || { }).support;
    return support && support[0] ? getTexts(support[0].description).join('\n') : '';
};

// Without what an enemy has to trigger, and without "uses an ATK Up special" if the special of the supported unit has none.
var getActiveSupport = function(id, supported) {
    return getSupportText(id).split(/\.\s|<b>/).filter(function(sentence) {
        if (/when an enemy/i.test(sentence)) return false;
        var trigger = sentence.match(/uses (?:an?|any) ([^.]*?) special/i);
        var buffs = trigger ? getBuffs(trigger[1]) : [ undefined ];
        return buffs.includes(undefined) || buffs.some(function(name) { return getSpecialEffects(supported).boosts[name]; });
    }).join('\n');
};

/**
 * Highest value of one buff. Boosts that stack stay separate buffs, so they do not add up.
 * @param {Object[]} sources {id, effects} of specials and supports
 * @returns {{value: number, by: number[]}} `by`: the booster and who enhances it
 */
var getBestBuff = function(sources, name) {
    var best = { value: 0, by: [ ] };
    sources.forEach(function(source) {
        var value = source.effects.boosts[name];
        if (!value) return;
        if (value > best.value) best = { value: value, by: [ source.id ] };
        // A buff can be enhanced once, so only the best one counts.
        sources.forEach(function(other) {
            other.effects.enhances.forEach(function(enhance) {
                if (enhance.name !== name || source === other && !enhance.own) return;
                var enhanced = Math.max(value, Math.min(enhance.adds ? value + enhance.by : value * enhance.by, enhance.max));
                if (enhanced > best.value) best = { value: enhanced, by: source === other ? [ source.id ] : [ source.id, other.id ] };
            });
        });
    });
    best.value = Math.round(best.value * 100) / 100;
    return best;
};

/** @returns {boolean} true if the first unit can be the support of the second, also for one character of dual and VS units */
CrewCheck.canSupport = function(id, supported) {
    return [ supported, supported + '-1', supported + '-2' ].some(function(key) { return Utils.canSupportUnit(key, id); });
};

// "Sanji as a member or supporting this character" and "5+ [Navy] characters and a [STR] or [QCK] character is supporting this character"
var parseSupport = function(text) {
    var only = text.match(/^(?:(.+) and )?(?:an? )?((?:(?! and |:).)+) characters? is supporting this character$/i);
    var crew = only ? only[1] || '' : text;
    var too = crew.match(/^(.+?) (?:as a member )?or supporting this character$/i);
    return {
        crew: too ? '' : crew,
        groups: [
            too && Object.assign(parseGroup(1, too[1]), { support: 'too' }),
            only && Object.assign(parseGroup(1, only[2]), { support: 'only' })
        ].filter(Boolean)
    };
};

// "If your crew has 4+ [Giant] characters, boosts ...", "If your Captain is a Slasher character, adds ..." and
// "If there is a [STR], [DEX] and [QCK] character in your crew, boosts ..." and "If a [DEX] character is supporting this character, ..."
var parseAbility = function(section, value, captainOnly) {
    // Case-sensitive: an effect starts in lower case after the comma, a class in upper case.
    var pattern = /\b[Ii]f (your crew has|field has(?= Territory)|enemies have(?=[^.;:]* characters? is supporting this character)|your [Cc]aptain is an?|there(?: is|'s) an?(?=[^.;]* characters? (?:in|on) your crew)|an?(?=[^.;:]* characters? is supporting this character)) ((?:D\. |.)+?)(?: when the special is activated)?(?=, (?!or |and )[a-z]|[.;](?:\s|$)|$)/g;
    return flatten(getTexts(value).map(function(text) {
        return Array.from(text.matchAll(pattern)).map(function(match) {
            var ownCaptain = /captain/i.test(match[1]);
            var parts = match[2].match(/^(.+?) characters? (?:in|on) your crew(?: and )?(.*)$/);
            var support = parseSupport(match[2]);
            var condition = /^there/i.test(match[1]) ? { groups: [ parseEach(parts[1]) ], other: parts[2], needsOther: true } :
                !support.crew ? { groups: support.groups.splice(0, 1), other: '', needsOther: true } :
                parseCounts(ownCaptain ? '1 ' + support.crew : support.crew);
            // Without a number it is about buffs, e.g. "has ATK UP".
            if (!condition.groups.length && condition.other) condition.other = match[1] + ' ' + condition.other;
            // "enemies have Barrier and a [QCK] character is supporting this character": only the support is about the crew.
            if (!condition.groups.length) condition.groups = support.groups.splice(0, 1);
            condition.required = support.groups;
            condition.section = section;
            condition.text = text.slice(match.index).match(/^(?:D\. |.)+?(?=\.\s|\.?$)/)[0];
            condition.captainOnly = captainOnly;
            condition.ownCaptain = ownCaptain;
            return condition;
        });
    })).filter(function(condition) {
        if (!condition.groups.length) return parseBuffs(condition.other);
        return !condition.groups.some(function(group) { return group.fight; });
    });
};

// "1 of the following: ..." and then "your crew must have 2+ Slasher or Striker characters": the rest is also a number of characters.
var addOtherCounts = function(condition) {
    var match = condition.other.match(/^(?:your crew (?:has|must have) )?(\d\+? [^.;]+ characters)$/i);
    var each = condition.other.match(/^there is an? ([^.;]+) character in your crew$/i);
    var counts = each ? { groups: [ parseEach(each[1]) ], other: '' } : match && parseCounts(match[1]);
    if (!counts || !condition.groups.length || counts.other || counts.groups.some(function(group) { return group.fight; })) return condition;
    var key = condition.needsOther ? 'required' : 'groups';
    counts.groups.forEach(function(group) { group.ofCrew = true; });
    // Alternatives in a list that is needed as well are not possible in `required`.
    if (condition.needsOther && counts.groups.length > 1) return condition;
    condition[key] = (condition[key] || [ ]).concat(counts.groups);
    condition.other = '';
    return condition;
};

/**
 * Conditions about the crew in the texts of a unit.
 * @param {number} id 1-based unit ID number
 * @returns {Object[]} `groups` are alternatives, each asks for `count` units of any of its `kinds`, or with `each` for one of
 * every kind. `support` is "only" if the support has to be one of them and "too" if it also counts. `unknown` are names that are
 * not in the data. All groups in `required` are needed in addition. `other` is what
 * else the text asks for and the crew does not tell, `needsOther` is false if it is an alternative.
 */
CrewCheck.getConditions = function(id) {
    var details = window.details[id] || { };
    var tandem = details.superTandem || { };
    var conditions = getTexts(details.superSpecialCriteria).map(function(text) { return parseCriteria('Super', text); })
        .concat(parseAbility('Captain', details.captain, true))
        .concat(parseAbility('Special', details.special, false))
        .concat(getTexts(tandem.characterCondition).map(function(text) { return parseCriteria('Super Tandem', text); }));
    conditions.forEach(addOtherCounts);
    // Dual units repeat conditions in the texts of both characters.
    var seen = { };
    return conditions.filter(function(condition) {
        var key = JSON.stringify([ condition.section, condition.groups, condition.required, condition.other ]);
        return seen[key] ? false : seen[key] = true;
    });
};

var isKind = function(id, kind) {
    return getTraits(id)[kind.field].includes(kind.field === 'family' ? normalize(kind.value) : kind.value);
};

// How many units of the crew count for a group. `repeated`: it would be enough if the same character counted twice.
var count = function(group, members) {
    if (group.sameType) {
        return { have: Math.max.apply(null, [ 'STR', 'DEX', 'QCK', 'PSY', 'INT' ].map(function(type) {
            return members.filter(function(id) { return getTraits(id).type.includes(type); }).length;
        })) };
    }
    if (group.each) {
        return { have: group.kinds.filter(function(kind) { return members.some(function(id) { return isKind(id, kind); }); }).length };
    }
    var found = members.filter(function(id) { return group.kinds.some(function(kind) { return isKind(id, kind); }); });
    if (!group.onePerUnit) return { have: found.length };
    var families = new Set(), byName = 0;
    found.forEach(function(id) {
        var kinds = group.kinds.filter(function(kind) { return isKind(id, kind); });
        if (kinds.some(function(kind) { return kind.field !== 'family'; })) return;
        byName++;
        kinds.forEach(function(kind) { families.add(normalize(kind.value)); });
    });
    var have = found.length - byName + Math.min(byName, families.size);
    return { have: have, repeated: have < group.count && found.length >= group.count };
};

/**
 * @param {Object} condition from `getConditions`
 * @param {Array.<?number>} crew IDs in the order of `CrewCheck.SLOTS`
 * @param {number} slot of the unit that has the condition
 * @param {Array.<?number>} [supports] IDs of the supports in the same order
 * @returns {{status: string, groups: Object[], required: Object[], buffs: Object[], activation: ?string}} "met", "missing",
 *      "unsure" or "likely" if specials or supports of the crew bring it. Each group has `have`, each buff the result of
 *      `getBestBuff` and `isMissing`. `activation` is when the support activates the Super Effect.
 */
CrewCheck.evaluate = function(condition, crew, slot, supports) {
    supports = supports || [ ];
    var countGroup = function(group) {
        var members = (condition.ownCaptain && !group.ofCrew ? crew.slice(0, 1) : crew).filter(Boolean);
        var support = [ supports[slot] ].filter(Boolean);
        return Object.assign({ }, group, count(group, !group.support ? members : group.support === 'only' ? support : members.concat(support)));
    };
    var groups = condition.groups.map(countGroup), required = (condition.required || [ ]).map(countGroup);
    var isComplete = function(group) { return group.have >= group.count; };
    var isUnclear = function(group) { return group.unknown.length || group.repeated; };
    var isMet = groups.some(isComplete) && required.every(isComplete);
    var parsed = condition.other && parseBuffs(condition.other);
    var sources = flatten(crew.map(function(id, i) {
        // A special cannot use the buff that it brings itself.
        if (!id || condition.section === 'Special' && i === slot) return [ ];
        return [ { id: id, effects: getSpecialEffects(id) } ]
            .concat(supports[i] ? { id: supports[i], effects: parseEffects(getActiveSupport(supports[i], id)) } : [ ]);
    }));
    var alternatives = (parsed || [ ]).map(function(options) { return options.map(function(option) {
        var buff = Object.assign({ }, option, getBestBuff(sources, option.name));
        buff.isLikely = buff.value > 0 && buff.value >= (option.min || 0);
        return buff;
    }); });
    var buffs = flatten(alternatives);
    var hasBuffs = alternatives.some(function(needed) { return needed.every(function(buff) { return buff.isLikely; }); });
    buffs.forEach(function(buff) { buff.isMissing = !hasBuffs && !buff.isLikely; });
    var status;
    if (condition.captainOnly && slot > 1) status = 'missing';
    else if (isMet && !(condition.other && condition.needsOther)) status = 'met';
    else if (hasBuffs && (isMet || !groups.length || !condition.needsOther)) status = 'likely';
    else if (isMet) status = 'unsure';
    else if (!groups.length || condition.other && !condition.needsOther) status = 'unsure';
    else status = groups.concat(required).some(isUnclear) ? 'unsure' : 'missing';
    var activation = condition.section === 'Super' && status !== 'met' && supports[slot] &&
        getSupportText(supports[slot]).match(/(?:^|[.>] ?)([^.>]*), activates supported character's Super Effect/i);
    // Whether that also works outside of the captain slots is not certain.
    if (activation) status = /you reach/i.test(activation[1]) && !(condition.captainOnly && slot > 1) ? 'likely' : 'unsure';
    return { status: status, groups: groups, required: required, buffs: buffs, activation: activation ? activation[1].trim().toLowerCase() : null };
};

/**
 * Search queries for the units that a group asks for, one per operator as the search combines operators with "and".
 * @returns {Object[]} {label, query}
 */
CrewCheck.getSearches = function(group) {
    return [ 'type', 'class', 'tag', 'family' ].map(function(field) {
        var values = group.kinds.filter(function(kind) { return kind.field === field; }).map(function(kind) { return kind.value; });
        // A dot for everything that the search or its regular expression would take for an operator.
        var list = values.map(function(value) { return value.replace(/[^\w\s'-]/g, '.').replace(/\s+/g, '_'); }).join('|');
        // "Straw Hat Pirates" is also the start of "Straw Hat Pirates Grand Fleet".
        var isPart = field === 'tag' && window.availableTags.some(function(tag) {
            return values.some(function(value) { return tag.name !== value && tag.name.includes(value); });
        });
        if (field === 'family') list = '^(' + list + ')$';
        if (isPart) list = '(^|,)(' + list + ')(,|$)';
        return values.length && { label: values.join(', '), query: field + ':' + list };
    }).filter(Boolean);
};

/**
 * All conditions of a crew. The same condition in several abilities of a unit is listed once.
 * @param {Array.<?number>} crew IDs in the order of `CrewCheck.SLOTS`
 * @param {Array.<?number>} [supports] IDs of the supports in the same order
 * @returns {Object[]} {id, slot, conditions} for each unit, a condition has `sections`, `status`, `groups` and `required`
 */
CrewCheck.check = function(crew, supports) {
    return crew.map(function(id, slot) {
        // Often the captain and the friend captain are the same. Only the first one can have a support.
        if (!id || slot === 1 && crew[0] === id && !(supports && supports[0])) return null;
        var rows = { };
        CrewCheck.getConditions(id).forEach(function(condition) {
            // The captain ability of the crew has no effect.
            if (condition.section === 'Captain' && slot > 1) return;
            var result = CrewCheck.evaluate(condition, crew, slot, supports);
            var key = JSON.stringify([ result.status, !!condition.ownCaptain, condition.other, result.activation, result.buffs, result.groups.concat(result.required)
                .map(function(group) { return [ group.count, group.have, group.kinds, group.unknown, group.support ]; }) ]);
            var row = rows[key] = rows[key] || Object.assign({ }, condition, result, {
                sections: [ ],
                wrongSlot: condition.captainOnly && slot > 1
            });
            row.sections.push({ name: condition.section, text: condition.text });
        });
        return { id: id, slot: slot, conditions: Object.values(rows) };
    }).filter(Boolean);
};

window.CrewCheck = CrewCheck;

window.angular.module('optc').run(function($rootScope, $state, $storage) {
    if ($rootScope.classic) return;

    var stored = $storage.get('crew', [ ]);
    var crew = $rootScope.crew = {
        open: $storage.get('crewOpen', true),
        picking: null, // index of the slot that takes the next unit
        picksSupport: false, // ... as its support
        names: CrewCheck.SLOTS,
        order: [ 1, 0, 2, 3, 4, 5 ], // on the screen, as in the game: the friend captain on the left
        slots: CrewCheck.SLOTS.map(function(name, i) { return window.units[stored[i]] ? stored[i] : null; }),
        sectionIcons: { Captain: 'section-captain', Special: 'SCD', Super: 'filter-super', 'Super Tandem': 'orb-TND' },
        statuses: {
            met: { icon: 'check_circle', label: 'Met' },
            missing: { icon: 'cancel', label: 'Not met' },
            likely: { icon: 'check_circle_outline', label: 'Probably met, a special or support of the crew brings it' },
            unsure: { icon: 'help', label: 'Depends on the fight or is not certain' }
        }
    };

    crew.supports = $storage.get('crewSupports', [ ]);
    crew.getName = function(id) { return window.units[id].name; };

    var update = function() {
        // The friend captain comes without a support.
        crew.supports = crew.slots.map(function(id, slot) {
            var support = crew.supports[slot];
            return id && slot !== 1 && window.units[support] && CrewCheck.canSupport(support, id) ? support : null;
        });
        crew.members = CrewCheck.check(crew.slots, crew.supports).map(function(member) {
            member.name = Utils.splitUnitName(window.units[member.id].name)[0];
            member.conditions.forEach(function(condition) {
                condition.support = condition.activation && crew.supports[member.slot];
                condition.tip = [ crew.statuses[condition.status].label + '.' ].concat(condition.sections.map(function(section) {
                    return section.name + ': ' + section.text;
                })).join('\n\n');
                if (condition.wrongSlot) {
                    condition.note = 'Only works as captain.';
                    return;
                }
                condition.buffs.forEach(function(buff) {
                    var multiplier = CrewCheck.getBuffFilter(buff.name, buff.min).multiplier;
                    buff.searchTitle = 'Find specials with ' + buff.name.replace(/[\[\]]/g, '') + (multiplier ? ' of ' + buff.min + 'x or more' : '');
                });
                condition.helpers = condition.status === 'met' ? [ ] : condition.buffs.filter(function(buff) { return buff.value || buff.isMissing; });
                if (condition.other && (condition.needsOther || condition.status !== 'met')) {
                    condition.note = !condition.groups.length ? condition.other : (condition.needsOther ? 'and ' : 'or ') +
                        condition.other.replace(/^(When|On|At|If|This|Your|Can)\b/, function(word) { return word.toLowerCase(); });
                }
                condition.lists = condition.groups.map(function(group, i) { return Object.assign(group, { word: i && 'or' }); })
                    .concat(condition.required.map(function(group) { return Object.assign(group, { word: 'and' }); }));
                condition.lists.forEach(function(group) {
                    group.searches = CrewCheck.getSearches(group);
                    group.kinds.forEach(function(kind) {
                        kind.icon = kind.field === 'type' || kind.field === 'class' ? kind.field + '-' + kind.value : '';
                        kind.tagClass = kind.field === 'tag' ? Utils.getTagClass(kind.value) : '';
                    });
                });
            });
            return member;
        }).filter(function(member) { return member.conditions.length; });
        crew.problem = '';
        crew.size = crew.slots.filter(Boolean).length;
        crew.boosts = CrewCheck.getBoosts(crew.slots, crew.supports);
        crew.boosts.forEach(function(boost) {
            boost.note = boost.stackable ? (boost.unused ? 'Only two count, one is stackable.' : 'Both count, one is stackable.') :
                boost.members.some(function(member) { return member.override; }) ? 'Only one counts, the marked ones can replace it.' :
                'Only the first one that you use counts.';
            boost.members.forEach(function(member) {
                member.strength = [ member.value ? member.value + 'x' : '', member.turns > 1 ? '(' + member.turns + ' turns)' : '' ].join(' ').trim();
                member.tip = crew.getName(member.id) + (member.isSupport ? ' (support)' : '') + '\n' + boost.name + ' ' + member.strength +
                    (member.override ? '\nCan replace the active boost.' : '');
            });
        });
        crew.unused = crew.boosts.reduce(function(sum, boost) { return sum + boost.unused; }, 0);
        $storage.set('crew', crew.slots);
        $storage.set('crewSupports', crew.supports);
    };

    // Without events, they would build the table again. The search box follows the URL.
    var setQuery = function(query) { $state.go('.', { query: query }, { notify: false, reload: false }); };

    var queryBefore = '';
    var pick = function(slot, support) {
        if (crew.picksSupport && /^supports:/.test($state.params.query)) setQuery(queryBefore);
        crew.picking = slot;
        crew.picksSupport = !!support;
        crew.problem = '';
    };

    crew.toggle = function() {
        crew.open = !crew.open;
        $storage.set('crewOpen', crew.open);
        pick(null);
    };
    crew.select = function(slot) { pick(crew.picking === slot && !crew.picksSupport ? null : slot); };
    // With a filter it searches for a support that a condition asks for.
    crew.selectSupport = function(slot, filter) {
        if (!filter && crew.picking === slot && crew.picksSupport) return pick(null);
        // From one slot to the next, the query is already the one for supports.
        if (!crew.picksSupport) queryBefore = $state.params.query || '';
        pick(slot, true);
        setQuery('supports:' + crew.slots[slot] + (filter ? ' ' + filter : ''));
    };
    crew.put = function(id, slot) {
        crew.slots[slot] = id;
        pick(null);
        update();
    };
    // Into the selected slot, otherwise into the next empty one.
    crew.add = function(id) {
        if (!crew.open) crew.toggle();
        var slot = crew.picking === null ? crew.slots.indexOf(null) : crew.picking;
        if (slot < 0) {
            crew.problem = 'The crew is full. Remove a character first.';
        } else if (!crew.picksSupport) {
            crew.put(id, slot);
        } else if (CrewCheck.canSupport(id, crew.slots[slot])) {
            crew.supports[slot] = id;
            pick(null);
            update();
        } else {
            crew.problem = crew.getName(id) + ' cannot support this character.';
        }
    };
    crew.remove = function(slot) {
        crew.slots[slot] = null;
        pick(null);
        update();
    };
    crew.removeSupport = function(slot) {
        crew.supports[slot] = null;
        pick(null);
        update();
    };
    crew.clear = function() {
        crew.slots = crew.slots.map(function() { return null; });
        pick(null);
        update();
    };
    // A search replaces the one before, all filters together would find nothing.
    var clearBuffFilters = function() {
        Object.keys(BUFFS).concat('Territory: Crew').forEach(function(name) {
            var filter = CrewCheck.getBuffFilter(name);
            $rootScope.filters.custom.special[filter.group].matchers[filter.matcher].enabled = false;
        });
    };
    crew.search = function(query) {
        clearBuffFilters();
        setQuery(query);
    };
    crew.searchBuff = function(buff) {
        clearBuffFilters();
        $rootScope.applySuggestion([ CrewCheck.getBuffFilter(buff.name, buff.min) ]);
    };
    update();

    // The text of an icon: at once under the mouse, after a click or tap until the next one.
    var tip = $('<div id="crewTip" role="status">').appendTo(document.body), pinned = null;
    var hideTip = function() {
        pinned = null;
        tip.hide();
    };
    var showTip = function(element) {
        tip.text(element.getAttribute('data-tip')).show();
        var box = element.getBoundingClientRect(), above = box.top - tip.outerHeight() - 6;
        tip.css({
            left: Math.max(8, Math.min(box.left, window.innerWidth - tip.outerWidth() - 8)),
            top: above < 8 ? box.bottom + 6 : above
        });
    };
    $(document).on('pointerover pointerout', '#crewPanel [data-tip]', function(e) {
        // A finger also "hovers", right before its click.
        if (pinned || e.originalEvent.pointerType !== 'mouse') return;
        if (e.type === 'pointerover') showTip(this);
        else hideTip();
    }).on('click', function(e) {
        var element = $(e.target).closest('#crewPanel [data-tip]')[0], isSame = element === pinned;
        hideTip();
        // Pictures open the character.
        if (!element || isSame || $(e.target).closest('a').length) return;
        showTip(element);
        pinned = element;
    }).on('keydown', function(e) {
        if (e.key === 'Escape') hideTip();
    });
    document.addEventListener('scroll', hideTip, true);

    // The rows of the table and the slots are created later.
    var dragged = null;
    var getSlot = function(element) { return parseInt(element.getAttribute('data-crew-slot'), 10); };
    $(document).on('dragstart', '#tabulator-table .tabulator-row, [data-crew-slot]', function(e) {
        if (!crew.open) return;
        var isSlot = this.hasAttribute('data-crew-slot');
        dragged = isSlot ? { slot: getSlot(this), id: crew.slots[getSlot(this)] } :
            { id: parseInt(window.charTable.getRow(this).getData().col0, 10) };
        // Firefox only starts to drag with data.
        e.originalEvent.dataTransfer.setData('text/plain', String(dragged.id));
    }).on('dragend', function() {
        dragged = null;
    }).on('dragenter dragover', '[data-crew-slot]', function(e) {
        if (dragged) e.preventDefault();
    }).on('drop', '[data-crew-slot]', function(e) {
        if (!dragged) return;
        e.preventDefault();
        var target = getSlot(this), source = dragged;
        dragged = null;
        $rootScope.$apply(function() {
            if (source.slot !== undefined) {
                crew.slots[source.slot] = crew.slots[target];
                var support = crew.supports[source.slot];
                crew.supports[source.slot] = crew.supports[target];
                crew.supports[target] = support;
            }
            crew.put(source.id, target);
        });
    });
}).directive('crewResize', function($storage) {
    // The panel sits at the bottom right, so its handle is at the top left. On phones only the height counts.
    return function(scope, element) {
        var handle = element[0], panel = handle.parentNode, start = null;
        var size = $storage.get('crewSize', { });

        // On the root, the list needs the height as well. The stylesheet has the limits.
        var show = function() {
            [ 'width', 'height' ].forEach(function(side) {
                if (size[side]) document.documentElement.style.setProperty('--crew-' + side, size[side] + 'px');
                else document.documentElement.style.removeProperty('--crew-' + side);
            });
        };
        var resize = function(from, byX, byY) {
            size = { width: from.width + byX, height: from.height + byY };
            show();
        };
        var save = function() {
            // What is left after the limits, otherwise the next drag starts with a dead zone.
            var box = panel.getBoundingClientRect();
            // The full width of a phone is not a choice.
            size = { width: handle.offsetLeft < 0 ? box.width : $storage.get('crewSize', { }).width, height: box.height };
            $storage.set('crewSize', size);
            show();
        };

        handle.addEventListener('pointerdown', function(e) {
            start = { x: e.clientX, y: e.clientY, box: panel.getBoundingClientRect() };
            handle.setPointerCapture(e.pointerId);
        });
        handle.addEventListener('pointermove', function(e) {
            if (start) resize(start.box, start.x - e.clientX, start.y - e.clientY);
        });
        [ 'pointerup', 'pointercancel' ].forEach(function(type) {
            handle.addEventListener(type, function(e) {
                var isMoved = start && (start.x !== e.clientX || start.y !== e.clientY);
                start = null;
                if (isMoved) save();
            });
        });
        handle.addEventListener('keydown', function(e) {
            var step = { ArrowLeft: [ 20, 0 ], ArrowRight: [ -20, 0 ], ArrowUp: [ 0, 20 ], ArrowDown: [ 0, -20 ] }[e.key];
            if (!step) return;
            e.preventDefault();
            resize(panel.getBoundingClientRect(), step[0], step[1]);
            save();
        });
        handle.addEventListener('dblclick', function() {
            size = { };
            $storage.set('crewSize', size);
            show();
        });
        show();
    };
}).directive('unitThumbnail', function() {
    return function(scope, element, attributes) {
        var urls = [ ];
        element.on('error', function() {
            if (urls.length) element[0].src = urls.shift();
        });
        attributes.$observe('unitThumbnail', function(id) {
            var paths = Utils.getThumbnailUrl(parseInt(id, 10), '..');
            urls = [ paths.jap, '../api/images/common/noimage.png' ];
            element[0].src = paths.glo;
        });
    };
});

})();
