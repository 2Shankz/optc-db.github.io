import "../data/units"
import "../data/cooldowns"
import "../data/families"
import "../data/details"
import "../data/tags"
import "../data/matchers"
import "../data/filterOptions"
import "../data/availableClasses"
import "../data/availableTags"
import "../js/utils"
import "../js/unitVariants"
import "../../characters/js/utils"

// The files also register themselves in the page, which is not part of these tests.
const app = { run: () => app, directive: () => app }
window.angular = globalThis.angular = { module: () => app }
globalThis.Utils = window.Utils
globalThis.CharUtils = window.CharUtils
window.CharUtils.detailsLoaded = true
window.UnitVariants.augment()
window.Utils.parseUnits()
require("../../characters/js/crew-check")
globalThis.CrewCheck = window.CrewCheck
require("../../characters/js/debuff-check")
globalThis.DebuffCheck = window.DebuffCheck
require("../../characters/js/crew-swap")

const { CrewSwap } = window

let nextId = 91000
const addUnit = (special, { type = "STR", support, captain, className = "Fighter" } = {}) => {
    const id = nextId++
    window.units[id] = { id: String(id), name: "Unit " + id, type, class: [className], cost: 65 }
    window.tags[id] = []
    window.families[id] = ["Unit " + id]
    window.details[id] = { special, captain, support: support && [{ Characters: "All characters", description: [support] }] }
    window.units[id].support = window.details[id].support
    return id
}
const getCrew = (slots, supports = []) => ({ slots: [0, 1, 2, 3, 4, 5].map(i => slots[i] || null), supports: [0, 1, 2, 3, 4, 5].map(i => supports[i] || null) })
const getLost = (crew, slot, goal = crew) => CrewSwap.getNeeds(goal, crew, slot).filter(need => need.isLost).map(need => need.effect.name)
const getNeed = (crew, slot, name, goal = crew) => CrewSwap.getNeeds(goal, crew, slot).find(need => need.effect.name === name)
// What the sidebar shows with the filter of a need.
const describeFilter = (need, source) => {
    const filter = CrewSwap.getFilter(need, source)
    if (!filter) return null
    const { submatchers } = window.matchers[filter.target][filter.group][filter.matcher]
    return [filter.target, filter.matcher, ...Object.entries(filter.params).map(([i, param]) => submatchers[i].description + (param === true ? "" : " " + param))].join(" > ")
}

