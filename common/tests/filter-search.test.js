import { DButils } from "./DBLoader"
import "../../characters/js/utils"
import "../data/availableClasses"
import "../data/availableTags"
import "../data/filterOptions"
import "../data/matchers"
import "../data/rumble"
import "../data/tags"

window.Utils = globalThis.Utils = DButils
window.Fuse = require("../libs/js/fuse.min.js")
// The file also registers itself in the page, which is not part of these tests.
window.angular = globalThis.angular = { module: () => ({ run() {} }) }
require("../../characters/js/filter-search")

const { FilterSearch } = window
const index = FilterSearch.buildIndex()
const search = query => FilterSearch.search(index, query).flat().map(entry => entry.area + ": " + entry.name)

// Same shape as `clearFilters` builds for `$rootScope.filters`.
const buildFilters = () => {
    const filters = { custom: {} }
    for (const [target, groups] of Object.entries(window.matchers)) {
        filters.custom[target] = {}
        for (const [group, matchers] of Object.entries(groups)) {
            filters.custom[target][group] = { matchers: {} }
            for (const [name, matcher] of Object.entries(matchers))
                filters.custom[target][group].matchers[name] = {
                    enabled: false,
                    submatchers: matcher.submatchers && matcher.submatchers.map(() => ({}))
                }
        }
    }
    window.CharUtils.resetFilters(filters)
    return filters
}

describe("FilterSearch.search", () => {
    it.each(["boost free spirit", "free spirit boost", "bost free spirt"])("finds the ATK boosts for %p", query => {
        expect(search(query)).toEqual(expect.arrayContaining([
            "Captain: ATK Boost > Free Spirit",
            "Captain: Passive ATK Boost > Free Spirit",
            "Special: ATK Boost > Free Spirit"
        ]))
    })

    it("puts Captain and Special before the other abilities", () => {
        expect(search("reduce bind").slice(0, 2)).toEqual(["Captain: Bind", "Special: Bind"])
    })

    it("puts the unit filters first", () => {
        expect(search("free spirit")[0]).toBe("Class: Free Spirit")
        expect(search("dual")[0]).toBe("Character: Dual Units")
        expect(search("6+")).toEqual(["Stars: 6+"])
        expect(search("straw hat")[0]).toBe("Tag: Straw Hat Pirates")
    })

    it("understands everyday words", () => {
        expect(search("heal")[0]).toBe("Captain: Healer")
        expect(search("cd")[0]).toBe("Captain: Special Cooldown Charge")
    })

    it("needs a match for every word", () => {
        expect(search("boost xyzzy")).toEqual([])
        expect(search("qwrtz")).toEqual([])
    })

    it("leaves operators to the table search and keeps them in the box", () => {
        expect(search("supports:4571 threshold")).toEqual(search("threshold"))
        expect(search("threshold")).not.toEqual([])
        expect(FilterSearch.keepOperators("supports:4571 threshold cost>20")).toBe("supports:4571 cost>20")
    })

    it.each(["type:str", "cost>20", "type:str 1234", "1234", "", "constructor", "x".repeat(40)])("suggests nothing for %p", query => {
        expect(search(query)).toEqual([])
    })

    it("does not take a character name for a typo", () => {
        expect(search("kuma")).toEqual([])
    })

    it("never suggests more than 8 filters", () => {
        expect(FilterSearch.search(index, "boost")).toHaveLength(8)
    })

    it("lists a filter once, with all abilities that have it", () => {
        const boost = FilterSearch.search(index, "orb").find(entries => entries[0].name === "Orb Effect: Boost")
        expect(boost.map(entry => entry.area)).toEqual(["Captain", "Special", "Super/VS Special", "Swap", "Support"])
        expect(FilterSearch.search(index, "orb boost special")[0].map(entry => entry.area)).toEqual(["Special", "Super/VS Special"])
    })
})

describe("FilterSearch.buildIndex", () => {
    it("only has entries that point to an existing filter", () => {
        const filters = buildFilters()
        const broken = index.entries.filter(entry => {
            if (entry.field) return !(entry.field in filters)
            const state = filters.custom[entry.target]?.[entry.group]?.matchers[entry.matcher]
            return !state || (entry.option !== undefined && !state.submatchers[entry.option])
        })
        expect(broken).toEqual([])
    })

    it("covers every matcher, except the rumble cost that has a slider", () => {
        const targets = new Set(index.entries.map(entry => entry.target))
        expect(Object.keys(window.matchers).filter(target => !targets.has(target))).toEqual(["rumbleCost"])
    })

    it("has an icon for every ability filter", () => {
        expect(index.entries.filter(entry => entry.group && entry.group !== "Uncategorized" && !entry.icon)).toEqual([])
    })

    it("has different texts for different filters", () => {
        const texts = index.entries.map(entry => [entry.area, entry.group, entry.name].join("|"))
        expect(texts.filter((text, i) => texts.indexOf(text) !== i)).toEqual([])
    })
})

