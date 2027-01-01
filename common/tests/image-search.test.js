import { readFileSync } from "fs"
import { resolve } from "path"
import { TextDecoder, TextEncoder } from "util"

Object.assign(globalThis, { TextDecoder, TextEncoder })
require("../../characters/js/image-search")

const { ImageSearch } = window

// The same numbers in every run.
let seed = 1
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647

const createImage = (width, height, getColor) => {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) data.set([...getColor(i % width, Math.floor(i / width)), 255], i * 4)
    return { data, width, height }
}

// A bright frame around 8 x 8 random colors, with a thin line in the color of the type.
const createPortrait = (colors = Array.from({ length: 64 }, () => [random(), random(), random()].map(value => value * 255)), line = [220, 30, 40]) =>
    createImage(112, 112, (x, y) => Math.min(x, y, 111 - x, 111 - y) < 6 ? [250, 220, 120]
        : Math.min(x, 111 - x) >= 10 && Math.min(x, 111 - x) <= 12 ? line : colors[(y >> 4) * 8 + (x >> 4)])

const portraits = Array.from({ length: 40 }, () => createPortrait())
const names = portraits.map((_, i) => "glo/" + String(i + 1).padStart(4, "0"))
const index = ImageSearch.unpack(ImageSearch.pack(portraits.map((portrait, i) => ({
    name: names[i], numbers: ImageSearch.describePortrait(portrait)
}))).buffer)

// Draws portraits onto a dark screen, with a sign over the top left corner like in the game.
const createScreen = places => createImage(420, 600, (x, y) => {
    const place = places.find(place => x >= place.x && x < place.x + place.size && y >= place.y && y < place.y + place.size)
    if (!place) return [30, 30, 40]
    const u = (x - place.x) / place.size, v = (y - place.y) / place.size
    if (u < 0.3 && v < 0.3) return [255, 255, 255]
    const at = (Math.floor(v * 112) * 112 + Math.floor(u * 112)) * 4
    return Array.from(portraits[place.id - 1].data.slice(at, at + 3), value => value * (place.light || 1))
})

describe('Screenshot search', () => {
    it('finds portraits of any size, also darkened ones, and their places', () => {
        const places = [ { id: 7, x: 31, y: 40, size: 140 }, { id: 23, x: 200, y: 40, size: 140 }, { id: 12, x: 61, y: 300, size: 75, light: 0.5 } ]
        const found = ImageSearch.findPortraits(createScreen(places), index).squares

        expect(found.length).toBe(places.length)
        places.forEach(place => {
            const square = found.find(square => ImageSearch.getId(names[square.portraits[0]]) === place.id)
            expect(Math.abs(square.x - place.x)).toBeLessThan(4)
            expect(Math.abs(square.y - place.y)).toBeLessThan(4)
            expect(Math.abs(square.size - place.size)).toBeLessThan(6)
        })
    })

    it('tells a portrait from another one in detail', () => {
        const screen = createScreen([ { id: 7, x: 31, y: 40, size: 140 } ]), square = { x: 33, y: 39, size: 138 }

        expect(ImageSearch.compare(screen, square, portraits[6]).score).toBeGreaterThan(0.95)
        expect(ImageSearch.compare(screen, square, portraits[7]).score).toBeLessThan(0.6)
    })

    it('tells the type of a picture that several characters share by its line, also when darkened', () => {
        const colors = Array.from({ length: 64 }, () => [random(), random(), random()].map(value => value * 255))
        const red = createPortrait(colors), blue = createPortrait(colors, [30, 70, 210])
        portraits.push(blue)
        const screen = createScreen([ { id: portraits.length, x: 31, y: 40, size: 140, light: 0.6 } ]), square = { x: 33, y: 39, size: 138 }
        portraits.pop()

        const right = ImageSearch.compare(screen, square, blue), other = ImageSearch.compare(screen, square, red)
        expect(right.score - other.score).toBeLessThan(0.02)
        expect(right.lines).toBeLessThan(10)
        expect(other.lines - right.lines).toBeGreaterThan(30)
    })

    it('finds the gap of a table where a portrait is not in the index', () => {
        portraits.push(createPortrait())
        const places = [ [ 20, 40, 1 ], [ 200, 40, 2 ], [ 20, 220, 3 ], [ 200, 220, portraits.length ] ].map(([ x, y, id ]) => ({ id, x, y, size: 140 }))
        const found = ImageSearch.findPortraits(createScreen(places), index)
        portraits.pop()

        expect(found.squares.length).toBe(3)
        expect(found.gaps.length).toBe(1)
        expect(Math.abs(found.gaps[0].x - 200) + Math.abs(found.gaps[0].y - 220)).toBeLessThan(8)
    })

    it('names all units that share a picture', () => {
        const twins = { names: [...names, "glo/0999"], numbers: Float32Array.from([...index.numbers, ...index.numbers.subarray(0, index.numbers.length / 40)]) }
        const found = ImageSearch.findPortraits(createScreen([ { id: 1, x: 100, y: 100, size: 140 } ]), twins).squares

        expect(found.map(square => square.portraits.map(i => ImageSearch.getId(twins.names[i])))).toEqual([[1, 999]])
    })

    it('finds nothing without portraits', () => {
        const stripes = createImage(420, 600, (x, y) => (x >> 5) + (y >> 5) & 1 ? [200, 180, 90] : [40, 60, 90])

        expect(ImageSearch.findPortraits(stripes, index)).toEqual({ squares: [], gaps: [] })
    })

    it('has an index that fits to the code', () => {
        const file = readFileSync(resolve(__dirname, "../data/portraits.bin"))
        const { names } = ImageSearch.unpack(Uint8Array.from(file).buffer)

        expect(new Set(names.map(ImageSearch.getId)).size).toBeGreaterThan(4600)
        expect(new Set(names).size).toBe(names.length)
        expect(names.every(name => /^(glo|jap)\/\d+(-[12]|-[A-Z]{3})?$/.test(name))).toBe(true)
    })

    it('asks to reload the page when its index is of another version', () => {
        const packed = ImageSearch.pack([{ name: names[0], numbers: ImageSearch.describePortrait(portraits[0]) }])
        const older = new Int8Array(packed.length + 1)
        older.set(packed)

        expect(() => ImageSearch.unpack(older.buffer)).toThrow(ImageSearch.OUTDATED)
    })
})
