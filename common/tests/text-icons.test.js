import { existsSync, readFileSync } from "fs"
import { resolve } from "path"
import { DButils } from "./DBLoader"
import "../../characters/js/utils"
import "../data/availableClasses"
import "../data/filterOptions"
import "../data/availableTags"

const filters = {}
globalThis.angular = { module: () => ({ directive() {}, filter: (name, factory) => { filters[name] = factory() } }) }
require("../js/directives")

// What the new design shows: it hides `.icon-name` and `.icon-separator`.
const shown = text => filters.decorate(text)
    .replace(/<span class="icon-(?:name|separator)">[^<]*<\/span>/g, "")
    .replace(/<img[^>]*icons\/([^"]+)\.webp">/g, "<$1>").replace(/<\/?span[^>]*>/g, "")
const plain = html => html.replace(/<[^>]+>/g, "")

const words = text => [...DButils.addTextIcons(text).matchAll(/icons\/([^"]+)\.webp">(?:<span class="icon-name">)?([^<]+)</g)].map(match => [match[2], match[1]])

describe('Icons in ability texts', () => {
    it('finds effects and classes by their wording', () => {
        expect(words("Boosts ATK of Free Spirit and Fighter characters, reduces Despair and Slot Bind duration by 5 turns")).toEqual([
            ["Free Spirit", "class-Free_Spirit"], ["Fighter", "class-Fighter"], ["Despair", "DSP"], ["Slot Bind", "SBD"],
        ])
    })

    it('keeps the text and leaves ordinary words alone', () => {
        const text = "a rush of enemies will bind you, see [Fighters] and [Navy]"
        expect(DButils.addTextIcons(text)).toBe(text)
        for (const text of ["Reduces Sailor Despair by 1 turn", "makes [DEX], [RCV] and [TND] orbs beneficial"])
            expect(plain(filters.decorate(text))).toBe(text.replace(/[[\]]/g, ""))
    })

    it('puts each sentence on a line of its own', () => {
        expect(filters.sentences("Adds 7% of this character's base ATK. Once per adventure, Monkey D. Luffy (Lv. 99) acts. <b>[AUTO+]</b> When an enemy has a Barrier, activates it. When you reach the final stage, activates it."))
            .toEqual(["Adds 7% of this character's base ATK.", "Once per adventure, Monkey D. Luffy (Lv. 99) acts.", "<b>[AUTO+]</b> When an enemy has a Barrier, activates it.",
                "When you reach the final stage, activates it."])
        expect(filters.sentences(undefined)).toEqual([""])
    })

    it('shortens the base stats that a support adds', () => {
        expect(shown("Adds 5% of this character's base ATK, HP and RCV to the supported character's base ATK, HP and RCV. When the supported character hits a PERFECT, recovers 1,000 HP."))
            .toBe("+5% of this character's base ATK, HP, RCV. When the supported character hits a PERFECT, recovers 1,000 HP.")
        expect(shown("Reduces damage received from [STR] characters by 3%, and adds 2.5% of this character's base hp to the supported character's base hp."))
            .toBe("Reduces damage received from <type-STR> characters by 3%, and +2.5% of this character's base HP.")
        // With the support, what that is at its highest level.
        expect(plain(filters.decorate("Adds 5% of this character's base ATK and HP to the supported character's base ATK and HP.", { maxLevel: 99, maxATK: 1513, maxHP: 3127 })))
            .toBe("+5% of this character's base ATK, HP (Lv. 99: +75 ATK, +156 HP).")
    })

    it('needs no words for the main name of an icon and for lists of them', () => {
        expect(shown("boosts HP of Fighter, Driven, and Free Spirit characters by 1.5x, makes [DEX], [RCV] and [TND] orbs beneficial"))
            .toBe("boosts HP of <class-Fighter><class-Driven><class-Free_Spirit> characters by 1.5x, makes <type-DEX><orb-RCV><orb-TND> orbs beneficial")
        expect(shown("a [TND] or [WANO] orb")).toBe("a <orb-TND> or <orb-WANO> orb")
        expect(shown("applies Territory: [INT] to the field")).toBe("applies <effect-territory>: <type-INT> to the field")
        expect(shown("converts ATK Up into a Stackable ATK Up, reduces Orb-Based Damage Reduction duration"))
            .toBe("converts <ATK> into a <effect-stackable-atk>, reduces <effect-orb-damage-reduction> duration")
    })

    it('shows tags in brackets in the color of their category, also shortened ones', () => {
        const tags = text => [...filters.decorate(text).matchAll(/text-tag tag-category-(\d)" title="([^"]+)"/g)].map(match => match.slice(1))

        expect(tags("4+ [Straw Hat Pirates] or [Navy] characters")).toEqual([["1", "Straw Hat Pirates"], ["1", "Former / Navy"]])
        expect(shown("4+ [Straw Hat Pirates] or [Navy] characters")).toBe("4+ Straw Hat Pirates or Navy characters")
        expect(shown("[AUTO+] for [Luffy]")).toBe("[AUTO+] for [Luffy]")
    })

    it('finds every tag, as no name has a word with an icon', () => {
        expect(window.availableTags.filter(tag => DButils.addTextIcons(tag.name) !== tag.name)).toEqual([])
    })

    it('keeps the words of other effects with the same icon', () => {
        expect(shown("Special Bind and Silence, ATK DOWN and Hunger"))
            .toBe("<effect-special-bind> and <effect-special-bind>Silence, <ADN><HGR>")
    })

    it('shows ATK and orb boosts like the game, with an arrow only for the buff of an enemy', () => {
        expect(shown("a special with an ATK Up or Orb Effect buff, increases boost effects of ATK UP, Orb Amplification and Orb Boost"))
            .toBe("a special with an <ATK> or <ORB> buff, increases boost effects of <ATK><ORB><ORB>")
        expect(shown("reduces enemies' Barrier and ATK Up duration by 2 turns, increases boost effects of ATK Up buffs"))
            .toBe("reduces enemies' <effect-barrier><effect-atk-up> duration by 2 turns, increases boost effects of <ATK> buffs")
    })

    it('distinguishes base ATK and chain effects from ordinary ATK changes', () => {
        expect(shown("Base ATK Boost, ATK Boost, Minimum-Chain ATK Down and Maximum-Chain ATK Down"))
            .toBe("<effect-base-atk><ATK><effect-chain-atk-down-min><effect-chain-atk-down-max>")
    })

    it('only lists wording that is used, with an existing icon', () => {
        const details = readFileSync(resolve(__dirname, "../data/details.js"), "utf8")
        for (const [name, icon] of Object.entries(window.textIcons)) {
            expect([name, details.includes(name)]).toEqual([name, true])
            expect([icon, existsSync(resolve(__dirname, "../../api/images/common/icons", icon + ".webp"))]).toEqual([icon, true])
        }
    })
})
