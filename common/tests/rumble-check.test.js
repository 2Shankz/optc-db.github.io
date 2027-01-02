// Not ./DBLoader: it extends Array.prototype, which `Utils.parseUnits` trips over.
import "../data/units"
import "../data/cooldowns"
import "../data/details"
import "../data/evolutions"
import "../data/families"
import "../data/flags"
import "../data/filterOptions"
import "../data/matchers"
import "../data/rumble"
import "../data/tags"
import "../data/availableClasses"
import "../data/availableTags"
import "../js/utils"
import "../js/unitVariants"
import "../../characters/js/utils"

const app = { run: () => app, directive: () => app }
window.angular = globalThis.angular = { module: () => app }
globalThis.Utils = window.Utils
window.UnitVariants.augment()
window.Utils.parseUnits()
globalThis.CharUtils = window.CharUtils
window.CharUtils.rumbleLoaded = true
require("../../characters/js/crew-check")
globalThis.CrewCheck = window.CrewCheck
require("../../characters/js/rumble-check")
const { RumbleCheck } = window


const addUnit = (id, { ability = [], special = [], superSpecial, cost = 55, style = "ATK", ...unit }) => {
    window.units[id] = { name: "Unit " + id, type: "STR", class: ["Fighter"], ...unit }
    window.tags[id] = unit.tags || []
    window.families[id] = unit.families || ["Unit " + id]
    // Every text has a weaker level before it.
    window.rumble[id] = {
        festCost: cost, festStats: { style },
        festAbility: { base: [["Applies Lv. 1 ATK up buff to self."], ability] },
        festSpecial: { base: { cooldown: 20, descriptions: [["Applies Lv. 1 ATK up buff to self."], special] } },
        festSuperSpecial: superSpecial && { base: { condition: "When HP is below 50%", description: superSpecial } }
    }
    return id
}
const GIVER = addUnit(80001, {
    ability: ["Applies Lv. 5 ATK and HP up buff to [DEX], Slasher and [Navy] crew members.", "Inflicts Lv. 2 DEF down debuff to self."],
    special: ["Applies Lv. 4 ATK up buff to all crew members, excluding self, for 20 seconds."]
})
const DEX = addUnit(80002, { type: "DEX", ability: ["When there is 2 or more [DEX] or Slasher crew members, applies Lv. 3 ATK up buff to self."] })
const SLASHER = addUnit(80003, { class: ["Slasher"], ability: ["The first 3 times this character takes damage, applies Lv. 2 ATK up buff to self."] })
const FIGHTER = addUnit(80004, {})

const getCell = (crew, stat, slot, enemies = []) => RumbleCheck.getBoosts(crew, enemies).totals.find(({ name }) => name === stat)?.cells.find(cell => cell.slot === slot)

