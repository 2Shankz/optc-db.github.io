(function() {

var notes = {
    captainProportional: "The exact multiplier used to compute the damage is proportional to the " +
        "crew's remaining HP and is higher the #1 the HP is. The multiplier is calculated as #2. " +
        "At full health the boost is equal to #3x, with 1 HP left to #4x.",
    captainFixed:"The multiplier is #1 unless #2, in which case it is #3.",
    fixed: "Fixed damage means it entirely bypasses the enemy's defense.",
    gOrbs: "Characters with [G] orbs will deal 1.5x their normal damage. [G] orbs are affected by orb boosters.",
	noFixedPerc: "Specials that deal fixed damage or cut a percentage of the enemy's HP are not " +
        "affected by this captain ability",
    orb: "Orb amplification only affects matching and opposite orbs and works both ways: " +
        "matching orbs will deal #1 more damage and opposite orbs will deal #1 less damage.",
    poison: "Poison deals #1 character's ATK in fixed damage that bypasses defensive buffs at the end of each turn.",
    toxic: "Toxic starts at #1 character's attack and increases by #2 at the end of every turn until #3 damage per turn.",
    random: "Estimated random damage range: between #1 HP and #2 HP #3.",
    randomHeal: "Estimated random recovery range: between #1 HP and #2 HP.",
    randomHits: "The target of each of the #1 hits is chosen randomly.",
    specialProportional: "The exact multiplier used to compute the damage is proportional to the " +
        "crew's remaining HP and is higher the #1 the HP is. The multiplier is calculated as: #2.",
    stages: "The special can be used as soon as the first stage is reached.",
    specialBind: "Prevent you from activating Special Abilities.",
    rewind: "Some enemies can increase your cooldown by 1/2 turns, this Sailor Ability decreases that by #1 turn(s).",
    ignoreBarrier: "Damage that ignores damage negating abilities and barriers is similar to 6* Law's special, but only for this character.",
    zombie: "The protection only works when attacked by one single enemy and will leave the team with at least 1 HP; " +
        "the effect will not work when attacked by multiples enemies at once.",
    colorAffinity: "'Color Affinity' boosts color type advantages. For example, a STR unit normally deals 2x to a DEX unit and .5x to QCK. With this Color Affinity boost, it will deal (2*#1)x to DEX and (0.5/#1)x to QCK.",
    instantKill: "The chance for this character to instantly kill any enemy is #1. The kills can not be reset by exiting the game, but can change by passing the turn or killing an enemy on that stage.",
    additionalDamage: "Every attacking character gains additional damage if they land a hit no less than Good. Is affected by Conditional ATK boost and Affinity ATK boost",
    beneficial: "\"Beneficial\" orbs grant the same ATK boost as matching orbs and activate any Captain Abilities that are enabled by matching orbs.",
    enrage: "Enrage is activated when your crew took damage from your enemies or map effects in the previous turn or if you reduced your own HP in the previous turn",
};

/***********
 * Angular *
 ***********/

var app = angular.module('optc');
var directives = { }, filters = { };

/************************
 * Attribute directives *
 ************************/

directives.toInt = function() {
    return {
        restrict: 'A',
        require: 'ngModel',
        link: function(scope, element, attrs, ngModel) {
            ngModel.$parsers.push(function(value) { return '' + value; });
            ngModel.$formatters.push(function(value) { return parseInt(value, 10); });
        }
    };
};

/**********************
 * Element directives *
 **********************/

directives.linkButton = function() {
    return {
        restrict: 'E',
        replace: true,
        templateUrl: '../common/views/links.html',
        scope: { exclude: '@' },
        link: function(scope, element, attrs) {
            element.find(".trigger").click(function() {
                element.toggleClass("active"); 
            });
        }
    };
};

/***********
 * Filters * 
 ***********/

// What a support adds to the one it supports, "Adds 5% of this character's base ATK, HP and RCV to the supported character's base
// ATK, HP and RCV", is in almost every support text. Only the page shortens it, the whole sentence stays in the title.
var SUPPORT_STATS = /\badds (\d+(?:\.\d+)?%) of this character's base ((?:ATK|HP|RCV)(?:(?:, | and )(?:ATK|HP|RCV))*) to the supported character's base \2/gi;
// With the support at hand, also what that is at its highest level.
// shortcut: rounds down and leaves out limit breaks; check against the game if players report other numbers.
var shortenSupportStats = function(text, share, stats, unit) {
    var names = stats.toUpperCase().match(/ATK|HP|RCV/g);
    var values = !unit || !unit.maxLevel ? '' : ' (Lv. ' + unit.maxLevel + ': ' + names.map(function(stat) {
        return '+' + Math.floor(parseFloat(share) * unit['max' + stat] / 100).toLocaleString('en') + ' ' + stat;
    }).join(', ') + ')';
    return '<span title="' + text + '">+' + share + ' of this character\'s base ' + names.join(', ') + values + '</span>';
};

// One line per sentence, also before "<b>[AUTO+]</b>". An initial like the D in "Monkey D. Luffy" ends none.
filters.sentences = function() {
    return function(input) {
        return String(input || '').replace(/([^\s.]{2,}[.!?])\s+(?=[A-Z\[(<])/g, '$1\n').split('\n');
    };
};

filters.decorate = function() {
    // `unit`: whose text it is, for numbers that depend on it
    return function(input, unit) {
        if (!input) return 'None';
        if (Array.isArray(input)) { input = input[0]; }
        if (input.constructor != String) return 'N/A';
        return Utils.addTextIcons(input)
            .replace(/\[([^\[\]<]+)\]/g, function(text, name) {
                var tag = Utils.findTag(name);
                return tag ? '<span class="text-tag tag-category-' + tag.category + '" title="' + tag.name + '"><span class="icon-separator">[</span>' +
                    name + '<span class="icon-separator">]</span></span>' : text;
            })
            .replace(/\[?(STR|DEX|QCK|PSY|INT)\]?/g, '<span class="badge text-icon $1" title="$1">' + Utils.getIcon('type-$1') + '<span class="icon-name">$1</span></span>')
            .replace(/\[(RCV|TND|EMPTY|BLOCK|SUPERBLOCK|BOMB|SUPERBOMB|PARALYSIS|RAINBOW|SEMLA|WANO|G)\]/g,
                '<span class="badge text-icon $1" title="$1">' + Utils.getIcon('orb-$1') + '<span class="icon-name">$1</span></span>')
            // Between two icons without words, e.g. "[STR] and [DEX]". "or" makes a difference and stays.
            .replace(/(<\/span><\/span>)(, and |, | and )(?=<span class="[^"]*text-icon[^>]*><img[^>]*><span)/g,
                '$1<span class="icon-separator">$2</span>')
            // Last, as the steps before would change the icons and the title.
            .replace(SUPPORT_STATS, function(text, share, stats) { return shortenSupportStats(text, share, stats, unit); });
    };
};

filters.classLabels = function() {
    return function(input) {
        return input ? Utils.getClassLabels(input) : '';
    };
};

filters.icon = function() {
    return Utils.getIcon;
};

filters.range = function() {
    return function(input, total) {
        total = parseInt(total,10);
        for (var i=0;i<total;++i) input.push(i);
        return input;
    };
};

filters.notes = function() {
    return function(input) {
        if (!input) return input;
        return input.trim().replace(/#\{(.+?)\}/g,function(x,y) {
            var tokens = y.trim().split(/:/);
            if (!tokens.length || !notes.hasOwnProperty(tokens[0].trim())) return x;
            return notes[tokens[0].trim()].replace(/#(\d+)/g,function(a,b) {
                return (tokens[parseInt(b,10)] || '').trim();
            });
        });
    };
};

/******************
 * Initialization *
 ******************/

for (var directive in directives)
    app.directive(directive, directives[directive]);

for (var filter in filters)
    app.filter(filter, filters[filter]);

})();