describe("Replace a character", () => {
    const other = addUnit("Deals damage.")
    const CREW = getCrew([4571, 4691, 4606, 4612, 4614, "4529-1"])

    test("only what nobody else has gets lost", () => {
        const both = addUnit("Boosts ATK of all characters by 3x for 1 turn, and reduces Bind duration by 5 turns.")
        const weaker = addUnit("Boosts ATK of all characters by 2x for 1 turn, and reduces Bind duration by 7 turns.")

        expect(getLost(getCrew([other, null, both]), 2)).toEqual(["ATK Boost", "Bind"])
        expect(getLost(getCrew([other, null, both, weaker]), 2)).toEqual(["ATK Boost"])
        expect(getLost(getCrew([other, null, both, weaker]), 3)).toEqual(["Bind"])
        // The support goes with the character.
        const support = addUnit("Deals damage.", { support: "Once per adventure, when the supported character uses a special, boosts Orb Effects of all characters by 2x for 1 turn." })
        expect(getLost(getCrew([other, null, both], [null, null, support]), 2)).toContain("Orb Effect: Boost")
    })

    test("territories, enhancers, cooldown, orbs and Status ATK count", () => {
        expect(getLost(CREW, 2)).toEqual(expect.arrayContaining(["Buff/Debuff Enhancers", "Orb Control: Change", "Increased Defense"]))
        // Roronoa Zoro removes more of it.
        expect(getLost(CREW, 2)).not.toContain("Threshold Damage Reduction")
        expect(getLost(CREW, 4)).toEqual(expect.arrayContaining(["Status ATK Boost: Weaken", "Special Cooldown Charge", "Set Target"]))
        expect(getLost(CREW, 0)).toEqual(expect.arrayContaining(["Passive ATK Boost", "Territory"]))
    })

    test("turns on the filter of the sidebar, with the value and for whom", () => {
        const coby = getCrew([null, 4566])
        expect(describeFilter(getNeed(coby, 1, "Damage Reduction: Percentage"))).toBe("special > Damage Reduction: Percentage > Percentage: 90 > All enemy damage")
        expect(describeFilter(getNeed(coby, 1, "ATK DOWN"))).toBe("special > ATK DOWN > Turns: 6")
        expect(describeFilter(getNeed(coby, 1, "Passive ATK Boost"))).toBe("captain > Passive ATK Boost > Multiplier: 4.5 > Cerebral")
        // From where the character has it.
        expect(describeFilter(getNeed(coby, 1, "Increase Damage Taken"))).toBe("potential > Increase Damage Taken > Turns: 2")

        expect(describeFilter(getNeed(CREW, 2, "Orb Control: Change"))).toBe("special > Orb Control: Change > RCV")
        expect(describeFilter(getNeed(CREW, 2, "Orb Effect: Boost"))).toBe("special > Orb Effect: Boost > Multiplier: 2.25 > Universal")
        const territory = addUnit("Applies Territory: [STR] to the field for 2 turns.")
        expect(describeFilter(getNeed(getCrew([other, null, territory]), 2, "Territory"))).toBe("special > Territory > Turns: 2 > STR")
        const completely = addUnit("Reduces Bind duration completely.")
        expect(describeFilter(getNeed(getCrew([other, null, completely]), 2, "Bind"))).toBe("special > Bind > Turns: 99 > Whole crew")
    })

    test("the same filter for supports", () => {
        expect(describeFilter(getNeed(CREW, 2, "Increased Defense"), "support")).toBe("support > Increased Defense > Turns: 3")
        expect(describeFilter(getNeed(CREW, 0, "Passive ATK Boost"), "support")).toBe(null)
        // Replacing the character can also replace what the support did.
        const support = addUnit("Deals damage.", { support: "Once per adventure, when an enemy inflicts you with Bind, reduces Bind duration by 5 turns." })
        const bind = getNeed(getCrew([other, null, other], [null, null, support]), 2, "Bind")
        expect(describeFilter(bind)).toBe("special > Bind > Turns: 5 > Whole crew")
    })

    test("compares with the crew before all replacements", () => {
        const both = addUnit("Boosts Orb Effects of all characters by 2x for 1 turn, and reduces Bind duration by 5 turns.")
        const orb = addUnit("Boosts Orb Effects of all characters by 1.5x for 1 turn.")
        const support = addUnit("Deals damage.", { support: "Once per adventure, when an enemy inflicts you with Bind, reduces Bind duration by 5 turns." })
        const goal = getCrew([other, null, both, other]), crew = getCrew([other, null, orb, other])

        expect(getNeed(crew, 2, "Orb Effect: Boost", goal)).toMatchObject({ full: 2, now: 1.5 })
        expect(getNeed(crew, 2, "Bind", goal)).toMatchObject({ full: 5, now: 0 })
        expect(getNeed(getCrew(crew.slots, [null, null, support]), 2, "Bind", goal)).toMatchObject({ now: 5 })
        // Somebody else can bring what the first replacement does not have.
        expect(getLost(crew, 3, goal)).toEqual(["Orb Effect: Boost", "Bind"])
    })

    test("a boost has to be for the same characters", () => {
        const boost = text => addUnit(`Boosts ATK of ${text} for 1 turn.`)
        const dex = addUnit("Deals damage.", { type: "DEX", className: "Slasher" })
        const goal = getCrew([dex, null, boost("[DEX] and Shooter characters by 4x")])
        const getNow = text => getNeed(getCrew([dex, null, boost(text)]), 2, "ATK Boost", goal).now

        expect(getNow("all characters by 4x")).toBe(4)
        expect(getNow("Slasher characters by 5x")).toBe(5)
        expect(getNow("[STR] characters by 5x")).toBe(0)
    })

    test("cooldowns add up", () => {
        const charge = turns => addUnit(`Reduces Special Cooldown of all characters by ${turns} turns.`)
        const goal = getCrew([other, null, charge(3), charge(5)])

        expect(getNeed(goal, 2, "Special Cooldown Charge")).toMatchObject({ full: 3, now: 3, isLost: true })
        expect(getNeed(getCrew([other, null, charge(2), goal.slots[3]]), 2, "Special Cooldown Charge", goal)).toMatchObject({ full: 3, now: 2 })

        // To MAX, but only the own one: the others wait longer.
        const own = addUnit("Advances Special Cooldown of this character to MAX.")
        expect(getNeed(getCrew([other, null, own]), 2, "Special Cooldown Charge", getCrew([other, null, charge(1)]))).toMatchObject({ full: 1, now: 0 })
        expect(getNeed(getCrew([other, null, null, own]), 2, "Special Cooldown Charge", getCrew([other, null, charge(1), own]))).toMatchObject({ full: 1, now: 0 })
        const max = addUnit("Advances Special Cooldown of all characters to MAX.")
        expect(getNeed(getCrew([other, null, charge(1), max]), 2, "Special Cooldown Charge").isLost).toBe(false)
    })

    test("weaker if it takes fewer orbs or hits fewer enemies", () => {
        const compare = (text, replacement, name) => getNeed(getCrew([other, null, addUnit(replacement)]), 2, name, getCrew([other, null, addUnit(text)]))
        const all = "Changes all orbs, including [BLOCK] orbs, into [RCV] orbs.", some = "Changes [TND] orbs into [RCV] orbs."

        expect(compare(all, some, "Orb Control: Change")).toMatchObject({ full: 1, now: 0.5 })
        expect(compare(all, "Changes all orbs into [RCV] orbs.", "Orb Control: Change").now).toBe(0.5)
        expect(compare(some, all, "Orb Control: Change").now).toBe(1)
        expect(compare("Deals 5,000 damage to all enemies.", "Deals 7x character's ATK in [STR] damage to one enemy.", "Damage Dealer: Instant").now).toBe(0)
    })

    test("tells if the others lose a condition", () => {
        const needs = addUnit("If your crew has 2+ [DEX] characters, boosts ATK of all characters by 3x for 1 turn.", { type: "DEX" })
        const goal = getCrew([needs, null, addUnit("Deals damage.", { type: "DEX" })])

        expect(CrewSwap.breaksConditions(goal, getCrew([needs, null, addUnit("Deals damage.", { type: "DEX" })]))).toBe(false)
        expect(CrewSwap.breaksConditions(goal, getCrew([needs, null, other]))).toBe(true)
        // Also if the same character gets another one at the same time.
        const both = addUnit("If your crew has 2+ [DEX] characters, boosts ATK of all characters by 3x for 1 turn. If your crew has 2+ [QCK] characters, boosts Orb Effects of all characters by 2x for 1 turn.", { type: "STR" })
        const dex = addUnit("Deals damage.", { type: "DEX" }), qck = addUnit("Deals damage.", { type: "QCK" })
        expect(CrewSwap.breaksConditions(getCrew([both, null, dex, dex]), getCrew([both, null, qck, qck]))).toBe(true)
    })
})

