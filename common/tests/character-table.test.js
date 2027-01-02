import { DButils } from "./DBLoader"
import "../../characters/js/utils"
import "../data/availableClasses"
import "../data/availableTags"
import "../data/filterOptions"
import "../data/matchers"
import "../data/tags"

// `CharUtils.checkMatcher` assigns `match` without declaring it, which throws in strict mode.
globalThis.match = null

describe('Utils.splitUnitName', () => {
    it.each([
        ["Monkey D. Luffy", "Monkey D. Luffy", ""],
        ["Monkey D. Luffy - Kung Fu Training", "Monkey D. Luffy", "Kung Fu Training"],
        ["Sergeant Helmeppo: Extra", "Sergeant Helmeppo", "Extra"],
        ["Coby: Extra - Navy Petty Officer", "Coby", "Extra - Navy Petty Officer"],
        ["Portgas D. Ace - Age of Pirates: High Seas' Pirate", "Portgas D. Ace", "Age of Pirates: High Seas' Pirate"],
        ["Flame-Flame Fruit", "Flame-Flame Fruit", ""],
    ])('splits "%s"', (name, main, subtitle) => {
        expect(DButils.splitUnitName(name)).toEqual([main, subtitle])
    })
})

describe('CharUtils.isExSuper', () => {
    // As listed in the character introductions on optc-ww.channel.or.jp.
    it.each([
        [4491, "a type and a class"], [4631, "two types"], [4629, "two classes"], [4506, "two types"],
    ])('finds %i with %s', id => {
        expect(CharUtils.isExSuper(id)).toBe(true)
    })

    it.each([
        [4493, "one type"], [4268, "one of two types"], [4469, "a VS Special"], [1, "no Super Special"],
    ])('leaves out %i with %s', id => {
        expect(CharUtils.isExSuper(id)).toBe(false)
    })
})

describe('Tags in the name column', () => {
    it('merges the tags of both characters of a dual unit', () => {
        expect(DButils.getUnitTags(4521)).toEqual(["Former / Navy", "Navy Vice Admiral", "Egghead Arc", "SWORD"])
    })

    it('handles single characters with and without tags', () => {
        expect(DButils.getUnitTags(2964)).toEqual(window.tags[2964])
        expect(DButils.getUnitTags(1)).toEqual([])
    })

    it('has a color for every tag in use', () => {
        const tags = new Set(Object.keys(window.tags).flatMap(DButils.getUnitTags))

        expect([...tags].filter(tag => !/^tag-category-[1-4]$/.test(DButils.getTagClass(tag)))).toEqual([])
    })
})

describe('Icons of the ability columns', () => {
    const names = (id, target) => DButils.getAbilityEffects(id, target).flatMap(effect => effect.names)

    it('reads the boosted types and classes of both dual characters', () => {
        expect(DButils.getCaptainBoosts(4631)).toEqual(["DEX", "INT", "Slasher", "Striker"])
    })

    it('reads the boosted classes of both VS characters', () => {
        expect(DButils.getCaptainBoosts(3253)).toEqual(["Shooter", "Free Spirit", "Powerhouse", "Driven"])
    })

    it('sums up a boost for all characters', () => {
        expect(DButils.getCaptainBoosts(5014)).toEqual(["Universal"])
    })

    it('finds the effects of a special, one entry per icon', () => {
        const icons = DButils.getAbilityEffects(5014, "special").map(effect => effect.icon)

        expect(new Set(icons).size).toBe(icons.length)
        expect(names(5014, "special")).toEqual([
            "Damage: Damage Dealer: Instant",
            "Boost Damage and Stats: ATK Boost",
            "Survivability: Damage Reduction: Threshold",
            "Slot Change: Orb Control: Change",
            "Beneficial Team Effects: PERFECT Assist",
        ])
    })

    it('shows each poison applied by a special, including different stages and targets', () => {
        const poisons = id => DButils.getAbilityEffects(id, "special")
            .filter(effect => effect.names.some(name => /^Apply Enemy Effects: .*?(Poison|Toxic)$/.test(name)))
            .map(effect => effect.icon)
        expect(poisons(1374)).toEqual(["effect-poison", "effect-toxic"])
        expect(poisons(3460)).toEqual(["effect-poison", "effect-strong-poison"])
        expect(poisons(4548)).toEqual(["effect-strong-poison"])
    })

    it('leaves out a general effect next to its exact kind', () => {
        expect(names(1972, "special")).toContain("Boost Damage and Stats: Status ATK Boost: Defense Reduction")
        expect(names(1972, "special")).not.toContain("Boost Damage and Stats: Status ATK Boost")
    })

    // `CharUtils.generateSearchParameters` leaves the chosen options in `window.matchers`.
    it('ignores options left over from a search', () => {
        const before = names(3253, "captain")
        const { submatchers } = window.matchers.captain["Boost Damage and Stats"]["Passive ATK Boost"]
        const index = submatchers.findIndex(submatcher => submatcher.description === "Cerebral")
        const original = submatchers[index]
        submatchers[index] = { ...original, param: true }
        const after = names(3253, "captain")
        const boosts = DButils.getCaptainBoosts(3253)
        submatchers[index] = original

        expect(after).toEqual(before)
        expect(boosts).toContain("Shooter")
    })
})
