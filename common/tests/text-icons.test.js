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
    .replace(/<img[^>]*icons\/([^"]+)\.png">/g, "<$1>").replace(/<\/?span[^>]*>/g, "")
const plain = html => html.replace(/<[^>]+>/g, "")

const words = text => [...DButils.addTextIcons(text).matchAll(/icons\/([^"]+)\.png">(?:<span class="icon-name">)?([^<]+)</g)].map(match => [match[2], match[1]])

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

    it('needs no words for the main name of an icon and for lists of them', () => {
        expect(shown("boosts HP of Fighter, Driven, and Free Spirit characters by 1.5x, makes [DEX], [RCV] and [TND] orbs beneficial"))
            .toBe("boosts HP of <class-Fighter><class-Driven><class-Free_Spirit> characters by 1.5x, makes <type-DEX><orb-RCV><orb-TND> orbs beneficial")
        expect(shown("a [TND] or [WANO] orb")).toBe("a <orb-TND> or <orb-WANO> orb")
        expect(shown("applies Territory: [INT] to the field")).toBe("applies <effect-territory>: <type-INT> to the field")
        expect(shown("converts ATK Up into a Stackable ATK Up, reduces Orb-Based Damage Reduction duration"))
            .toBe("converts <effect-atk-up> into a <effect-stackable-atk>, reduces <effect-orb-damage-reduction> duration")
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
        expect(shown("Special Bind and Silence, Orb Effects and Orb Amplification, ATK DOWN and Hunger"))
            .toBe("<effect-special-bind> and <effect-special-bind>Silence, <ORB> and <ORB>Orb Amplification, <ADN><HGR>")
    })

    it('only lists wording that is used, with an existing icon', () => {
        const details = readFileSync(resolve(__dirname, "../data/details.js"), "utf8")
        for (const [name, icon] of Object.entries(window.textIcons)) {
            expect([name, details.includes(name)]).toEqual([name, true])
            expect([icon, existsSync(resolve(__dirname, "../../api/images/common/icons", icon + ".png"))]).toEqual([icon, true])
        }
    })
})