describe("Replace a support", () => {
    // What the sidebar shows with each filter of a support.
    const describeSupport = id => CrewSwap.getSupportFilters(id).map(filter => [filter.matcher,
        ...Object.keys(filter.params).map(i => window.matchers.support[filter.group][filter.matcher].submatchers[i].description)].join(" > "))

    test("the filters of the sidebar that find what it brings", () => {
        const bind = addUnit("Deals damage.", { support: "Once per adventure, when an enemy inflicts you with Bind, reduces Bind duration by 5 turns." })
        const auto = addUnit("Deals damage.", { support: "Adds 10% of this character's base HP to the supported character's base HP. <b>[AUTO+]</b> When you reach the final stage, activates supported character's Special." })

        expect(describeSupport(bind)).toEqual(["Debuff Activated supports", "Bind > Whole crew"])
        expect(describeSupport(auto)).toEqual(["Activates: Special > Final", "Passive Base HP Boost"])
        expect(CrewSwap.hasFilter(auto, CrewSwap.getSupportFilters(bind)[1])).toBe(false)
        expect(CrewSwap.hasFilter(auto, CrewSwap.getSupportFilters(auto)[0])).toBe(true)
    })

    test("what sets it off counts too", () => {
        const perfect = addUnit("Deals damage.", { support: "When the supported character hits a PERFECT, reduces enemies' Threshold Damage Reduction duration by 1 turn." })
        const special = addUnit("Deals damage.", { support: "Once per adventure, when the supported character uses their special, reduces enemies' Threshold Damage Reduction duration by 1 turn." })

        expect(describeSupport(perfect)).toEqual(["Tap Timing Activated supports", "Threshold Damage Reduction"])
        expect(CrewSwap.getSupportFilters(perfect).map(filter => CrewSwap.hasFilter(special, filter))).toEqual([false, true])
    })
})
