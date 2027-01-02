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

const { DebuffCheck } = window

let nextId = 90000
const addUnit = (special, support) => {
    const id = nextId++
    window.units[id] = { name: "Unit " + id, type: "STR", class: ["Fighter"] }
    window.tags[id] = []
    window.families[id] = ["Unit " + id]
    window.details[id] = { special, support: support && [{ Characters: "All characters", description: [support] }] }
    return id
}
const BIND = addUnit("Reduces Bind duration by 5 turns, and boosts ATK of all characters by 2x for 1 turn.")
const BIND_DESPAIR = addUnit("Reduces Bind and Despair duration by 5 turns.")

// "90000 special 5"
const getHelpers = (name, crew, supports = []) => DebuffCheck.getHelpers(name, crew, supports).map(({ id, source, turns }) => `${id} ${source} ${turns}`)

describe("Debuff check", () => {
    test("reads the turns that a text removes", () => {
        const getTurns = (text, name, source = "special") => DebuffCheck.getTurns(text, name, source)

        expect(getTurns("Reduces enemies' Percent Damage Reduction and Threshold Damage Reduction duration by 5 turns", "Threshold Damage Reduction")).toBe(5)
        expect(getTurns("Reduces Bind duration completely.", "Bind")).toBe(Infinity)
        expect(getTurns("Reduces Special Bind duration by 7 turns.", "Bind")).toBe(0)
        expect(getTurns("Reduces Despair duration by 3 turns and boosts ATK by 2x.", "Despair")).toBe(3)
        // The others still have it.
        expect(getTurns("Reduces Special Bind duration by 7 turns on this character.", "Special Bind")).toBe(0)
        expect(getTurns("Reduces Bind duration completely for one character.", "Bind")).toBe(0)
        // Each source has its own filters, there is none for this one.
        expect(getTurns("Makes crew immune to Blow Away, and reduces Special Bind duration by 10 turns.", "Blow Away", "captain")).toBe(0)
        expect(getTurns("Reduce Ship Bind duration by 5 turns", "Ship Bind", "potential")).toBe(5)
        expect(getTurns("Reduces Bind duration by 5 turns, and reduces Slot Bind duration by 5 turns on this character.", "Bind")).toBe(5)
    })

    test("lists everybody who can remove a debuff", () => {
        expect(getHelpers("Bind", [BIND, null, BIND_DESPAIR])).toEqual([`${BIND} special 5`, `${BIND_DESPAIR} special 5`])
        expect(getHelpers("Despair", [BIND, null, BIND_DESPAIR])).toEqual([`${BIND_DESPAIR} special 5`])
        expect(getHelpers("Burn", [BIND, null, BIND_DESPAIR])).toEqual([])
        expect(getHelpers("Bind", Array(6).fill(null))).toEqual([])
    })

    test("reads all abilities that work in the slot", () => {
        const unit = addUnit("Deals damage.")
        Object.assign(window.details[unit], {
            captain: "Boosts ATK of all characters by 2x, and reduces Bind duration by 2 turns. If your crew has 3 [STR] characters, reduces Despair duration by 4 turns.",
            sailor: { base: "Reduces Paralysis duration by 1 turn.", level1: "Reduces Burn duration by 2 turns." },
            potential: [{ Name: "Reduce No Healing duration", description: ["Reduces No Healing duration by 3 turns", "Reduces No Healing duration by 5 turns"] }]
        })

        // Captain abilities need the place of a captain, sailor abilities one of the others.
        expect(getHelpers("Bind", [unit, unit, unit])).toEqual([`${unit} captain 2`, `${unit} captain 2`])
        expect(getHelpers("Burn", [unit, unit, unit])).toEqual([`${unit} sailor 2`])
        expect(getHelpers("No Healing", [null, null, unit])).toEqual([`${unit} potential 5`])
        // What the crew cannot activate does not count.
        expect(getHelpers("Despair", [unit])).toEqual([])
        expect(getHelpers("Despair", [unit, BIND, BIND])).toEqual([`${unit} captain 4`])
    })

    test("supports only help with their support ability", () => {
        const support = addUnit("Reduces Burn duration by 5 turns.", "Once per adventure, when an enemy inflicts you with Bind, reduces Bind duration by 3 turns.")

        expect(getHelpers("Bind", [BIND], [support])).toEqual([`${BIND} special 5`, `${support} support 3`])
        expect(getHelpers("Burn", [BIND], [support])).toEqual([])
        expect(getHelpers("Bind", [null, BIND], [support])).toEqual([`${BIND} special 5`])
    })

    test("finds specials that remove as many as possible at once", () => {
        const { countRemoved, getSearches } = DebuffCheck
        // Nothing real removes all of these.
        const many = ["Bind", "Despair", "Burn", "Barrier", "Slot Bind", "Increased Defense", "Resilience", "ATK DOWN", "Paralysis"]

        expect(countRemoved(BIND_DESPAIR, ["Bind", "Despair", "Burn"])).toBe(2)
        expect(countRemoved(BIND, ["Bind", "Despair", "Burn"])).toBe(1)
        expect(getSearches(["Bind"])).toEqual([])
        const before = getSearches(many)
        expect(before).toHaveLength(3)
        expect(before[0].min).toBeLessThan(many.length)
        const id = addUnit(many.map(name => `Reduces ${/Barrier|Defense|Resilience/.test(name) ? "enemies' " : ""}${name} duration by 1 turn.`).join(" "))
        expect(getSearches(many)[0]).toEqual({ names: many, min: countRemoved(id, many) })
        // One more sentence "on this character" does not help the crew.
        expect(countRemoved(addUnit("Reduces Bind duration by 5 turns on this character. Reduces Burn duration by 5 turns."), ["Bind", "Burn"])).toBe(1)
        // Of a VS unit, the better character counts.
        expect(countRemoved(4529, ["Bind", "Threshold Damage Reduction"])).toBe(2)
    })

    test("real characters", () => {
        // The crew and the debuffs of https://www.youtube.com/watch?v=sboJ8A3bX3I
        const crew = [4571, 4691, 4606, 4612, 4614, "4529-1"]
        const who = name => DebuffCheck.getHelpers(name, crew, []).map(helper => helper.id)

        expect(who("Special Bind")).toContain(4571)
        expect(who("Bind")).toContain("4529-1")
        expect(who("Chain Coefficient Reduction")).toEqual([])
        expect(getHelpers("Special Use Limit", [null, 3553])).toEqual(["3553 potential 3"])
    })

    test("every debuff has an icon and can be searched", () => {
        DebuffCheck.getDebuffs().forEach(({ debuffs }) => {
            expect(debuffs.length).toBeGreaterThan(5)
            debuffs.forEach(({ name, group, icon }) => {
                expect(icon).toBeTruthy()
                expect(window.matchers.special[group][name]).toBeTruthy()
            })
        })
    })
})