describe("FilterSearch.apply", () => {
    const entry = FilterSearch.search(index, "captain atk boost free spirit")[0][0]
    const getState = filters => filters.custom[entry.target][entry.group].matchers[entry.matcher]
    const enabledOptions = state => state.submatchers.flatMap((submatcher, i) =>
        submatcher.param ? window.matchers[entry.target][entry.group][entry.matcher].submatchers[i].description : [])

    it("drops old options of a filter that was off", () => {
        const filters = buildFilters()
        getState(filters).submatchers.forEach(submatcher => { submatcher.param = true })

        FilterSearch.apply(filters, entry)

        expect(getState(filters)).toMatchObject({ enabled: true, submatchersOpen: true })
        expect(enabledOptions(getState(filters))).toEqual(["Free Spirit"])
    })

    it("adds an option to a filter that is on", () => {
        const filters = buildFilters()
        FilterSearch.apply(filters, entry)
        FilterSearch.apply(filters, FilterSearch.search(index, "captain atk boost striker")[0][0])

        expect(enabledOptions(getState(filters)).sort()).toEqual(["Free Spirit", "Striker"])
    })

    it("turns off the other options of a radio group", () => {
        const filters = buildFilters()
        const [target, group, matcher] = ["special", "Damage", "Damage Dealer: Instant"]
        const options = window.matchers[target][group][matcher].submatchers
        const getOption = name => options.findIndex(option => option.description === name)
        const apply = name => FilterSearch.apply(filters, { target, group, matcher, option: getOption(name) })
        apply("One enemy")
        apply("All enemies")

        const { submatchers } = filters.custom[target][group].matchers[matcher]
        expect(submatchers[getOption("One enemy")].param).toBe(false)
        expect(submatchers[getOption("All enemies")].param).toBe(true)
    })

    it("sets params by their index", () => {
        const filters = buildFilters()
        FilterSearch.apply(filters, { target: "special", group: "Reduce Status Effects", matcher: "ATK DOWN", params: { 0: "6" } })
        expect(filters.custom.special["Reduce Status Effects"].matchers["ATK DOWN"]).toMatchObject({ enabled: true, submatchers: [{ param: "6" }] })
    })

    it("sets the multiplier", () => {
        const filters = buildFilters()
        FilterSearch.apply(filters, { ...entry, option: undefined, multiplier: ">=8" })

        const { submatchers } = window.matchers[entry.target][entry.group][entry.matcher]
        expect(getState(filters).submatchers.map((submatcher, i) => submatcher.param && submatchers[i].description + submatcher.param).filter(Boolean))
            .toEqual(["Multiplier:>=8"])
    })

    it("turns on unit filters once", () => {
        const filters = buildFilters()
        for (const query of ["dual", "free spirit", "free spirit", "6+", "straw hat"])
            FilterSearch.apply(filters, FilterSearch.search(index, query)[0][0])

        expect(filters).toMatchObject({ dualUnits: true, classes: ["Free Spirit"], stars: ["6+"] })
        // The sidebar compares tags by identity.
        expect(window.availableTags).toContain(filters.tags[0])
    })
})

describe("CharUtils.getSortOptions", () => {
    it("offers both directions of every column that is worth sorting", () => {
        const columns = ["ID", "Name", "Type", "Class", "Cost", "HP", "CL"].map(title => ({ title }))

        expect(window.CharUtils.getSortOptions(columns).map(o => [o.label, o.field, o.dir].join(" | "))).toEqual([
            "Newest first | col0 | desc",
            "Oldest first | col0 | asc",
            "Name | col1 | asc",
            "Highest Cost | col4 | desc",
            "Lowest Cost | col4 | asc",
            "Highest HP | col5 | desc",
            "Lowest HP | col5 | asc",
            "Highest Rumble Cost | rumbleCost | desc",
            "Lowest Rumble Cost | rumbleCost | asc",
            "Highest Rumble SPD | spd | desc",
            "Lowest Rumble SPD | spd | asc",
            "Highest Rumble DEF | def | desc",
            "Lowest Rumble DEF | def | asc",
        ])
        expect(window.CharUtils.getSortOptions(columns).filter(o => !o.icon)).toEqual([])
    })
})

describe("CharUtils.groupByLetter", () => {
    it("sorts by name and keeps every item", () => {
        const groups = window.CharUtils.groupByLetter([{ name: "CP9" }, { name: "bandits" }, { name: "Child" }, { name: "Baratie" }])
        expect(groups.map(group => group.letter + ": " + group.items.map(item => item.name).join())).toEqual(["B: bandits,Baratie", "C: Child,CP9"])
        expect(window.CharUtils.groupByLetter(window.availableTags).flatMap(group => group.items)).toHaveLength(window.availableTags.length)
    })
})