describe("Rumble check", () => {
    test("does not call a super special like the Super effect of PvE, which has another icon", () => {
        const id = addUnit(80050, { superSpecial: ["Applies Lv. 3 ATK up buff to self."] })
        expect(RumbleCheck.getEffects(id).map(({ section }) => section)).toContain("Super Special")
    })

    test("adds up all levels that a character gets, down counts against up", () => {
        expect(getCell([GIVER, DEX, SLASHER], "ATK", 1)).toMatchObject({ level: 8, up: 4 })
        expect(getCell([GIVER, GIVER, DEX, SLASHER], "ATK", 2)).toMatchObject({ level: 13, up: 8 })
        expect(getCell([GIVER], "DEF", 0)).toMatchObject({ level: -2, up: 0 })
        expect(getCell([GIVER, FIGHTER], "ATK", 0)).toMatchObject({ level: 0, parts: [] })
    })

    test("counts only what the crew meets and keeps the moments of a fight apart", () => {
        expect(getCell([GIVER, DEX], "ATK", 1)).toMatchObject({ level: 5, up: 4 })
        expect(getCell([GIVER, SLASHER], "ATK", 1)).toMatchObject({ level: 5, up: 10 })
    })

    test("leaves out the abilities of subs, but tells what they get", () => {
        const crew = [DEX, null, null, null, null, GIVER, SLASHER]

        expect(getCell(crew, "ATK", 0)).toMatchObject({ level: 3, up: 0 })
        expect(getCell(crew, "DEF", 5)).toMatchObject({ level: -2 })
        expect(getCell([GIVER, null, null, null, null, SLASHER], "ATK", 5)).toMatchObject({ level: 5, up: 10 })
    })

    test("enemies take levels away, from the field and from those that they name", () => {
        const enemy = addUnit(80020, { class: ["Shooter"], ability: [
            "Inflicts Lv. 3 ATK down debuff to [DEX] and Slasher enemies.",
            "When there is 2 or more Slasher enemies, inflicts Lv. 1 DEF down debuff to all enemies.",
            "Inflicts Lv. 9 SPD down debuff to 1 enemy with the highest ATK."
        ], special: ["Inflicts Lv. 6 ATK down debuff to all enemies in a large, radial range for 10 seconds."] })

        expect(getCell([GIVER, DEX], "ATK", 1, [enemy])).toMatchObject({ level: 2, up: 4, down: -6 })
        expect(getCell([GIVER, FIGHTER], "ATK", 1, [enemy])).toMatchObject({ level: 0, up: 4, down: -6 })
        // On the bench it does nothing.
        expect(getCell([GIVER, DEX], "ATK", 1, [null, null, null, null, null, enemy])).toMatchObject({ level: 5, down: 0 })
        expect(getCell([DEX, SLASHER], "DEF", 0, [enemy])).toBe(undefined)
        expect(getCell([SLASHER, addUnit(80021, { class: ["Slasher"] })], "DEF", 0, [enemy])).toMatchObject({ level: -1 })
        // Nobody knows which one it hits.
        expect(getCell([DEX, SLASHER], "SPD", 0, [enemy])).toBe(undefined)
        const getMember = enemies => RumbleCheck.getBoosts([enemy], enemies).members[0]
        expect(getMember([])).toBe(undefined)
        expect(getMember([FIGHTER, DEX]).boosts[0]).toMatchObject({ onEnemies: true, reached: [1], level: -3 })
    })

    test("compares the averages of those on the field", () => {
        const enemy = addUnit(80030, { ability: ["Inflicts Lv. 4 ATK down debuff to all enemies.", "Applies Lv. 6 ATK up buff to self."] })
        const [atk] = RumbleCheck.compare([GIVER, DEX, SLASHER, null, null, FIGHTER], [enemy, FIGHTER])

        // 0, 8 and 5 from the own team, minus 4. The sub does not count.
        expect(atk).toMatchObject({ name: "ATK", crew: { level: 0, gain: 4, lose: -4, up: 5, down: 0 }, enemy: { level: 3, gain: 3, lose: 0 } })
        expect(RumbleCheck.compare([FIGHTER], [FIGHTER])).toEqual([])
    })

    test("takes the super special instead of the special, not both", () => {
        const unit = addUnit(80005, { special: ["Applies Lv. 4 ATK up buff to self for 9 seconds."], superSpecial: ["Applies Lv. 10 ATK up buff to self for 9 seconds."] })
        const cell = getCell([unit], "ATK", 0)

        expect(cell).toMatchObject({ level: 0, up: 10 })
        expect(cell.parts.length).toBe(1)
    })

    test("knows who a boost is for", () => {
        let next = 80100
        const reaches = (target, unit) => {
            const giver = addUnit(next++, { ability: [`Applies Lv. 1 ATK up buff to ${target}.`] })
            return RumbleCheck.getBoosts([giver, unit], []).members[0].boosts[0].reached.includes(1)
        }
        const navy = addUnit(80007, { class: ["Cerebral"], tags: ["Former / Navy"], style: "DBF" })
        window.units["80008-1"] = window.units["80008-2"] = { type: "DEX", class: ["Fighter"] }
        const dual = addUnit(80008, { type: null })

        expect(reaches("[Navy] and Nami crew members", navy)).toBe(true)
        expect(reaches("Cerebral/Free Spirit [Navy] crew members", navy)).toBe(true)
        expect(reaches("Slasher [Navy] crew members", navy)).toBe(false)
        expect(reaches("DBF-Style crew members", navy)).toBe(true)
        expect(reaches("[DEX] crew members", DEX)).toBe(true)
        expect(reaches("[DEX] crew members", dual)).toBe(false)
    })

    test("checks the conditions about the crew", () => {
        const check = (crew, enemies = []) => window.CrewCheck.check(crew, [], RumbleCheck.getRules(enemies)).find(({ id }) => id === DEX).conditions

        expect(check([DEX, GIVER])).toMatchObject([{ status: "missing", groups: [{ have: 1, count: 2 }] }])
        expect(check([DEX, null, null, null, null, SLASHER])).toMatchObject([{ status: "met" }])
    })

    test("checks the conditions about the enemies as soon as there are some", () => {
        const id = addUnit(80022, { ability: ["When there is 2 or more Slasher enemies, applies Lv. 3 ATK up buff to self."] })
        const check = enemies => window.CrewCheck.check([id], [], RumbleCheck.getRules(enemies))[0].conditions.map(({ status }) => status)

        expect(check([])).toEqual([])
        expect(check([SLASHER, FIGHTER])).toEqual(["inactive"])
        expect(check([SLASHER, SLASHER])).toEqual(["met"])
        expect(getCell([id], "ATK", 0)).toMatchObject({ level: 0, up: 3 })
        expect(getCell([id], "ATK", 0, [SLASHER, SLASHER])).toMatchObject({ level: 3, up: 0 })
        expect(getCell([id], "ATK", 0, [SLASHER, FIGHTER])).toBe(undefined)
    })

    test("only the chosen character of a VS unit fights", () => {
        const [first, second] = ["4529-1", "4529-2"].map(id => JSON.stringify(RumbleCheck.getEffects(id).map(({ text }) => text)))

        expect(first).not.toBe(second)
        expect(window.CharUtils.getRumble("4529-2")).toBe(window.rumble[4529].character2)
        expect(window.CharUtils.getRumble(4529)).toBe(window.rumble[4529].character1)
        expect(RumbleCheck.getCost(["4529-2"])).toBe(55)
        // The game takes both names for this rule.
        expect(RumbleCheck.getRepeated(["4529-2", addUnit(80012, { families: ["Roronoa Zoro"] })])).toEqual(["Roronoa Zoro"])
    })

    test("finds a character that is there twice and the cost", () => {
        const luffies = [80010, 80011].map(id => addUnit(id, { families: ["Luffy"], cost: 30 }))

        expect(RumbleCheck.getRepeated([...luffies, FIGHTER, null])).toEqual(["Luffy"])
        expect(RumbleCheck.getCost([...luffies, FIGHTER, null])).toBe(115)
        expect([RumbleCheck.getValue("ATK", 12), RumbleCheck.getValue("Guard", -2), RumbleCheck.getValue("Shield", 3)]).toEqual(["+900", "-10%", ""])
    })

    test("reads all stat changes in the data", () => {
        const unread = []
        for (const id of Object.keys(window.rumble).filter(id => id < 80000)) {
            const { character1, ...unit } = window.rumble[id]
            const { festAbility, festSpecial } = character1 || unit
            const abilities = [festAbility, festSpecial].map(ability => ability && (ability.llbbase || ability.base))
            const texts = abilities.flatMap(ability => ability ? (ability.descriptions || ability).at(-1) : [])
            const stats = texts.filter(text => /Lv\. [\d.]+ .+ (up buff|down debuff) to /i.test(text))
            const read = RumbleCheck.getEffects(+id).filter(({ section }) => section !== "Super Special").map(({ text }) => text)
            unread.push(...stats.filter(text => !read.includes(text)))
        }
        expect(unread).toEqual([])
    })
})
