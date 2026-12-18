import { existsSync, readFileSync } from "fs"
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

    it('only maps existing filter options to existing icon files', () => {
        const css = readFileSync(resolve(__dirname, "../../characters/css/new-design.css"), "utf8")
        const rules = [...css.matchAll(/\.option-(\S+) \{ --icon: url\("\.\.\/\.\.\/(.+?)"\)/g)]
        const options = new Set(Object.values(window.matchers).flatMap(groups => Object.values(groups)).flatMap(group => Object.values(group))
            .flatMap(filter => filter.submatchers || []).map(submatcher => (submatcher.description || "").replace(/ /g, "-")))

        expect(rules.length).toBeGreaterThan(50)
        expect(rules.filter(([, name, file]) => !options.has(name) || !existsSync(resolve(__dirname, "../..", file))).map(rule => rule[1])).toEqual([])
    })

    it('has an icon for every group of ability filters', () => {
        const groups = new Set(Object.values(window.matchers).flatMap(target => Object.keys(target)))
        groups.delete("Uncategorized")

        expect([...groups].filter(group => !window.filterIcons[group]?.icon)).toEqual([])
    })
})

describe('Filter matchers', () => {
    it('leave the details of the units as they are', () => {
        const before = JSON.stringify(window.details)
        const rush = window.matchers.potential.Uncategorized.Rush

        expect(Object.keys(window.details).filter(id => window.CharUtils.checkMatcher(rush, id))).not.toEqual([])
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
