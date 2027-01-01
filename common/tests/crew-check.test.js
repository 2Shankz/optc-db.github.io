// Not ./DBLoader: it extends Array.prototype, which `Utils.parseUnits` trips over.
import "../data/units"
import "../data/cooldowns"
import "../data/details"
import "../data/evolutions"
import "../data/families"
import "../data/flags"
import "../data/filterOptions"
import "../data/matchers"
import "../data/tags"
import "../data/availableClasses"
import "../data/availableTags"
import "../js/utils"
import "../js/unitVariants"
import "../../characters/js/utils"

// The file also registers itself in the page, which is not part of these tests.
const app = { run: () => app, directive: () => app }
window.angular = globalThis.angular = { module: () => app }
globalThis.Utils = window.Utils
window.UnitVariants.augment()
window.Utils.parseUnits()
require("../../characters/js/crew-check")

const { CrewCheck } = window

// Units with only the traits that the conditions ask for.
const addUnit = (id, unit) => {
    window.units[id] = { type: unit.type || "STR", class: unit.class || ["Fighter"] }
    window.tags[id] = unit.tags || []
    window.families[id] = unit.families || ["Unit " + id]
    return id
}
const addDetails = details => {
    const id = addUnit(Object.keys(window.units).length + 90000, {})
    window.details[id] = details
    return id
}
const FIGHTER = addUnit(80001, { class: ["Fighter"] })
const SLASHER = addUnit(80002, { class: ["Slasher"], type: "DEX" })
const SHOOTER = addUnit(80003, { class: ["Shooter"], type: "DEX" })
const ROYAL = addUnit(80004, { class: ["Striker"], tags: ["Former / Royalty"] })
const NAMI = addUnit(80005, { class: ["Driven"], families: ["Nami"] })
const NAMI2 = addUnit(80006, { class: ["Driven"], families: ["Nami"] })
const ZORO = addUnit(80007, { class: ["Slasher"], families: ["Roronoa Zoro"] })

const check = (details, crew, slot = 0) => {
    const [condition] = CrewCheck.getConditions(addDetails(details))
    return condition && CrewCheck.evaluate(condition, crew, slot)
}
const CREW = "This character must be captain and your crew must consist of any "
const LIST = " of the following, excluding Supports and counting only 1 per unit: "

