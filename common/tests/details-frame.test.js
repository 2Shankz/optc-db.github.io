// Not ./DBLoader: it extends Array.prototype, which `Utils.parseUnits` trips over.
import "../data/cooldowns"
import "../data/details"
import "../data/drops"
import "../data/evolutions"
import "../data/families"
import "../data/flags"
import "../data/units"
import "../js/utils"
import "../../characters/js/utils"
import "../data/availableClasses"
import "../data/availableTags"
import "../data/filterOptions"
import "../data/matchers"
import "../data/rumble"
import "../data/tags"
import "../js/unitVariants"

// `CharUtils.checkMatcher` and `Utils.searchEvolutionTree` assign these without declaring them, which throws in strict mode.
globalThis.match = null
globalThis.node = null

const controllers = {}
globalThis.angular = { module: () => ({ controller: (name, fn) => { controllers[name] = fn } }) }
require("../../characters/js/controllers")

const getFrame = id => {
    const $scope = { $watch: () => { } }
    controllers.DetailsCtrl($scope, { toggleModalTheme: () => { } }, {}, { id, previous: [] })
    return $scope.frame
}

describe('Character frame', () => {
    beforeAll(() => {
        window.CharUtils.searchDropLocations = () => [] // needs more data and is not part of the frame
        window.UnitVariants.augment()
        window.Utils.parseUnits()
    })

    it('shows both types of a dual unit and what it can do', () => {
        const frame = getFrame("4405")

        expect([frame.name, frame.subtitle]).toEqual(["Mr. 0 & Miss All Sunday", "Shadows Lurking in the Desert"])
        expect(frame.types).toEqual(["STR", "DEX"])
        expect(frame.marks.map(mark => mark.name)).toEqual(["Dual", "Super Tandem Boost"])
        expect(frame.kind.name).toBe("Super Type")
        expect(frame.cooldowns.map(row => row.name + row.turns)).toEqual(["21 → 16", "LB20 → 15", "LB+19 → 14"])
    })

    it('marks support only where there is one', () => {
        const hasSupport = id => getFrame(id).marks.some(mark => mark.name === "Support")

        expect(hasSupport("4692")).toBe(true)
        expect(hasSupport("4405")).toBe(false)
        expect(hasSupport("4210")).toBe(false) // empty list in the data
    })

    it('takes classes and combo of a VS unit from its characters', () => {
        const frame = getFrame("3253")

        expect(frame.classOwners.map(owner => owner.class)).toEqual([["Shooter", "Free Spirit"], ["Driven", "Powerhouse"]])
        expect(frame.combo).toBe("5 / 4")
        expect(frame.kind.name).toBe("VS")
    })

    it('finds an icon for every Potential Ability except Damage Limit Break', () => {
        const missing = Object.keys(window.details).filter(id => window.units[id] && window.details[id].potential)
            .flatMap(id => getFrame(id).potentials).filter(potential => !potential.icon)

        expect(new Set(missing.map(potential => potential.name)))
            .toEqual(new Set(["Damage Limit Break: Class", "Damage Limit Break: Type"]))
    })
})