describe("CharUtils.groupByColor", () => {
    const groups = window.CharUtils.groupByColor(window.availableTags)
    const names = groups.flatMap(group => group.items).map(tag => tag.name)

    it("keeps every tag and starts like the game", () => {
        expect(groups.map(group => group.category)).toEqual([1, 2, 3, 4])
        expect([...names].sort()).toEqual(window.availableTags.map(tag => tag.name).sort())
        expect(names.slice(0, 3)).toEqual(["Straw Hat Pirates", "Rocks Pirates", "Alvida Pirates"])
        expect(window.tagOrder.filter(name => !names.includes(name))).toEqual([])
    })

    it("has the tags in the same order as every unit", () => {
        const lists = Object.values(window.tags).flatMap(tags => Array.isArray(tags?.[0]) ? tags : [tags || []])
        const isSorted = tags => tags.every((tag, i) => !i || names.indexOf(tags[i - 1]) <= names.indexOf(tag))
        expect(lists.filter(tags => !isSorted(tags))).toEqual([])
    })
})

describe("CharUtils.getRumbleStats", () => {
    it("reads the stats, for VS units those of the first character", () => {
        const { festStats, festCost } = window.rumble[3253].character1

        expect(window.CharUtils.getRumbleStats(3253)).toEqual({ style: festStats.style, rumbleCost: festCost, spd: festStats.spd, def: festStats.def })
        expect(window.CharUtils.getRumbleStats(4692)).toMatchObject({ rumbleCost: 30, spd: 100, def: 50 })
    })

    it("is empty without rumble data", () => {
        expect(window.CharUtils.getRumbleStats(-1)).toEqual({})
    })
})

describe("CharUtils.usesRumble", () => {
    const defaults = { custom: [], rumbleCost: [1, 99] }

    it.each([
        ["a style", { styleDEF: true }],
        ["a cost", { rumbleCost: [1, 55] }],
        ...["rumbleAbility", "rumbleSpecial", "rumbleResistance", "gpAbility", "gpSpecial"].map(target => [target, { custom: [{ target }] }]),
    ])("is true for %s", (name, filters) => {
        expect(window.CharUtils.usesRumble({ ...defaults, ...filters })).toBe(true)
    })

    it("is false for everything else", () => {
        expect(window.CharUtils.usesRumble(null)).toBe(false)
        expect(window.CharUtils.usesRumble({ ...defaults, styleATK: false, custom: [{ target: "special" }] })).toBe(false)
    })
})

describe("CharUtils.readsDetails", () => {
    it("tells whether a result depends on the ability texts and leaves them as they are", () => {
        const { details, CharUtils } = window

        expect(CharUtils.readsDetails(() => window.units[1].name)).toBe(false)
        expect(CharUtils.readsDetails(() => CharUtils.isExSuper(4694))).toBe(true)
        expect(() => CharUtils.readsDetails(() => { throw new Error("broken filter") })).toThrow("broken filter")
        expect(CharUtils.readsDetails(() => window.details[0].special)).toBe(true)
        expect(window.details).toBe(details)
        // The data file assigns it.
        window.details = {}
        expect(window.details).toEqual({})
        window.details = details
    })
})

it("marks background ability loading until the worker finishes or fails", async () => {
    globalThis.noty = jest.fn()
    globalThis.Worker = jest.fn(() => ({ terminate: jest.fn() }))
    const parse = jest.spyOn(window.Utils, "parseUnits").mockImplementation(() => {})
    const loading = () => document.body.classList.contains("loading-details")

    window.CharUtils.loadDetails()
    expect(loading()).toBe(true)
    expect(document.body.classList.contains("waits-for-data")).toBe(false)
    Worker.mock.results[0].value.onerror()
    expect(loading()).toBe(false)

    const ready = window.CharUtils.loadDetails()
    expect(loading()).toBe(true)
    Worker.mock.results[1].value.onmessage({ data: null })
    await ready
    expect(loading()).toBe(false)
    parse.mockRestore()
})

describe("CharUtils.loadRumble", () => {
    it("is ready after the last part and tries again after an error", async () => {
        const { rumble, CharUtils } = window
        const workers = []
        window.rumble = {}
        globalThis.noty = jest.fn()
        globalThis.Worker = function () { this.terminate = () => { }; workers.push(this) }
        const waits = () => document.body.classList.contains("waits-for-data")

        CharUtils.loadRumble()
        expect(waits()).toBe(false)
        CharUtils.loadRumble(true)
        expect(waits()).toBe(true)
        expect(workers).toHaveLength(1)
        workers[0].onerror()
        expect(waits()).toBe(false)
        expect(noty).toHaveBeenCalledTimes(1)

        const ready = CharUtils.loadRumble(true)
        expect(workers).toHaveLength(2)
        workers[1].onmessage({ data: [["1", { festCost: 1 }]] })
        expect(CharUtils.rumbleLoaded).toBeFalsy()
        workers[1].onmessage({ data: null })
        await ready
        expect(CharUtils.rumbleLoaded).toBe(true)
        expect(waits()).toBe(false)
        expect(window.rumble).toEqual({ 1: { festCost: 1 } })
        window.rumble = rumble
    })
})