describe("Crew check", () => {
    test("counts every class of a list, not only the first", () => {
        const details = { captain: "If your crew has 3+ Fighter, Slasher or Shooter characters, boosts ATK by 5x" }
        expect(check(details, [FIGHTER, SLASHER, SHOOTER])).toMatchObject({ status: "met", groups: [{ have: 3 }] })
        expect(check(details, [FIGHTER, SLASHER, ROYAL])).toMatchObject({ status: "missing", groups: [{ have: 2 }] })
    })

    test("tells which of the wanted kinds are in the crew", () => {
        const details = { captain: "If your crew has 3+ Fighter, Slasher or Shooter characters, boosts ATK by 5x" }
        const present = (...args) => check(...args).groups[0].present.map(kind => kind.value)
        expect(present(details, [SHOOTER, FIGHTER, ROYAL])).toEqual(["Fighter", "Shooter"])
        expect(present(details, [ROYAL])).toEqual([])
    })

    test("finds shortened tags and types", () => {
        expect(check({ special: "If your crew has 1+ [Royalty] characters, boosts ATK" }, [ROYAL]).status).toBe("met")
        expect(check({ special: "If your crew has 2 or more [DEX] characters, boosts ATK" }, [SLASHER, SHOOTER]).status).toBe("met")
        expect(check({ captain: "If your crew has 3 or more characters of the same Type, boosts ATK" }, [SLASHER, SHOOTER, ROYAL]))
            .toMatchObject({ status: "missing", groups: [{ have: 2 }] })
    })

    test("only looks at the own captain for 'your Captain is'", () => {
        const details = { special: "If your Captain is a Slasher character, boosts ATK" }
        expect(check(details, [SLASHER, FIGHTER]).status).toBe("met")
        expect(check(details, [FIGHTER, SLASHER]).status).toBe("missing")
    })

    test("is unsure about what the crew does not tell", () => {
        const details = { captain: "If your crew has 1+ Fighter characters and field has Territory: [STR], boosts ATK" }
        expect(check(details, [FIGHTER]).status).toBe("unsure")
        expect(check(details, [SLASHER]).status).toBe("missing")
        expect(check({ superSpecialCriteria: CREW + "1" + LIST + "Nobody Known" }, [FIGHTER]).status).toBe("unsure")
        expect(check({ captain: "If your crew has 6 [TND] orbs, boosts ATK" }, [FIGHTER])).toBeUndefined()
    })

    test("keeps what else a condition asks for", () => {
        const [condition] = CrewCheck.getConditions(addDetails({
            special: "If your crew has 4+ [Navy] characters or your crew has Portgas D. Ace, boosts ATK. Boosts HP."
        }))
        expect(condition).toMatchObject({ other: "your crew has Portgas D. Ace", needsOther: false })
        expect(condition.text).toMatch(/Ace, boosts ATK$/)
    })

    test("super criteria: captain slots, alternatives and the same character twice", () => {
        const details = { superSpecialCriteria: CREW + "2" + LIST + "Nami, Roronoa Zoro" }
        expect(check(details, [NAMI, ZORO]).status).toBe("met")
        expect(check(details, [NAMI, ZORO], 2).status).toBe("missing")
        expect(check(details, [NAMI, NAMI2]).status).toBe("unsure")
        const alternatives = { superSpecialCriteria: CREW + "6 or 1" + LIST + "Striker characters or Nami, Roronoa Zoro" }
        expect(check(alternatives, [ZORO]).status).toBe("met")
        expect(check(alternatives, [ROYAL]).status).toBe("missing")
        const hp = { superSpecialCriteria: "This character must be captain and HP must be below 50% or your crew must consist of any 1" + LIST + "Nami" }
        expect(check(hp, [NAMI]).status).toBe("met")
        expect(check(hp, [ZORO]).status).toBe("unsure")
    })

    test("one of two lists is enough if they are joined by or", () => {
        const details = { superSpecialCriteria: CREW + "2" + LIST + "Nami, Roronoa Zoro or any 3 of the following: Fighter, Shooter characters" }
        expect(check(details, [NAMI, ZORO])).toMatchObject({ status: "met", groups: [{ have: 2, unknown: [] }, { have: 0 }], required: [] })
        expect(check(details, [FIGHTER, SHOOTER, FIGHTER]).status).toBe("met")
        expect(check(details, [NAMI, FIGHTER, SHOOTER]).status).toBe("missing")
    })

    test("needs the required characters as well", () => {
        const details = { superSpecialCriteria: CREW + "1" + LIST + "Nami, Roronoa Zoro. 1 of the following is required: Nami" }
        expect(check(details, [NAMI]).status).toBe("met")
        expect(check(details, [ZORO]).status).toBe("missing")
    })

    test("buffs: a boost alone, enhanced by another special, not by the own one", () => {
        const condition = { superSpecialCriteria: "This character must be captain. If your crew has an ATK Up or Orb Amplification buff with an effect of 5x or more" + " or your crew must consist of any 2" + LIST + "Nami, Roronoa Zoro" }
        const atk = addDetails({ special: "Boosts ATK against delayed enemies by 2x and boosts ATK of Fighter characters by 3x-4.5x for 1 turn" })
        const plus = addDetails({ special: "Increases boost effects of ATK Up and Orb Amplification buffs by +0.5x" })
        const times = addDetails({ special: "Increases boost effects of ATK Up buffs by 1.5x (up to 4.75x)" })
        const second = addDetails({ special: "Boosts ATK of all characters by 2x, and converts ATK Up into a Stackable ATK Up" })
        const strong = addDetails({ special: "Boosts Orb Effects of [DEX] characters by 8x for 3 turns" })
        expect(check(condition, [FIGHTER, atk])).toMatchObject({ status: "unsure", buffs: [{ value: 4.5 }, { value: 0 }] })
        expect(check(condition, [FIGHTER, atk, plus, plus])).toMatchObject({ status: "likely", buffs: [{ value: 5, by: [atk, plus] }, {}] })
        expect(check(condition, [FIGHTER, atk, times])).toMatchObject({ status: "unsure", buffs: [{ value: 4.75 }, {}] })
        // Stacked boosts stay two buffs.
        expect(check(condition, [FIGHTER, atk, second])).toMatchObject({ status: "unsure", buffs: [{ value: 4.5 }, {}] })
        expect(check(condition, [FIGHTER, strong]).status).toBe("likely")
        expect(check(condition, [NAMI, ZORO]).status).toBe("met")
    })

    test("buffs: a special does not bring its own condition", () => {
        const id = addDetails({ special: "If your crew has ATK UP when the special is activated, boosts ATK of all characters by 2x" })
        const [condition] = CrewCheck.getConditions(id)
        expect(CrewCheck.evaluate(condition, [id], 0).status).toBe("unsure")
        expect(CrewCheck.evaluate(condition, [id, id], 0).status).toBe("likely")
    })

    test("supports bring buffs, but only for a special that triggers them", () => {
        const [condition] = CrewCheck.getConditions(addDetails({ superSpecialCriteria: "This character must be captain. If your crew has an ATK Up buff with an effect of 5x or more" }))
        const atk = addDetails({ special: "Boosts ATK of Fighter characters by 4.5x for 1 turn" })
        const orbs = addDetails({ special: "Boosts Orb Effects of Fighter characters by 2x for 1 turn" })
        const addSupport = text => addDetails({ support: [{ Characters: "All characters", description: ["weaker", text] }] })
        const enhancer = addSupport("Once per adventure, when the supported character uses an ATK Up special, increases boost effects of ATK Up buffs by 1.2x (up to 5x).")
        const evaluate = (crew, supports) => CrewCheck.evaluate(condition, crew, 0, supports)
        expect(evaluate([FIGHTER, null, atk], [null, null, enhancer])).toMatchObject({ status: "likely", buffs: [{ value: 5, by: [atk, enhancer] }] })
        expect(evaluate([FIGHTER, null, atk, orbs], [null, null, null, enhancer])).toMatchObject({ status: "unsure", buffs: [{ value: 4.5 }] })
        const reaction = addSupport("Once per adventure, when an enemy inflicts you with Bind, boosts ATK of all characters by 5x for 1 turn.")
        expect(evaluate([FIGHTER, null, orbs], [null, null, reaction]).buffs[0].value).toBe(0)
    })

    test("supports activate the Super Effect", () => {
        const [condition] = CrewCheck.getConditions(addDetails({ superSpecialCriteria: CREW + "2" + LIST + "Nami, Roronoa Zoro" }))
        const result = CrewCheck.evaluate(condition, [FIGHTER], 0, [2938])
        expect(result).toMatchObject({ status: "likely", activation: "when you reach the 1st stage" })
        expect(CrewCheck.evaluate(condition, [null, null, FIGHTER], 2, [null, null, 2938]).status).toBe("unsure")
        expect(CrewCheck.evaluate(condition, [NAMI, ZORO], 0, [2938])).toMatchObject({ status: "met", activation: null })
        expect(CrewCheck.canSupport(2938, NAMI)).toBe(true)
        expect(CrewCheck.canSupport(2938, 2938)).toBe(false)
    })

    test("lists the same condition of several abilities once, captain abilities only for captains", () => {
        const text = "If your crew has 2+ Slasher characters, boosts ATK"
        const id = addDetails({ captain: text, special: text })
        const [captain, crew] = CrewCheck.check([id, id, id, SLASHER, null, null]).filter(member => member.id === id)
            .map(member => member.conditions.map(c => c.sections.map(section => section.name)))
        expect(captain).toEqual([["Captain", "Special"]])
        expect(crew).toEqual([["Special"]])
        expect(CrewCheck.check([id, id], [2938]).length).toBe(2)
    })

    test("search links find the characters that count", () => {
        const kinds = {}
        for (const id of Object.keys(window.details).filter(id => id < 80000))
            for (const condition of CrewCheck.getConditions(id))
                for (const kind of condition.groups.flatMap(group => group.kinds)) kinds[kind.field + kind.value] = kind
        const ids = Object.keys(window.units).filter(id => /^\d+$/.test(id) && id < 80000 && window.units[id].name)
        const wrong = Object.values(kinds).filter(kind => {
            const [search] = CrewCheck.getSearches({ kinds: [kind] })
            const parameters = window.Utils.generateSearchParameters(search.query)
            const condition = { groups: [{ count: 1, kinds: [kind], unknown: [] }] }
            return ids.some(id => {
                // In the list either type matches. A PvE slot uses the selected type.
                if (kind.field === "type" && window.units[id + "-1"] && window.units[id].class) return false
                const found = [id, id + "-1", id + "-2"].some(key => window.units[key] && window.units[key].class &&
                    window.Utils.checkUnitMatchSearchParameters(window.units[key], parameters))
                return found !== (CrewCheck.evaluate(condition, [id], 0).status === "met")
            })
        })
        expect(Object.keys(kinds).length).toBeGreaterThan(200)
        expect(wrong.map(kind => kind.value)).toEqual([])
    })

    test("missing buffs have a filter in the sidebar", () => {
        // Imu: "or if your crew has an ATK Up or Orb Amplification buff with an effect of 8x or more"
        const [imu] = CrewCheck.getConditions(4571)
        const getMissing = crew => CrewCheck.evaluate(imu, crew, 0).buffs.filter(buff => buff.isMissing).map(buff => buff.name)
        expect(getMissing([4571])).toEqual(["ATK UP", "Orb Amplification"])
        expect(getMissing([4571, 4563])).toEqual([])
        expect(CrewCheck.getBuffFilter("ATK UP", 8)).toMatchObject({ matcher: "ATK Boost", multiplier: ">=8" })
        for (const name of ["ATK UP", "Orb Amplification", "Color Affinity", "HP Overfill"]) {
            const { target, group, matcher } = CrewCheck.getBuffFilter(name)
            const { submatchers } = window.matchers[target][group][matcher]
            expect(name === "HP Overfill" || submatchers.some(submatcher => submatcher.description === "Multiplier:")).toBe(true)
        }
    })

    test("boosts of the same kind do not add up, unless one is stackable", () => {
        const find = (crew, name) => CrewCheck.getBoosts(crew).find(boost => boost.name === name)
        const orbs = find([4557, null, 4440, 4691], "Orb Effect: Boost")
        expect(orbs).toMatchObject({ stackable: false, unused: 2, label: "" })
        expect(orbs.members.map(member => [member.id, member.value])).toEqual([[4557, 8], [4440, 5], [4691, 4]])
        // 4663 converts Orb Boost into a Stackable Orb Boost.
        expect(find([4557, 4663], "Orb Effect: Boost")).toMatchObject({ stackable: true, unused: 0 })
        expect(find([4557, 4663, 4440], "Orb Effect: Boost").unused).toBe(1)
        // "allowing override"
        expect(find([4303, 4563], "ATK Boost").members.map(member => member.override)).toEqual([true, false])
        expect(find([4691], "Base ATK Boost")).toMatchObject({ icon: "effect-base-atk", label: "" })
        expect(CrewCheck.getBoosts([null, null])).toEqual([])
    })

    test("supports only bring their support ability, not their special", () => {
        const support = addDetails({
            special: "Boosts ATK of all characters by 2x for 1 turn.",
            support: [{ Characters: "All characters", description: ["weaker", "Once per adventure, when the supported character uses their special, boosts Orb Effects of all characters by 1.75x for 1 turn."] }]
        })
        expect(CrewCheck.getBoosts([FIGHTER], [support])).toMatchObject([{ name: "Orb Effect: Boost", members: [{ id: support, isSupport: true, value: 1.75 }] }])
        expect(CrewCheck.getBoosts([4557], [support]).find(boost => boost.name === "Orb Effect: Boost").unused).toBe(1)
    })

    test("conditions about the support", () => {
        const LUFFY = addUnit(80008, { families: ["Monkey D. Luffy"], type: "DEX" })
        const check = (text, crew, supports) => {
            const id = addDetails({ special: text })
            return CrewCheck.evaluate(CrewCheck.getConditions(id)[0], [id, ...crew], 0, supports)
        }
        const either = "If your crew has Monkey D. Luffy as a member or supporting this character, boosts ATK by 2x."
        expect(check(either, [FIGHTER], []).status).toBe("missing")
        expect(check(either, [LUFFY], []).status).toBe("met")
        expect(check(either, [FIGHTER], [LUFFY]).status).toBe("met")
        // The support of somebody else.
        expect(check(either, [FIGHTER], [null, LUFFY]).status).toBe("missing")

        const only = "If a [DEX] or [INT] character is supporting this character, boosts ATK by 2x."
        expect(check(only, [LUFFY], []).status).toBe("missing")
        expect(check(only, [], [LUFFY]).status).toBe("met")
        expect(check(only, [], [FIGHTER]).status).toBe("missing")

        const both = "If your crew has 2+ Slasher characters and a [DEX] character is supporting this character, boosts ATK by 2x."
        expect(check(both, [SLASHER, ZORO], [LUFFY])).toMatchObject({ status: "met", groups: [{ have: 2 }], required: [{ have: 1 }] })
        expect(check(both, [SLASHER, ZORO], []).status).toBe("missing")
        expect(check(both, [SLASHER], [LUFFY]).status).toBe("missing")
        const enemies = "If enemies have Barrier when the special is activated and a [DEX] character is supporting this character, boosts ATK by 2x."
        expect(check(enemies, [LUFFY], []).status).toBe("missing")
        expect(check(enemies, [], [LUFFY]).status).toBe("unsure")
        // The same crew, once alone, once with a [DEX] and once with an [INT] support.
        expect(CrewCheck.getConditions(4627).filter(condition => condition.section === "Special").map(condition => condition.required.length)).toEqual([0, 1, 1])
    })

    test("boosts with a condition only count if the crew meets it", () => {
        const LUFFY = addUnit(80009, { families: ["Monkey D. Luffy"] })
        const getBoost = (id, name, supports) => CrewCheck.getBoosts([id], supports).find(boost => boost.name === name)
        // "If your crew has Monkey D. Luffy as a member or supporting this character, boosts Orb Effects ... for 3 turns. Then ... for 1 turn."
        expect(getBoost(4679, "Orb Effect: Boost").members).toMatchObject([{ value: 3, turns: 1 }])
        expect(getBoost(4679, "Orb Effect: Boost", [LUFFY]).members).toMatchObject([{ value: 3, turns: 3 }])
        // Needs 3+ of some tags.
        expect(getBoost(4679, "Base ATK Boost")).toBe(undefined)
    })

    test("territories that the crew brings", () => {
        const DEX_FIELD = addDetails({ special: "Applies Territory: [DEX] to the field for 2 turns." })
        const FIGHTER_FIELD = addDetails({ special: "Applies Territory: Fighter to the field for 2 turns." })
        const CREW_FIELD = addDetails({ special: "Applies Territory: Crew to the field for 2 turns." })
        const special = "If field has Territory: [DEX] and Fighter or Territory: Crew when the special is activated, boosts ATK by 2x."
        expect(check({ special }, [null, DEX_FIELD]).status).toBe("unsure")
        expect(check({ special }, [null, DEX_FIELD, FIGHTER_FIELD]).status).toBe("likely")
        expect(check({ special }, [null, CREW_FIELD]).status).toBe("likely")
        expect(window.matchers.special["Boost Damage and Stats"].Territory.submatchers[CrewCheck.getBuffFilter("Territory: [DEX]").option].description).toBe("DEX")
    })

    test("more buffs, found with the filters of the sidebar", () => {
        const bring = special => addDetails({ special })
        const superOf = text => ({ superSpecialCriteria: "Can be launched as crewmate. " + text })
        const status = (text, special) => check(superOf(text), [null, bring(special)]).status
        expect(status("When your crew has a HP Guard buff", "Activates HP Guard of 50% effect for 2 turns.")).toBe("likely")
        expect(status("your team must have an End of Turn Healing buff applied", "Recovers 5,000 HP at the end of the turn for 3 turns.")).toBe("likely")
        expect(status("your crew must have Chain Addition or Chain Multiplication", "Boosts ATK of all characters by 2x for 1 turn.")).toBe("unsure")
        const marcus = "If your crew has a HP Overfill buff or a Status ATK Boost buff with an effect of 6x or more"
        expect(status(marcus, "Boosts ATK against delayed enemies by 6.5x for 1 turn.")).toBe("likely")
        expect(status(marcus, "Boosts ATK against delayed enemies by 3x for 1 turn.")).toBe("unsure")
    })

    test("counts characters next to a list", () => {
        const each = { captain: "If your crew has 2+ Slasher characters and there is a [STR] and [DEX] character in your crew, boosts ATK by 2x." }
        expect(check(each, [SLASHER, ZORO])).toMatchObject({ status: "met", required: [{ have: 2, count: 2 }] })
        expect(check(each, [SLASHER, SLASHER]).status).toBe("missing")
        const list = "any 1" + LIST + "Nami, Roronoa Zoro"
        const both = { superSpecialCriteria: "Can be launched as crewmate. Your crew must have 2+ Slasher or Striker characters, and your crew must consist of " + list }
        expect(check(both, [NAMI, SLASHER, ROYAL])).toMatchObject({ status: "met", required: [{ have: 2 }] })
        expect(check(both, [NAMI, SLASHER]).status).toBe("missing")
        const either = { superSpecialCriteria: "Can be launched as crewmate. Your crew must have 2 Slasher or Striker characters; or your crew must consist of " + list }
        expect(check(either, [FIGHTER, SLASHER, ROYAL]).status).toBe("met")
        expect(check(either, [NAMI]).status).toBe("met")
    })

    test("an unselected dual unit in Rumble stays one unit without a type", () => {
        const status = list => check({ special: `If your crew has ${list} characters, boosts ATK by 2x.` }, [4679]).status // Ace & Sabo, QCK and DEX

        expect(status("1+ [DEX]")).toBe("missing")
        expect(status("1+ [QCK]")).toBe("missing")
        expect(status("1+ Portgas D. Ace")).toBe("met")
        expect(status("2+ Portgas D. Ace or Sabo")).toBe("missing")
    })

    test("a PvE dual unit has one switchable type and keeps both characters", () => {
        const psy = CrewCheck.choosePve(4688)
        const str = CrewCheck.getOther(psy)
        expect([psy, str, CrewCheck.getOther(str)]).toEqual(["4688-1", "4688-2", psy])
        expect(CrewCheck.choosePve(str)).toBe(str)
        expect(CrewCheck.choose(4688)).toBe(4688)
        const teach = id => CrewCheck.check([2400, 2402, 3145, id])[1].conditions[0]
        expect(teach(psy)).toMatchObject({ status: "missing", groups: [{ have: 1 }] })
        // "..., by 1.75x otherwise": the page shows it as weaker, not as missing.
        expect(CrewCheck.hasFallback(teach(psy))).toBe(true)
        expect(CrewCheck.hasFallback({ sections: [{ text: "If your crew has 2 [STR] characters, boosts ATK by 2x" }] })).toBe(false)
        expect(teach(str)).toMatchObject({ status: "met", groups: [{ have: 2 }] })
        for (const id of [psy, str]) {
            expect(CrewCheck.isTarget("[PSY]", id)).toBe(id === psy)
            expect(CrewCheck.isTarget("[STR]", id)).toBe(id === str)
            expect(CrewCheck.isTarget("Hajrudin", id)).toBe(true)
            expect(CrewCheck.isTarget("Stansen", id)).toBe(true)
            expect(CrewCheck.getConditions(id)).toEqual(CrewCheck.getConditions(4688))
        }
    })

    test("only the chosen character of a VS unit counts", () => {
        const [zoro, nusjuro] = ["4529-1", "4529-2"]
        const counts = list => [zoro, nusjuro].map(id => check({ special: `If your crew has 1+ ${list} characters, boosts ATK by 2x.` }, [id]).status)

        expect(CrewCheck.choose(4529)).toBe(zoro)
        expect([CrewCheck.getOther(zoro), CrewCheck.getOther(nusjuro), CrewCheck.getOther(4529)]).toEqual([nusjuro, zoro, ""])
        expect([nusjuro, 4679, 4583].map(CrewCheck.choose)).toEqual([nusjuro, 4679, 4583]) // 4679 is a dual unit
        expect(counts("[DEX]")).toEqual(["met", "missing"])
        expect(counts("Cerebral")).toEqual(["missing", "met"])
        expect(counts("[Straw Hat Pirates]")).toEqual(["met", "missing"])
        expect(counts("Roronoa Zoro")).toEqual(["met", "missing"])
        const texts = id => CrewCheck.getConditions(id).map(({ text }) => text)
        expect(texts(zoro).join()).toContain("has ATK Up")
        expect(texts(nusjuro).join()).not.toContain("has ATK Up")
        const boosts = id => CrewCheck.getBoosts([id]).map(({ name }) => name)
        expect(boosts(zoro)).toContain("ATK Boost")
        expect(boosts(nusjuro)).not.toContain("ATK Boost")
        expect(boosts(nusjuro)).toContain("Color Affinity Boost")
        // Each name belongs to one of the two.
        const vs = Object.keys(window.units).filter(id => CrewCheck.choose(id) !== id)
        expect(vs.length).toBeGreaterThan(17)
        vs.forEach(id => {
            const isOwn = half => window.families[id].filter(value =>
                CrewCheck.evaluate({ groups: [{ count: 1, kinds: [{ field: "family", value }], unknown: [] }] }, [half], 0).status === "met")
            expect(isOwn(id + "-1").concat(isOwn(id + "-2"))).toEqual(window.families[id])
        })
    })

    test("real characters", () => {
        // "you need 3 Scientists"
        expect(CrewCheck.getConditions(4487).map(c => [c.section, c.groups[0].count, c.groups[0].kinds[0].value]))
            .toEqual([["Super", 3, "Scientist"], ["Captain", 3, "Scientist"], ["Special", 3, "Scientist"]])
        // Most of the Super criteria have to stay readable.
        const all = Object.keys(window.details).filter(id => id < 80000 && window.details[id].superSpecialCriteria)
            .flatMap(id => CrewCheck.getConditions(id).filter(c => c.section === "Super" && c.groups.length))
        const unknown = all.filter(c => c.groups.some(group => group.unknown.length))
        expect(all.length).toBeGreaterThan(300)
        expect(unknown.length / all.length).toBeLessThan(0.1)
    })
})
