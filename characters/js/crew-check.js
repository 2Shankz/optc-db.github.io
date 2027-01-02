(function() {

var CrewCheck = { };

// The first one is the own captain, the only one that "your Captain is a ..." means.
CrewCheck.SLOTS = [ 'Captain', 'Friend Captain', 'Crew 1', 'Crew 2', 'Crew 3', 'Crew 4' ];

var normalize = function(name) { return Utils.normalizeText(name).toLowerCase().trim(); };

var flatten = function(value) { return [ ].concat.apply([ ], value); };

// The suffix selects a character for VS and the starting type for a PvE dual unit.
var getUnitId = CrewCheck.getUnitId = function(id) { return parseInt(id, 10); };
var getCharacter = function(id) { return parseInt(String(id).split('-')[1], 10) || 0; };
var dualType = function(id) {
    return getCharacter(id) && window.units[getUnitId(id)]['class'] ? window.units[id].type : '';
};

CrewCheck.choosePve = function(id) { return window.units[id + '-1'] ? id + '-1' : id; };

/** @returns {number|string} The first character of a VS unit, other units stay as they are */
CrewCheck.choose = function(id) {
    // Dual units also have two characters, but classes of their own.
    return window.units[id + '-1'] && !window.units[id]['class'] ? id + '-1' : id;
};

/** @returns {string} The other VS character or dual type, empty if there is no choice */
CrewCheck.getOther = function(id) {
    if (!getCharacter(id)) return '';
    var other = getUnitId(id) + '-' + (3 - getCharacter(id));
    return !window.units[other] || dualType(id) === window.units[other].type ? '' : other;
};

// VS units list the families of both characters. What a unit with only one of them has tells which ones are its own.
var getFamilies = function(id) {
    var families = window.families[getUnitId(id)] || [ ];
    if (!getCharacter(id)) return families;
    var name = window.units[id].name;
    var alone = Object.keys(window.families).find(function(other) {
        return window.units[other] && !window.units[other + '-1'] && (window.families[other] || [ ]).includes(name);
    });
    return alone ? families.filter(function(family) { return window.families[alone].includes(family); }) : [ name ];
};

var getDetails = function(id) {
    var details = Object.assign({ }, window.details[getUnitId(id)]), character = getCharacter(id);
    if (character && !dualType(id)) Object.keys(details).forEach(function(key) { details[key] = details[key]?.['character' + character] || details[key]; });
    return details;
};

var traits = { };

// Picking a dual type keeps the classes, tags and names of both characters.
var getTraits = function(id) {
    if (traits[id]) return traits[id];
    var type = dualType(id);
    if (type) return traits[id] = Object.assign({ }, getTraits(getUnitId(id)), { type: [ type ] });
    var forms = [ id, id + '-1', id + '-2' ].map(function(key) { return window.units[key]; }).filter(Boolean);
    var collect = function(key) { return flatten(forms.map(function(form) { return form[key] || [ ]; })); };
    return traits[id] = {
        type: window.units[id + '-1'] && CrewCheck.choose(id) === id ? [ ] : collect('type'),
        'class': collect('class'),
        tag: getCharacter(id) ? window.tags[getUnitId(id)][getCharacter(id) - 1] : Utils.getUnitTags(id),
        family: getFamilies(id).map(normalize)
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
var parseKind = CrewCheck.parseKind = function(term) {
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
var parseGroup = CrewCheck.parseGroup = function(count, list) {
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
var parseCounts = CrewCheck.parseCounts = function(text) {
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

/** @returns {number[]} The groups of the regex that have a number like "Turns:", empty if the filter does not read it */
CrewCheck.getNumberGroups = function(matcher, description) {
    var number = (matcher.submatchers || [ ]).find(function(submatcher) { return submatcher.description === description; });
    return number ? number.groups : [ ];
};

// The strongest boost that the filter finds in a text, 0 for what the filter does not read.
var getStrength = function(text, matcher) {
    var getNumber = function(match, description) {
        return Math.max.apply(null, CrewCheck.getNumberGroups(matcher, description).map(function(group) { return parseFloat(match[group]) || 0; }).concat(0));
    };
    return Array.from(text.matchAll(new RegExp(matcher.regex, 'gi'))).map(function(match) {
        return { value: getNumber(match, 'Multiplier:'), turns: getNumber(match, 'Turns:'), override: /allowing override/i.test(match[0]) };
    }).sort(function(a, b) { return b.value - a.value || b.turns - a.turns; })[0];
};

/** @returns {boolean} Whether the crew still gets a weaker version without the condition, "..., by 1.75x otherwise" */
CrewCheck.hasFallback = function(condition) {
    return condition.sections.every(function(section) { return /\botherwise\b/i.test(section.text); });
};

/**
 * @param {string} key "special", "captain", "sailor" or "potential"
 * @returns {string} The ability without the sentences whose condition the crew does not meet
 */
var getActiveText = CrewCheck.getActiveText = function(crew, slot, supports, key) {
    var value = getDetails(crew[slot])[key];
    // The levels of a sailor ability and the potentials all count, they are not better versions of each other.
    var hasAll = value && typeof value === 'object' && (key === 'sailor' || key === 'potential');
    return (hasAll ? flatten(Object.values(value).map(getTexts)) : getTexts(value)).map(function(text) {
        return parseAbility(key, text, false).filter(function(condition) {
            return /^If/.test(condition.text) && CrewCheck.evaluate(condition, crew, slot, supports).status === 'missing';
        }).reduce(function(text, condition) {
            // "If ..., boosts ATK by 2x, by 1.5x otherwise" and "If ..., reduces Bind duration by 12 turns; reduces Bind duration by 7 turns
            // otherwise" do something in any case.
            var otherwise = condition.text.match(/(?:;|^)[^;]*\botherwise\b/i);
            return text.replace(condition.text, otherwise ? otherwise[0] : '');
        }, text);
    }).join('\n');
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
        return (id ? [ { id: id, isSupport: false, text: getActiveText(crew, slot, supports, 'special') } ] : [ ])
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

var getSpecialText = CrewCheck.getSpecialText = function(id) { return getTexts(getDetails(id).special).join('\n'); };

var getSpecialEffects = function(id) {
    return specials[id] = specials[id] || parseEffects(getSpecialText(id));
};

var getSupportText = CrewCheck.getSupportText = function(id) {
    var support = (window.details[id] || { }).support;
    return support && support[0] ? getTexts(support[0].description).join('\n') : '';
};

// Without what an enemy has to trigger, and without "uses an ATK Up special" if the special of the supported unit has none.
var getActiveSupport = CrewCheck.getActiveSupport = function(id, supported) {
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
    supported = getUnitId(supported);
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
    var details = getDetails(id);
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

var isKind = CrewCheck.isKind = function(id, kind) {
    return getTraits(id)[kind.field].includes(kind.field === 'family' ? normalize(kind.value) : kind.value);
};

/** @returns {boolean} Whether a boost "of [STR], Powerhouse and Cerebral characters" is also for a character. Positions like "top row" are for nobody. */
CrewCheck.isTarget = function(list, id) {
    if (/^(all|all other|Crew)$/i.test(list)) return true;
    var cost = list.match(/^Cost (\d+) or (more|less)$/i);
    if (cost) return cost[2] === 'more' ? window.units[getUnitId(id)].cost >= cost[1] : window.units[getUnitId(id)].cost <= cost[1];
    return parseGroup(1, list.replace(/^other /i, '')).kinds.some(function(kind) { return isKind(id, kind); });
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
 *      "unsure" or "likely" if specials or supports of the crew bring it. Each group has `have` and the kinds that are `present`, each buff the result of
 *      `getBestBuff` and `isMissing`. `activation` is when the support activates the Super Effect.
 */
CrewCheck.evaluate = function(condition, crew, slot, supports) {
    supports = supports || [ ];
    var countGroup = function(group) {
        var members = (condition.ownCaptain && !group.ofCrew ? crew.slice(0, 1) : crew).filter(Boolean);
        var support = [ supports[slot] ].filter(Boolean);
        var counted = !group.support ? members : group.support === 'only' ? support : members.concat(support);
        var present = group.kinds.filter(function(kind) { return counted.some(function(id) { return isKind(id, kind); }); });
        return Object.assign({ }, group, count(group, counted), { present: present });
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
 * @param {Object} [rules] The `getConditions` and `evaluate` of another mode, see `RumbleCheck.getRules`
 * @returns {Object[]} {id, slot, conditions} for each unit, a condition has `sections`, `status`, `groups` and `required`
 */
CrewCheck.check = function(crew, supports, rules) {
    rules = rules || CrewCheck;
    return crew.map(function(id, slot) {
        // Often the captain and the friend captain are the same. Only the first one can have a support.
        if (!id || slot === 1 && crew[0] === id && !(supports && supports[0])) return null;
        var rows = { };
        rules.getConditions(id).forEach(function(condition) {
            // The captain ability of the crew has no effect.
            if (condition.section === 'Captain' && slot > 1) return;
            var result = rules.evaluate(condition, crew, slot, supports);
            var key = JSON.stringify([ result.status, !!condition.ownCaptain, condition.other, result.activation, result.buffs, result.groups.concat(result.required)
                .map(function(group) { return [ group.count, group.have, group.kinds, group.unknown, group.support, group.ofEnemies ]; }) ]);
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

window.angular.module('optc').run(function($rootScope, $state, $storage, $timeout) {
    if ($rootScope.classic) return;

    // The view of the list decides which crew the panel shows.
    var MODES = {
        pve: { names: CrewCheck.SLOTS, rows: [ [ 1, 0, 2, 3, 4, 5 ] ], // on the screen, as in the game: the friend captain on the left
            storage: 'crew', choose: CrewCheck.choosePve, isLoaded: 'detailsLoaded', load: 'loadDetails' },
        rumble: { names: RumbleCheck.SLOTS, rows: [ [ 0, 1, 2, 3, 4 ], [ 5, 6, 7 ] ],
            storage: 'crewRumble', choose: CrewCheck.choose, isLoaded: 'rumbleLoaded', load: 'loadRumble' }
    };
    MODES.enemy = Object.assign({ }, MODES.rumble, { storage: 'crewEnemy' });
    var mode;
    var crew = $rootScope.crew = {
        open: $storage.get('crewOpen', true),
        tab: 'check', // or 'buffs', 'debuffs' and 'swap', in Rumble 'buffs' and with two teams 'overview'
        picking: null, // index of the slot that takes the next unit
        picksSupport: false, // ... as its support
        maxCost: RumbleCheck.MAX_COST,
        // The names of the sections without an icon show as text: the ability and the special of Rumble.
        sectionIcons: { Captain: 'section-captain', Special: 'SCD', Super: 'filter-super', 'Super Tandem': 'orb-TND', 'Super Special': 'section-super-special' },
        sourceIcons: { special: 'SCD', captain: 'section-captain', sailor: 'section-sailor', potential: 'section-potential', support: 'section-support-button' },
        statuses: {
            met: { icon: 'check_circle', label: 'Met' },
            missing: { icon: 'cancel', label: 'Not met' },
            weaker: { icon: 'remove_circle', label: 'Not met, only the weaker version applies' },
            likely: { icon: 'check_circle_outline', label: 'Probably met, a special or support of the crew brings it' },
            unsure: { icon: 'help', label: 'Depends on the fight or is not certain' },
            inactive: { icon: 'block', label: 'Has no effect' },
            always: { icon: 'check_circle', label: 'As long as this character is on the field' },
            temporary: { icon: 'schedule', label: 'Only for a time or under a condition' },
            nobody: { icon: 'help', label: 'Nobody in the crew gets it' }
        }
    };

    crew.debuffs = DebuffCheck.getDebuffs();
    crew.fight = $storage.get('crewFight', { stages: [ { number: 1, debuffs: [ ] } ] });
    crew.goal = $storage.get('crewGoal', null); // {slots, supports} before the first replacement
    if (crew.goal) crew.goal.slots = crew.goal.slots.map(CrewCheck.choosePve);
    crew.swapping = null; // index of the slot that gets a replacement
    crew.swapsSupport = false; // only its support gets one
    crew.allSupports = false; // also supports of other characters
    crew.pairing = null; // a support of other characters, which waits for one of them in the slot
    var typed = { }; // the least a player wants of an effect, by its key
    var setGoal = function(goal) {
        crew.goal = goal;
        $storage.set('crewGoal', goal);
    };
    var copyCrew = function() { return { slots: crew.slots.slice(), supports: crew.slots.map(function(id, slot) { return crew.supports[slot] || null; }) }; };
    var before = null; // the crew at the last update
    // A change of the slot that gets a replacement is compared with the crew before it. Any other change is what the player wants.
    var updateGoal = function() {
        var now = copyCrew(), changed = now.slots.map(function(id, slot) { return slot; }).filter(function(slot) {
            return now.slots[slot] !== before.slots[slot] || now.supports[slot] !== before.supports[slot];
        });
        if (changed.length === 1 && changed[0] === crew.swapping && crew.tab === 'swap') {
            if (!crew.goal) setGoal(before);
        } else if (crew.goal && changed.length) {
            changed.forEach(function(slot) {
                crew.goal.slots[slot] = now.slots[slot];
                crew.goal.supports[slot] = now.supports[slot];
            });
            setGoal(crew.goal);
        }
        if (angular.equals(crew.goal, now)) setGoal(null);
        before = now;
    };
    crew.dualType = dualType;
    crew.getName = function(id) {
        var type = dualType(id);
        return type ? window.units[getUnitId(id)].name + ' (' + type + ')' : window.units[id].name;
    };
    var getShortName = crew.getShortName = function(id) { return Utils.splitUnitName(crew.getName(id))[0]; };
    crew.switchLabel = function(id) {
        var other = CrewCheck.getOther(id), type = dualType(other);
        return other ? 'Switch to ' + window.units[other].name + (type ? ' (' + type + ')' : '') : '';
    };
    crew.getUnitId = getUnitId;
    crew.getOther = CrewCheck.getOther;

    var getDebuff = function(name) {
        return flatten(crew.debuffs.map(function(group) { return group.debuffs; })).find(function(debuff) { return debuff.name === name; });
    };

    // Who can remove the debuffs that the player has entered.
    var updateFight = crew.updateFight = function() {
        $storage.set('crewFight', crew.fight);
        crew.stages = crew.fight.stages.map(function(stage) {
            var debuffs = stage.debuffs.map(function(entry) {
                return {
                    entry: entry, name: entry.name, icon: getDebuff(entry.name).icon,
                    helpers: DebuffCheck.getHelpers(entry.name, crew.slots, crew.supports).map(function(helper) {
                        // "by 1-99 turns, 25% of duration" depends on the debuff.
                        helper.text = helper.turns === Infinity ? 'all' : helper.turns === 99 ? '%' : '-' + helper.turns;
                        helper.tip = crew.getName(helper.id) + ' (' + helper.source + ')\n' + (helper.turns === Infinity ? 'Removes ' + entry.name :
                            helper.turns === 99 ? 'Removes a part of ' + entry.name : entry.name + ' ' + helper.text);
                        return helper;
                    })
                };
            });
            var names = debuffs.map(function(debuff) { return debuff.name; });
            return {
                entry: stage, debuffs: debuffs, left: debuffs.filter(function(debuff) { return !debuff.helpers.length; }).length,
                searches: CharUtils.detailsLoaded ? DebuffCheck.getSearches(names) : [ ]
            };
        });
        // An empty crew does not need the abilities, the searches do.
        if (!CharUtils.detailsLoaded && crew.stages.some(function(stage) { return stage.debuffs.length > 1; }))
            CharUtils.loadDetails().then(function() { $rootScope.$applyAsync(updateFight); });
        crew.left = crew.stages.reduce(function(sum, stage) { return sum + stage.left; }, 0);
    };

    // Instead of a support: each filter of the sidebar that finds what it brings.
    var getSupportNeeds = function(goal, slot) {
        var now = crew.supports[slot];
        return CrewSwap.getSupportFilters(goal.supports[slot]).map(function(filter) {
            var submatchers = window.matchers.support[filter.group][filter.matcher].submatchers || [ ];
            var options = Object.keys(filter.params).map(function(i) { return submatchers[i].description; });
            return {
                filter: filter, effect: { key: filter.group + filter.matcher, name: filter.matcher.replace(/ supports$/, ''), icon: Utils.getFilterIcon(filter.group, filter.matcher) },
                orbs: [ ], text: options.join(' '), isSpare: false,
                status: !crew.swapped ? '' : now && CrewSwap.hasFilter(now, filter) ? 'met' : 'missing',
                tip: [ filter.matcher, options.join(', '), SOURCES.support ].filter(Boolean).join('\n')
            };
        });
    };

    var SOURCES = { captain: 'From the captain ability.', sailor: 'From the sailor ability.', potential: 'From a potential.', support: 'From the support.' };
    // What the crew loses without a character, and how much of it the new one brings.
    var updateSwap = function() {
        var goal = crew.goal || { slots: crew.slots, supports: crew.supports }, slot = crew.swapping;
        if (crew.tab !== 'swap' || crew.loading || slot === null) return;
        // Removed in another tab.
        if (!goal.slots[slot] || crew.swapsSupport && !goal.supports[slot]) return crew.swap(null);
        crew.swapped = crew.slots[slot] !== goal.slots[slot] || crew.supports[slot] !== goal.supports[slot];
        crew.breaks = crew.swapped && CrewSwap.breaksConditions(goal, crew);
        crew.needs = crew.swapsSupport ? getSupportNeeds(goal, slot) : CrewSwap.getNeeds(goal, crew, slot).map(function(need) {
            var effect = need.effect, isWeaker = crew.swapped && need.now < need.full;
            if (effect.key in typed) need.searched = typed[effect.key];
            var format = function(value) {
                return (effect.isDebuff ? '-' : '') + (value === Infinity ? 'all' : value.toLocaleString('en') + need.unit.replace(' turns', ''));
            };
            // "Matching" and "Super" orbs have no icon.
            var isOrb = !need.value && need.about.every(function(name) { return /^[A-Z]+$/.test(name); });
            return Object.assign(need, {
                isSpare: !need.isLost || effect.isMinor,
                orbs: !isOrb ? [ ] : need.about.map(function(name) { return (/^(STR|DEX|QCK|PSY|INT)$/.test(name) ? 'type-' : 'orb-') + name; }),
                text: !need.value ? isOrb ? '' : need.about.join(' ') : format(need.value) + (isWeaker ? ' \u2192 ' + (need.now ? format(need.now) : 0) : ''),
                status: !crew.swapped ? '' : !isWeaker ? 'met' : need.now ? 'unsure' : 'missing',
                tip: [
                    effect.name + (need.value ? ' ' + need.value.toLocaleString('en') + need.unit : ''),
                    need.list && 'For ' + need.list + (effect.name === 'Territory' ? '' : ' characters'), need.about.join(', '), SOURCES[need.source],
                    need.isLost ? '' : 'Others in the crew have it too.'
                ].filter(Boolean).join('\n')
            });
        }).sort(function(a, b) { return a.isSpare - b.isSpare; });
        crew.needs.forEach(function(need) {
            var isClear = need.effect.icon && crew.needs.filter(function(other) { return other.effect.icon === need.effect.icon; }).length === 1;
            need.label = isClear ? '' : need.effect.name.replace(/ \(.*/, '');
        });
    };

    // How to show what a condition or a boost asks for: types, classes and styles as icons, the rest as text.
    var showKind = function(kind) {
        kind.icon = /^(type|class|style)$/.test(kind.field) ? kind.field + '-' + kind.value : '';
        kind.tagClass = kind.field === 'tag' ? Utils.getTagClass(kind.value) : '';
    };

    var updateBoosts = function() {
        crew.boosts = CrewCheck.getBoosts(crew.slots, crew.supports);
        crew.boosts.forEach(function(boost) {
            boost.note = boost.members.length === 1 ? 'No overlap' : boost.stackable ? (boost.unused ? 'Only two count, one is stackable.' : 'Both count, one is stackable.') :
                boost.members.some(function(member) { return member.override; }) ? 'Only one counts, the marked ones can replace it.' :
                'Only the first one that you use counts.';
            boost.members.forEach(function(member) {
                member.strength = [ member.value ? member.value + 'x' : '', member.turns > 1 ? '(' + member.turns + ' turns)' : '' ].join(' ').trim();
                member.tip = crew.getName(member.id) + (member.isSupport ? ' (support)' : '') + '\n' + boost.name + ' ' + member.strength +
                    (member.override ? '\nCan replace the active boost.' : '');
            });
        });
        crew.boostGroups = [ ];
        crew.boosts.forEach(function(boost) {
            var group = crew.boostGroups.filter(function(group) { return group.note === boost.note; })[0];
            if (!group) crew.boostGroups.push(group = { note: boost.note, boosts: [ ] });
            group.boosts.push(boost);
        });
        crew.boostGroups.sort(function(a, b) { return (a.note === 'No overlap') - (b.note === 'No overlap'); });
        crew.unused = crew.boosts.reduce(function(sum, boost) { return sum + boost.unused; }, 0);
    };

    var signed = function(level) { return (level < 0 ? '' : '+') + level; };

    var getLevelTitle = function(stat, level) {
        var value = RumbleCheck.getValue(stat, level);
        return stat + ' Lv. ' + level + (value ? ' (' + value + ')' : '');
    };

    // What adds up for one character, with everybody who gives or takes something.
    var getTotalTip = function(stat, cell) {
        var getTitle = getLevelTitle.bind(null, stat);
        var isAlways = function(part) { return part.boost.status === 'always'; };
        var describe = function(part) {
            var boost = part.boost;
            var when = [ part.isEnemy ? 'enemy' : '', boost.section === 'Rumble Ability' ? '' : boost.section.toLowerCase(),
                boost.condition && !isAlways(part) ? boost.condition.text : '', boost.seconds ? boost.seconds + ' seconds' : '' ].filter(Boolean).join(', ');
            return signed(boost.level) + ' ' + getShortName(part.id) + (when ? ' (' + when + ')' : '');
        };
        var getLimit = function(title, change, isPart) {
            return change ? [ '', title + ' ' + getTitle(cell.level + change) ].concat(cell.parts.filter(function(part) {
                return !isAlways(part) && isPart(part.boost.level);
            }).map(describe)) : [ ];
        };
        return [ getShortName(cell.id), getTitle(cell.level) ].concat(cell.parts.filter(isAlways).map(describe))
            .concat(getLimit('At most', cell.up, function(level) { return level > 0; }))
            .concat(getLimit('At least', cell.down, function(level) { return level < 0; })).join('\n');
    };

    var updateOverview = function() {
        var teams = crew.isEnemy ? [ crew.opponents, crew.slots ] : [ crew.slots, crew.opponents ];
        crew.fighters = teams.map(function(team) { return team.slice(0, RumbleCheck.MAINS).filter(Boolean); });
        crew.overview = RumbleCheck.compare(teams[0], teams[1]);
        crew.overview.forEach(function(stat) {
            stat.icon = Utils.getFilterIcon('Buffs', stat.name);
            stat.lead = stat.crew.level - stat.enemy.level;
            stat.teams = [ stat.crew, stat.enemy ];
            stat.teams.forEach(function(team, i) {
                team.more = team.up ? signed(team.up) : '';
                team.less = team.down ? signed(team.down) : '';
                team.tip = [ (i ? 'Enemy' : 'Crew') + ', average of those on the field', getLevelTitle(stat.name, team.level),
                    signed(team.gain) + ' from the own team' ].concat(team.lose ? signed(team.lose) + ' from the other team' : [ ],
                    team.up ? [ '', 'At most ' + getLevelTitle(stat.name, team.level + team.up) ] : [ ],
                    team.down ? [ '', 'At least ' + getLevelTitle(stat.name, team.level + team.down) ] : [ ]).join('\n');
            });
        });
    };

    var updateRumbleBoosts = function() {
        var result = RumbleCheck.getBoosts(crew.slots, crew.opponents);
        crew.boosts = result.members;
        crew.tables = [ { name: crew.isEnemy ? 'Enemy' : 'Crew', totals: result.totals } ]
            .concat({ name: crew.isEnemy ? 'Crew' : 'Enemy', totals: RumbleCheck.getBoosts(crew.opponents, crew.slots).totals })
            .filter(function(table) { return table.totals.length; });
        flatten(crew.tables.map(function(table) { return table.totals; })).forEach(function(stat) {
            stat.icon = Utils.getFilterIcon('Buffs', stat.name);
            stat.cells.forEach(function(cell) {
                cell.isSub = cell.slot >= RumbleCheck.MAINS;
                cell.isWeakened = cell.parts.some(function(part) { return part.isEnemy && part.boost.status === 'always'; });
                cell.more = cell.up ? signed(cell.up) : '';
                cell.less = cell.down ? signed(cell.down) : '';
                cell.tip = getTotalTip(stat.name, cell);
            });
        });
        crew.unused = 0;
        crew.boosts.forEach(function(member) {
            member.name = getShortName(member.id);
            member.isSub = member.slot >= RumbleCheck.MAINS;
            var rows = { };
            member.boosts.forEach(function(boost) {
                var status = boost.reached.length || !/always|temporary/.test(boost.status) ? boost.status : 'nobody';
                // "Applies Lv. 5 ATK up ..." and "Applies Lv. 3 HP up ..." to the same characters is one row.
                var key = JSON.stringify([ status, boost.section, boost.condition && boost.condition.text, boost.seconds, boost.onEnemies, boost.target ]);
                var row = rows[key] = rows[key] || Object.assign({ }, boost, { status: status, stats: [ ], texts: [ ] });
                row.texts.push(boost.text);
                boost.stats.forEach(function(name) {
                    row.stats.push({ name: name, level: boost.level, icon: Utils.getFilterIcon(boost.level < 0 ? 'Debuffs' : 'Buffs', name) });
                });
            });
            member.boosts = Object.values(rows);
            member.boosts.forEach(function(row) {
                var label = row.status === 'inactive' && row.condition.isMode ? 'Only during Assault Rumble' : crew.statuses[row.status].label;
                row.tip = [ label + '.' ].concat(row.texts).join('\n\n');
                row.who = row.target.terms.map(function(term) { return flatten(term); });
                row.who.forEach(function(kinds) { kinds.forEach(showKind); });
                if (row.status === 'nobody') crew.unused++;
            });
        });
        updateOverview();
        crew.cost = RumbleCheck.getCost(crew.slots);
        crew.repeated = RumbleCheck.getRepeated(crew.slots).join(', ');
    };

    var update = function() {
        $storage.set(mode.storage, crew.slots);
        crew.size = crew.slots.filter(Boolean).length;
        crew.opponentSize = crew.opponents.filter(Boolean).length;
        if (crew.tab === 'overview' && !(crew.size && crew.opponentSize)) crew.tab = 'check';
        // Without the texts nobody can support anybody, saving that would drop the supports.
        if ((crew.size || crew.opponentSize) && !CharUtils[mode.isLoaded]) {
            if (crew.loading !== mode.load) CharUtils[mode.load]().then(function() { $rootScope.$applyAsync(update); });
            crew.loading = mode.load;
            crew.stages = [ ];
            return;
        }
        crew.loading = '';
        // The friend captain comes without a support. Rumble has none.
        crew.supports = crew.slots.map(function(id, slot) {
            var support = crew.supports[slot];
            return id && slot !== 1 && window.units[support] && CrewCheck.canSupport(support, id) ? support : null;
        });
        crew.members = CrewCheck.check(crew.slots, crew.supports, crew.isRumble && RumbleCheck.getRules(crew.opponents)).map(function(member) {
            member.name = getShortName(member.id);
            member.conditions.forEach(function(condition) {
                condition.support = condition.activation && crew.supports[member.slot];
                // Nothing that the player could fix with other characters.
                if (condition.wrongSlot) condition.status = 'inactive';
                else if (condition.status === 'missing' && CrewCheck.hasFallback(condition)) condition.status = 'weaker';
                var describe = function(sections) {
                    return [ crew.statuses[condition.status].label + '.' ].concat(sections.map(function(section) {
                        return section.name + ': ' + section.text;
                    })).join('\n\n');
                };
                condition.tip = describe(condition.sections);
                // Each ability with only its own texts.
                condition.abilities = Array.from(new Set(condition.sections.map(function(section) { return section.name; }))).map(function(name) {
                    return { name: name, tip: describe(condition.sections.filter(function(section) { return section.name === name; })) };
                });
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
                // The portraits of all who count for a name take less room than the name and match the number.
                var members = Array.from(new Set(crew.slots.concat(crew.supports).filter(Boolean)));
                condition.lists.forEach(function(group) {
                    group.searches = CrewCheck.getSearches(group);
                    group.kinds.forEach(showKind);
                    group.units = new Map(group.present.filter(function(kind) { return kind.field === 'family'; }).map(function(kind) {
                        return [ kind, members.filter(function(id) { return isKind(id, kind); }) ];
                    }).filter(function(entry) { return entry[1].length; }));
                    // Who is there comes first. Who could also be there matters only as long as somebody is missing.
                    var isDone = condition.status === 'met' || condition.status === 'likely';
                    var isNames = group.kinds.every(function(kind) { return kind.field === 'family'; });
                    group.limit = isDone && isNames ? group.present.length || 1 : 6;
                    group.kinds = group.present.concat(group.kinds.filter(function(kind) { return !group.present.includes(kind); }));
                });
            });
            // What is left to do, or a check mark.
            member.summary = [ 'missing', 'weaker', 'unsure', 'likely', 'met' ].map(function(status) {
                return { status: status, count: member.conditions.filter(function(condition) { return condition.status === status; }).length };
            }).filter(function(item) { return item.count; });
            var isOpen = function(item) { return /^(missing|weaker|unsure)$/.test(item.status); };
            member.summary = member.summary.some(isOpen) ? member.summary.filter(isOpen) : member.summary.slice(0, 1);
            return member;
        }).filter(function(member) { return member.conditions.length; });
        crew.problem = '';
        if (crew.isRumble) updateRumbleBoosts();
        else updateBoosts();
        crew.missing = crew.members.reduce(function(sum, member) {
            return sum + member.conditions.filter(function(condition) { return condition.status === 'missing'; }).length;
        }, 0);
        if (crew.isRumble) return;
        $storage.set('crewSupports', crew.supports);
        updateGoal();
        updateFight();
        updateSwap();
    };

    // Without events, they would build the table again. The search box follows the URL.
    var setQuery = function(query) { $state.go('.', { query: query }, { notify: false, reload: false }); };

    // The filters that Replace has turned on.
    var searched = [ ];
    var getState = function(filter) { return $rootScope.filters.custom[filter.target][filter.group].matchers[filter.matcher]; };
    var clearSearched = function() {
        searched.forEach(function(filter) { getState(filter).enabled = false; });
        searched = [ ];
    };

    var queryBefore = '';
    var pick = function(slot, support) {
        if (crew.picksSupport && /^supports:/.test($state.params.query)) setQuery(queryBefore);
        if (crew.picksSupport) clearSearched();
        crew.picking = slot;
        crew.picksSupport = !!support;
        crew.problem = '';
    };

    crew.toggle = function() {
        crew.open = !crew.open;
        crew.listShown = false;
        $storage.set('crewOpen', crew.open);
        crew.swap(null);
    };
    crew.select = function(slot) { pick(crew.picking === slot && !crew.picksSupport ? null : slot); };
    // Phones: the crew covers the whole list. It steps aside for a pick from the list and comes back with it.
    var phone = window.matchMedia('(max-width: 768px)');
    crew.showList = function(isShown) { crew.listShown = isShown && phone.matches; };
    // With a filter it searches for a support that a condition asks for.
    crew.selectSupport = function(slot, filter) {
        if (!filter && crew.picking === slot && crew.picksSupport) return pick(null);
        // From one slot to the next, the query is already the one for supports.
        if (!crew.picksSupport) queryBefore = $state.params.query || '';
        pick(slot, true);
        setQuery('supports:' + getUnitId(crew.slots[slot]) + (filter ? ' ' + filter : ''));
    };
    crew.put = function(id, slot) {
        var support = slot === crew.swapping ? crew.pairing : null;
        crew.slots[slot] = mode.choose(id);
        if (support) crew.pairing = null;
        pick(null);
        // Replace: the support that waited for a character it can support.
        if (support && CrewCheck.canSupport(support, crew.slots[slot])) crew.supports[slot] = support;
        else if (support) crew.problem = crew.getName(support) + ' cannot support this character.';
        update();
    };
    crew.switchCharacter = function(slot) {
        crew.slots[slot] = CrewCheck.getOther(crew.slots[slot]);
        // Changing type is not a replacement, even while looking for one.
        if (dualType(crew.slots[slot])) {
            before.slots[slot] = crew.slots[slot];
            if (crew.goal && getUnitId(crew.goal.slots[slot]) === getUnitId(crew.slots[slot])) {
                crew.goal.slots[slot] = crew.slots[slot];
                setGoal(crew.goal);
            }
        }
        update();
    };
    // In Replace, + in the list swaps the character or the support of the slot instead of adding one.
    crew.isReplacing = function() { return crew.tab === 'swap' && crew.swapping !== null && (crew.picking === null || crew.swapsSupport); };
    // Into the selected slot, otherwise into the next empty one.
    crew.add = function(id) {
        if (crew.picksSupport && !CharUtils.detailsLoaded) {
            CharUtils.loadDetails(true).then(function() { $rootScope.$applyAsync(function() { crew.add(id); }); });
            return;
        }
        var isSwap = crew.picking === null && crew.tab === 'swap' && crew.swapping !== null;
        var slot = isSwap ? crew.swapping : crew.picking === null ? crew.slots.indexOf(null) : crew.picking;
        // Phones stay on the list, the count on the crew button shows the new one. A full crew opens to say why nothing happened.
        if (!crew.open && (slot < 0 || !phone.matches)) crew.toggle();
        if (slot < 0) {
            crew.problem = 'The crew is full. Remove a character first.';
        } else if (!crew.picksSupport) {
            crew.put(id, slot);
            crew.showList(false);
        } else if (CrewCheck.canSupport(id, crew.slots[slot])) {
            crew.supports[slot] = id;
            pick(null);
            update();
            crew.showList(false);
        } else if (crew.swapsSupport && slot === crew.swapping) {
            pairWith(id);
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
        if (crew.isRumble) pick(null);
        else crew.keep();
        update();
    };
    // A search replaces the one before, all filters together would find nothing.
    var clearBuffFilters = function() {
        Object.keys(BUFFS).concat('Territory: Crew').forEach(function(name) {
            var filter = CrewCheck.getBuffFilter(name);
            $rootScope.filters.custom.special[filter.group].matchers[filter.matcher].enabled = false;
        });
        crew.debuffs.forEach(function(group) {
            group.debuffs.forEach(function(debuff) { $rootScope.filters.custom.special[debuff.group].matchers[debuff.name].enabled = false; });
        });
        $rootScope.filters.debuffs = null;
    };
    crew.search = function(query) {
        clearBuffFilters();
        setQuery(query);
    };
    crew.searchBuff = function(buff) {
        clearBuffFilters();
        $rootScope.applySuggestion([ CrewCheck.getBuffFilter(buff.name, buff.min) ]);
    };
    crew.searchDebuff = function(debuff) {
        clearBuffFilters();
        $rootScope.applySuggestion([ { target: 'special', group: getDebuff(debuff.name).group, matcher: debuff.name } ]);
    };
    // Replace: each chip is a filter of the sidebar. While picking a support, it is the one for supports.
    var getNeedFilter = function(need) { return need.filter || CrewSwap.getFilter(need, crew.picksSupport ? 'support' : ''); };
    crew.canSearch = function(need) { return !!getNeedFilter(need); };
    crew.canType = function(need) { return !need.filter && crew.isSearched(need) && getNeedFilter(need).hasNumber; };
    // Less than the crew had is often enough. Without a number, any amount counts.
    crew.setSearched = function(need) {
        typed[need.effect.key] = need.searched > 0 ? need.searched : 0;
        var filter = getNeedFilter(need);
        // Only a filter that is off forgets its old number.
        getState(filter).enabled = false;
        FilterSearch.apply($rootScope.filters, filter);
    };
    crew.isSearched = function(need) {
        var filter = getNeedFilter(need);
        return !!filter && !!getState(filter).enabled;
    };
    crew.toggleNeed = function(need) {
        var filter = getNeedFilter(need);
        if (!filter) return;
        // After a pick, the list shows all characters again.
        if (crew.swapsSupport && !crew.picksSupport) crew.showAllSupports(crew.allSupports);
        if (getState(filter).enabled) getState(filter).enabled = false;
        else {
            FilterSearch.apply($rootScope.filters, filter);
            searched.push(filter);
        }
    };
    crew.searchSupports = function(isOn) {
        if (crew.picksSupport === isOn) return;
        // A support only has to bring what the new character does not.
        var needs = crew.needs.filter(function(need) { return crew.isSearched(need) && !(isOn && need.status === 'met'); });
        clearSearched();
        crew.selectSupport(crew.swapping);
        // What is still on is from the player.
        needs.filter(function(need) { return !crew.isSearched(need); }).forEach(crew.toggleNeed);
    };
    // Replace: instead of a support, also those of other characters.
    crew.showAllSupports = function(isAll) {
        crew.allSupports = isAll;
        if (!crew.picksSupport) crew.selectSupport(crew.swapping);
        setQuery(isAll ? '' : 'supports:' + getUnitId(crew.slots[crew.swapping]));
    };
    // Such a support needs one of the characters it supports in the slot. Replace looks for them, the pick brings the support along.
    var pairWith = function(support) {
        var query = Utils.generateSupportedCharactersQuery(window.details[support].support[0].Characters, window.families[support]);
        pick(null);
        clearSearched();
        crew.swapsSupport = false;
        crew.allSupports = false;
        crew.pairing = support;
        setQuery(query || '');
        updateSwap();
    };
    crew.show = function(tab) {
        crew.tab = tab;
        updateSwap();
    };
    crew.getReplaced = function(slot, isSupport) { return (crew.goal || crew)[isSupport ? 'supports' : 'slots'][slot]; };
    // After a removal, the slot still shows who it is about.
    crew.getShown = function(slot, isSupport) { return (isSupport ? crew.supports : crew.slots)[slot] || crew.getReplaced(slot, isSupport); };
    crew.swap = function(slot, isSupport) {
        pick(null);
        clearSearched();
        var isOpen = crew.swapping === slot && crew.swapsSupport === !!isSupport;
        crew.swapping = isOpen ? null : slot;
        crew.swapsSupport = !isOpen && !!isSupport;
        crew.allSupports = false;
        typed = { };
        crew.pairing = null;
        // Instead of a support, only another support of the same character.
        if (crew.swapsSupport) crew.selectSupport(slot);
        updateSwap();
    };
    crew.undoSwaps = function() {
        crew.slots = crew.goal.slots;
        crew.supports = crew.goal.supports;
        setGoal(null);
        before = copyCrew();
        pick(null);
        };
    // The crew as it is now is the one to compare with.
    crew.keep = function() {
        crew.swap(null);
        setGoal(null);
    };

    crew.isSearching = function(search) { return angular.equals($rootScope.filters.debuffs, search); };
    crew.searchDebuffs = function(search) {
        var isSearching = crew.isSearching(search);
        clearBuffFilters();
        if (!isSearching) $rootScope.applySuggestion([ { field: 'debuffs', value: search } ]);
    };
    // The list of debuffs opens below the button, which often is at the bottom of the panel.
    crew.choose = function(index) {
        crew.choosing = index;
        $timeout(function() { $('.crew-choose > div').each(function() { this.scrollIntoView({ block: 'nearest' }); }); });
    };
    crew.addStage = function() {
        var last = crew.fight.stages[crew.fight.stages.length - 1];
        crew.fight.stages.push({ number: (last && last.number || 0) + 1, debuffs: [ ] });
        updateFight();
        crew.choose(crew.fight.stages.length - 1);
    };
    crew.removeStage = function(stage) {
        crew.fight.stages.splice(crew.fight.stages.indexOf(stage.entry), 1);
        crew.choosing = null;
        updateFight();
    };
    crew.hasDebuff = function(stage, name) { return stage.debuffs.some(function(debuff) { return debuff.name === name; }); };
    crew.addDebuff = function(stage, name) {
        stage.entry.debuffs.push({ name: name });
        crew.choosing = null;
        updateFight();
        // The pressed button is gone, the next debuff starts here.
        $timeout(function() {
            var member = $('.crew-member').eq(crew.fight.stages.indexOf(stage.entry));
            var plus = member.find('.crew-plus')[0];
            // Safari scrolls later than the others. On phones, both do not always fit, then the new debuff is the one to see.
            plus.focus({ preventScroll: true });
            [ plus, member.find('.crew-condition').last()[0] ].forEach(function(element) { element.scrollIntoView({ block: 'nearest' }); });
        });
    };
    crew.removeDebuff = function(stage, debuff) {
        stage.entry.debuffs.splice(stage.entry.debuffs.indexOf(debuff.entry), 1);
        updateFight();
    };

    var getStored = function(mode) {
        var stored = $storage.get(mode.storage, [ ]);
        return mode.names.map(function(name, i) { return window.units[stored[i]] ? mode.choose(stored[i]) : null; });
    };
    var setMode = function(next) {
        mode = next;
        crew.swap(null);
        Object.assign(crew, {
            isRumble: mode !== MODES.pve,
            isEnemy: mode === MODES.enemy,
            names: mode.names,
            rows: mode.rows,
            slots: getStored(mode),
            // The other team in Rumble, the one that the slots do not show.
            opponents: mode === MODES.pve ? [ ] : getStored(mode === MODES.enemy ? MODES.rumble : MODES.enemy),
            supports: mode === MODES.pve ? $storage.get('crewSupports', [ ]) : [ ],
            // The results of the other view, until the data for this one is there.
            members: [ ],
            boosts: [ ],
            tables: [ ]
        });
        before = copyCrew();
        // These are only about the stages of PvE.
        if (crew.isRumble && /^(debuffs|swap)$/.test(crew.tab)) crew.tab = 'check';
        update();
    };
    crew.showEnemy = function(isEnemy) { setMode(isEnemy ? MODES.enemy : MODES.rumble); };
    $rootScope.$watch('isRumbleView', function(isRumble) {
        setMode(isRumble ? MODES.rumble : MODES.pve);
        if (crew.size && crew.opponentSize) crew.tab = 'overview';
    });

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
        // An ability lies in the button that explains all of them.
        if ($(e.target).closest('[data-tip]')[0] !== this) return;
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
    // A unit from another slot changes places with the one in the target.
    var drop = function(source, target) {
        $rootScope.$apply(function() {
            if (source.slot !== undefined) {
                crew.slots[source.slot] = crew.slots[target];
                var support = crew.supports[source.slot];
                crew.supports[source.slot] = crew.supports[target];
                crew.supports[target] = support;
            }
            crew.put(source.id, target);
        });
    };
    $(document).on('dragstart', '#tabulator-table .tabulator-row, [data-crew-slot]', function(e) {
        if (touch) e.preventDefault(); // the finger drags already, see below
        if (!crew.open || touch) return;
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
        var source = dragged;
        dragged = null;
        drop(source, getSlot(this));
    });

    // Browsers only drag with a mouse reliably, so a finger moves a copy of the portrait from slot to slot.
    var touch = null; // {pointer, slot, x, y, image, ghost}
    var markTarget = function(e) {
        var target = e && $(document.elementFromPoint(e.clientX, e.clientY)).closest('[data-crew-slot]')[0];
        $('.drop-slot').not(target).removeClass('drop-slot');
        $(target).addClass('drop-slot');
        return target;
    };
    document.addEventListener('pointerdown', function(e) {
        var unit = e.pointerType !== 'mouse' && e.isPrimary && e.target.closest('[data-crew-slot] a.crew-pick');
        touch = unit ? { pointer: e.pointerId, slot: getSlot(unit.closest('[data-crew-slot]')), x: e.clientX, y: e.clientY, image: unit.querySelector('img') } : null;
    });
    document.addEventListener('pointermove', function(e) {
        if (!touch || e.pointerId !== touch.pointer) return;
        if (!touch.ghost) {
            if (Math.hypot(e.clientX - touch.x, e.clientY - touch.y) < 10) return; // still a tap
            touch.ghost = $(touch.image).clone().addClass('crew-ghost').appendTo(document.body);
        }
        touch.ghost.css({ left: e.clientX, top: e.clientY });
        markTarget(e);
    });
    [ 'pointerup', 'pointercancel' ].forEach(function(type) {
        document.addEventListener(type, function(e) {
            if (!touch || e.pointerId !== touch.pointer) return;
            var source = touch, target = source.ghost && type === 'pointerup' && markTarget(e);
            touch = null;
            markTarget(null);
            if (source.ghost) source.ghost.remove();
            if (target && getSlot(target) !== source.slot) drop({ slot: source.slot, id: crew.slots[source.slot] }, getSlot(target));
        });
    });
    // The menu of a link after a long press would end the drag.
    document.addEventListener('contextmenu', function(e) { if (touch) e.preventDefault(); });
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
            var type = dualType(id);
            var paths = Utils.getThumbnailUrl(type ? getUnitId(id) + '-' + type : getCharacter(id) ? id : getUnitId(id), '..');
            urls = [ paths.jap, '../api/images/common/noimage.png' ];
            element[0].src = paths.glo;
        });
    };
});

})();
