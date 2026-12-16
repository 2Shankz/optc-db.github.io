import { existsSync } from "fs"
import { resolve } from "path"
import { DButils } from "./DBLoader"
import "../../characters/js/utils"
import "../data/availableClasses"
import "../data/filterOptions"
import "../data/matchers"

const missingFiles = html => [...html.matchAll(/src="\.\.\/(.+?)"/g)]
    .map(match => match[1])
    .filter(file => !existsSync(resolve(__dirname, "../..", file)))

describe('Game icons', () => {
    it('has an icon file for every type and class', () => {
        const types = ["STR", "DEX", "QCK", "PSY", "INT"].map(type => DButils.getIcon("type-" + type)).join("")

        expect(missingFiles(types + DButils.getClassLabels(window.availableClasses))).toEqual([])
    })

    it('labels a single class like a list with one class', () => {
        expect(DButils.getClassLabels("Free Spirit")).toBe(DButils.getClassLabels(["Free Spirit"]))
        expect(DButils.getClassLabels("Free Spirit")).toContain(">Free Spirit<")
    })

    it('only maps existing ability filters to existing icon files', () => {
        const filters = Object.values(window.matchers).flatMap(groups => Object.values(groups)).flatMap(group => Object.values(group))
        const unknown = []
        for (const [group, icons] of Object.entries(window.filterIcons)) {
            expect(missingFiles(Object.values(icons).map(DButils.getIcon).join(""))).toEqual([])
            for (const name of Object.keys(icons).filter(key => key !== "icon"))
                if (!filters.some(filter => filter.name === name && (group === "any" || filter.group === group)))
                    unknown.push(group + ": " + name)
        }
        expect(unknown).toEqual([])
    })

    it('has an icon for every group of ability filters', () => {
        const groups = new Set(Object.values(window.matchers).flatMap(target => Object.keys(target)))
        groups.delete("Uncategorized")

        expect([...groups].filter(group => !window.filterIcons[group]?.icon)).toEqual([])
    })
})

describe('Filter tiles', () => {
    it('counts the units of a filter without changing their details', () => {
        const before = JSON.stringify(window.details)
        const counts = window.CharUtils.countUnits("potential")

        expect(counts.get(window.matchers.potential.Uncategorized.Rush)).toBeGreaterThan(0)
        expect(counts.size).toBe(Object.values(window.matchers.potential).flatMap(Object.values).length)
        expect(JSON.stringify(window.details) === before).toBe(true) // toBe(before) would print all of it
    })
})

describe('Ability rows', () => {
    it('knows which abilities Dual and VS units never have', () => {
        const missing = ability => ["captain", "special", "superSpecial", "swap", "sailor", "support"]
            .filter(target => !window.CharUtils.hasMatchingUnit(ability, target))

        expect(missing("swap")).toEqual(["support"])
        expect(missing("VSSpecial")).toEqual(["swap"])
    })
})
