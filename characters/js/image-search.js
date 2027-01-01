(function(root) {

// Finds the characters in a screenshot of the game. The picture stays in the browser: no service and no model, the page looks
// for squares and compares the middle of each with the portraits of the database. This file runs twice: in the page, and as the
// worker that does the long part.
var ImageSearch = { };

// The middle of a portrait. The game puts type, level and other signs over the rest, as shares of its width.
var LEFT = 0.13, TOP = 0.28, WIDTH = 0.72, HEIGHT = 0.49;
// The crew editor stacks two or three signs along the left side.
var isCovered = function(x, y) {
    return x < 0.26 || (x < 0.38 && y < 0.4) || (x > 0.71 && y < 0.48) || (x < 0.36 && y > 0.7);
};

// Measured with screenshots of the box, the helpers, a crew and character pages. Real portraits reach 0.93 in detail, or 0.84 with a
// lead of 0.4 over all other characters below the yellow veil of the box. Text and backgrounds reach 0.8 with a lead of 0.29.
var MIN_LEAD = 0.2, CLEAR_LEAD = 0.35, SURE = 0.93, MIN_DETAIL = 0.86, MIN_DETAIL_CLEAR = 0.8;
// From here on two portraits show the same picture, e.g. before and after an evolution.
var SAME = 0.9;

// The shorter side of a screenshot. A portrait is about 140 wide then, one of a support 75. A long screenshot of a whole page gets
// smaller, it would take too much memory.
var SIZE = 800, MAX_PIXELS = 3e6, MIN_SQUARE = 44;
// Straight lines along all four sides, see `findSquares`.
var MIN_EDGE = 8, MAX_EDGE = 40, MAX_SQUARES = 8000;

// The cells whose mean colors describe a portrait. Four neighbors make a block for the quick first look.
var createGrid = function(columns, rows) {
    var cells = [ ], blocks = [ ];
    for (var row = 0; row < rows; row++) {
        for (var column = 0; column < columns; column++) {
            if (isCovered(LEFT + WIDTH * (column + 0.5) / columns, TOP + HEIGHT * (row + 0.5) / rows)) continue;
            var block = (row >> 1) * columns + (column >> 1);
            if (!blocks.includes(block)) blocks.push(block);
            cells.push({
                left: LEFT + WIDTH * column / columns, right: LEFT + WIDTH * (column + 1) / columns,
                top: TOP + HEIGHT * row / rows, bottom: TOP + HEIGHT * (row + 1) / rows, block: blocks.indexOf(block)
            });
        }
    }
    cells.blocks = blocks.length;
    return cells;
};
var GRID = createGrid(10, 7), FINE_GRID = createGrid(20, 16);
var LENGTH = GRID.length * 3, BLOCKS_LENGTH = GRID.blocks * 3;

// The thin line around a portrait has the color of its type, left and right no sign covers it. Some characters share a picture
// and differ only there, e.g. Mihawk and Mihawk: Neo. The lines only decide where the frame looks like in the database: the box
// gives 6+ characters another one, the crew its captain. Measured with the screenshots and their lines painted in other colors.
var LINES = [ { left: 0.092, right: 0.114, top: 0.35, bottom: 0.65 }, { left: 0.886, right: 0.908, top: 0.35, bottom: 0.65 } ];
var CLEAR_LINES = 25, LINE_MARGIN = 12;

/** Sums of all pixels above and to the left, so that the mean of any rectangle takes four lookups. */
var getSums = function(image) {
    var width = image.width + 1, sums = new Uint32Array(width * (image.height + 1) * 3);
    for (var y = 0; y < image.height; y++) {
        var red = 0, green = 0, blue = 0;
        for (var x = 0; x < image.width; x++) {
            var from = (y * image.width + x) * 4, to = ((y + 1) * width + x + 1) * 3, above = to - width * 3;
            sums[to] = sums[above] + (red += image.data[from]);
            sums[to + 1] = sums[above + 1] + (green += image.data[from + 1]);
            sums[to + 2] = sums[above + 2] + (blue += image.data[from + 2]);
        }
    }
    sums.rowLength = width;
    return sums;
};

// Scales the numbers so that the product of two descriptions is their correlation: 1 for the same picture.
var normalize = function(numbers, from, length) {
    var sum = 0, i;
    for (i = from; i < from + length; i++) sum += numbers[i] * numbers[i];
    var norm = Math.sqrt(sum);
    for (i = from; i < from + length; i++) numbers[i] /= norm || 1;
    return norm / Math.sqrt(length);
};

/** The mean color of each cell of the grid on the square, three numbers per cell. */
var getMeans = function(sums, square, grid, out) {
    var width = sums.rowLength;
    for (var i = 0; i < grid.length; i++) {
        var cell = grid[i];
        var left = Math.round(square.x + square.size * cell.left), right = Math.max(left + 1, Math.round(square.x + square.size * cell.right));
        var top = Math.round(square.y + square.size * cell.top), bottom = Math.max(top + 1, Math.round(square.y + square.size * cell.bottom));
        var a = (top * width + left) * 3, b = (top * width + right) * 3, c = (bottom * width + left) * 3, d = (bottom * width + right) * 3;
        var area = (right - left) * (bottom - top);
        for (var k = 0; k < 3; k++) out[i * 3 + k] = (sums[d + k] - sums[c + k] - sums[b + k] + sums[a + k]) / area;
    }
    return out;
};

/**
 * Describes a square of the picture by its colors, without brightness and tint: the game darkens and colors portraits.
 * @returns {number} The contrast, 0 if there is nothing to see
 */
var describe = function(sums, square, grid, out) {
    var means = [ 0, 0, 0 ], length = grid.length * 3, i;
    getMeans(sums, square, grid, out);
    for (i = 0; i < length; i++) means[i % 3] += out[i];
    for (i = 0; i < length; i++) out[i] -= means[i % 3] / grid.length;
    return normalize(out, 0, length);
};

/** How far the lines of the square are from those of the portrait, once it is darkened and tinted like in the middle. */
var getLineError = function(sums, square, portraitSums, size) {
    var whole = { x: 0, y: 0, size: size }, count = FINE_GRID.length, error = 0;
    var middle = getMeans(sums, square, FINE_GRID, [ ]), own = getMeans(portraitSums, whole, FINE_GRID, [ ]);
    var lines = getMeans(sums, square, LINES, [ ]), ownLines = getMeans(portraitSums, whole, LINES, [ ]);
    for (var k = 0; k < 3; k++) {
        // The straight line through the colors of the middle: the screenshot as a function of the portrait.
        var meanOwn = 0, mean = 0, covariance = 0, variance = 0, i;
        for (i = k; i < count * 3; i += 3) { meanOwn += own[i] / count; mean += middle[i] / count; }
        for (i = k; i < count * 3; i += 3) { covariance += (own[i] - meanOwn) * (middle[i] - mean); variance += Math.pow(own[i] - meanOwn, 2); }
        var gain = variance ? covariance / variance : 1;
        for (i = k; i < lines.length; i += 3) error += Math.abs(mean + gain * (ownLines[i] - meanOwn) - lines[i]);
    }
    return error / lines.length;
};

var getBlocks = function(numbers, from, out, to) {
    for (var i = 0; i < LENGTH; i++) out[to + GRID[Math.floor(i / 3)].block * 3 + i % 3] += numbers[from + i];
    normalize(out, to, BLOCKS_LENGTH);
};

var multiply = function(a, b, from, length) {
    var sum = 0;
    for (var i = 0; i < length; i++) sum += a[i] * b[from + i];
    return sum;
};

// Moves and resizes the square as long as it gets more similar.
var MOVES = [ [ 1, 0, 0 ], [ -1, 0, 0 ], [ 0, 1, 0 ], [ 0, -1, 0 ], [ -0.5, -0.5, 1 ], [ 0.5, 0.5, -1 ] ];
var align = function(sums, width, height, square, grid, numbers, from) {
    var own = new Float32Array(grid.length * 3);
    var rate = function(x, y, size) {
        if (x < 0 || y < 0 || x + size > width || y + size > height || size < MIN_SQUARE / 2) return null;
        var rated = { x: x, y: y, size: size };
        describe(sums, rated, grid, own);
        rated.score = multiply(own, numbers, from, own.length);
        return rated;
    };
    var best = rate(square.x, square.y, square.size);
    for (var step = square.size * 0.04; step >= 0.5; step /= 2) {
        for (var isBetter = true; isBetter;) {
            isBetter = false;
            MOVES.forEach(function(move) {
                var next = rate(best.x + move[0] * step, best.y + move[1] * step, best.size + move[2] * step);
                if (!next || next.score < best.score + 1e-4) return;
                best = next;
                isBetter = true;
            });
        }
    }
    return best;
};

/** Squares with a straight line along each side, the clearest first. */
var findSquares = function(image) {
    var width = image.width, height = image.height, data = image.data, x, y;
    var gray = new Float32Array(width * height);
    for (var i = 0; i < gray.length; i++) gray[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;

    // How much the brightness changes there, summed up along the lines.
    var down = new Float32Array(width * (height + 1)), across = new Float32Array((width + 1) * height);
    var change = function(at, step) {
        return Math.min(MAX_EDGE, Math.max(Math.abs(gray[at + step] - gray[at]), Math.abs(gray[at] - gray[at - step])));
    };
    for (y = 0; y < height; y++) {
        for (x = 1; x < width - 1; x++) down[(y + 1) * width + x] = down[y * width + x] + change(y * width + x, 1);
    }
    for (y = 1; y < height - 1; y++) {
        for (x = 0; x < width; x++) across[y * (width + 1) + x + 1] = across[y * (width + 1) + x] + change(y * width + x, width);
    }

    var squares = [ ];
    for (var size = MIN_SQUARE; size < Math.min(width, height) - 2; size = Math.max(size + 1, Math.round(size * 1.03))) {
        // Badges cover the corners.
        var start = Math.round(size * 0.25), end = Math.round(size * 0.8), min = MIN_EDGE * (end - start), best = new Map();
        for (y = 1; y + size < height - 1; y++) {
            for (x = 1; x + size < width - 1; x++) {
                var left = down[(y + end) * width + x] - down[(y + start) * width + x];
                if (left < min) continue;
                var right = down[(y + end) * width + x + size] - down[(y + start) * width + x + size];
                if (right < min) continue;
                var top = across[y * (width + 1) + x + end] - across[y * (width + 1) + x + start];
                if (top < min) continue;
                var bottom = across[(y + size) * (width + 1) + x + end] - across[(y + size) * (width + 1) + x + start];
                if (bottom < min) continue;
                var clarity = (Math.min(left, right, top, bottom) + (left + right + top + bottom) / 8) / (end - start);
                // One per 6 x 6 pixels, `align` finds the right place.
                var key = Math.floor(y / 6) * width + Math.floor(x / 6), other = best.get(key);
                if (!other || other.clarity < clarity) best.set(key, { x: x, y: y, size: size, clarity: clarity });
            }
        }
        best.forEach(function(square) { squares.push(square); });
    }
    return squares.sort(function(a, b) { return b.clarity - a.clarity; }).slice(0, MAX_SQUARES);
};

var getOverlap = function(a, b) {
    var width = Math.min(a.x + a.size, b.x + b.size) - Math.max(a.x, b.x);
    var height = Math.min(a.y + a.size, b.y + b.size) - Math.max(a.y, b.y);
    return width <= 0 || height <= 0 ? 0 : width * height / Math.pow(Math.min(a.size, b.size), 2);
};

/**
 * The long part, for the worker.
 * @param {{data: Uint8ClampedArray, width: number, height: number}} image As from `getImageData`
 * @param {{names: string[], numbers: Float32Array}} index
 * @returns {{squares: Object[], gaps: Object[]}} `x`, `y` and `size` of everything that could be a portrait, `portraits` has the
 * places in the index: the best one and those that look the same. `gaps` are places of a table where none was found.
 */
ImageSearch.findPortraits = function(image, index) {
    var sums = getSums(image), count = index.names.length, i;
    var blocks = new Float32Array(count * BLOCKS_LENGTH);
    for (i = 0; i < count; i++) getBlocks(index.numbers, i * LENGTH, blocks, i * BLOCKS_LENGTH);

    var found = [ ], own = new Float32Array(LENGTH), ownBlocks = new Float32Array(BLOCKS_LENGTH), scores = new Float32Array(count);
    // The four most similar portraits at a first look, each moved to where it fits best.
    var match = function(square) {
        if (square.x < 0 || square.y < 0 || square.x + square.size > image.width || square.y + square.size > image.height) return;
        if (found.some(function(other) { return other.score > SURE && getOverlap(other, square) > 0.3; })) return;
        if (describe(sums, square, GRID, own) < 6) return;
        var best = [ ];
        getBlocks(own, 0, ownBlocks.fill(0), 0);
        for (var i = 0; i < count; i++) {
            var score = multiply(ownBlocks, blocks, i * BLOCKS_LENGTH, BLOCKS_LENGTH);
            if (score < 0.5 || (best.length === 4 && score <= best[3].score)) continue;
            best.push({ i: i, score: score });
            best.sort(function(a, b) { return b.score - a.score; });
            best.length = Math.min(best.length, 4);
        }
        best.forEach(function(portrait) {
            var aligned = align(sums, image.width, image.height, square, GRID, index.numbers, portrait.i * LENGTH);
            if (aligned.score > 0.7) found.push(aligned);
        });
    };

    // Compares a place with all portraits and adds its `lead` over other characters.
    var rank = function(square) {
        describe(sums, square, GRID, own);
        var best = 0, next = 0, same = [ ];
        for (var i = 0; i < count; i++) {
            scores[i] = multiply(own, index.numbers, i * LENGTH, LENGTH);
            if (scores[i] > scores[best]) best = i;
        }
        var portrait = index.numbers.subarray(best * LENGTH, (best + 1) * LENGTH);
        for (i = 0; i < count; i++) {
            if (scores[i] < next) continue;
            if (ImageSearch.getId(index.names[i]) === ImageSearch.getId(index.names[best])
                || multiply(portrait, index.numbers, i * LENGTH, LENGTH) > SAME) same.push(i);
            else next = scores[i];
        }
        square.lead = scores[best] - next;
        square.portraits = same.filter(function(i) { return scores[i] > scores[best] - 0.1; });
    };

    var choose = function() {
        var results = [ ];
        found.sort(function(a, b) { return b.score - a.score; }).forEach(function(square) {
            if (results.some(function(other) { return getOverlap(other, square) > 0.3; })) return;
            if (!square.portraits) rank(square);
            // An unclear one must not take the place of a clear one.
            if (square.lead >= MIN_LEAD || square.score >= SURE) results.push(square);
        });
        return results;
    };

    // The box is a table: the places where the rows and columns of the found ones meet and none of them is.
    var getGaps = function(results) {
        var gaps = [ ];
        results.forEach(function(column) {
            results.forEach(function(row) {
                var place = { x: column.x, y: row.y, size: column.size };
                if (Math.abs(column.size - row.size) >= column.size * 0.05) return;
                // Something much smaller there, like a part of the portrait, does not fill the place.
                var isTaken = results.concat(gaps).some(function(other) { return other.size > place.size * 0.8 && getOverlap(other, place) > 0.3; });
                if (!isTaken) gaps.push(place);
            });
        });
        return gaps;
    };

    var squares = findSquares(image);
    squares.forEach(match);
    getGaps(choose()).forEach(match);
    var results = choose();
    // Gaps with a frame and something in it, to show the characters that were not recognized.
    var gaps = getGaps(results).filter(function(gap) {
        return describe(sums, gap, GRID, own) >= 6 && squares.some(function(square) {
            return Math.abs(square.size - gap.size) < gap.size * 0.1 && getOverlap(square, gap) > 0.8;
        });
    });
    return { squares: results, gaps: gaps };
};

/** @returns {{score: number, lines: number}} How similar the square is to this portrait in detail, up to 1, and `getLineError` */
ImageSearch.compare = function(image, square, portrait) {
    var numbers = new Float32Array(FINE_GRID.length * 3), sums = getSums(image), portraitSums = getSums(portrait);
    describe(portraitSums, { x: 0, y: 0, size: portrait.width }, FINE_GRID, numbers);
    var aligned = align(sums, image.width, image.height, square, FINE_GRID, numbers, 0);
    return { score: aligned.score, lines: getLineError(sums, aligned, portraitSums, portrait.width) };
};

/** @returns {number} ID of the unit, for "glo/4475-2" and "jap/4475-DEX" as well */
ImageSearch.getId = function(name) {
    return parseInt(name.slice(4), 10);
};

/** The numbers of one portrait for the index. */
ImageSearch.describePortrait = function(portrait) {
    var numbers = new Float32Array(LENGTH);
    describe(getSums(portrait), { x: 0, y: 0, size: portrait.width }, GRID, numbers);
    return numbers;
};

// The file is the length of the names (4 bytes), the names as JSON and one byte per number.
ImageSearch.pack = function(portraits) {
    var names = new TextEncoder().encode(JSON.stringify(portraits.map(function(portrait) { return portrait.name; })));
    var bytes = new Int8Array(4 + names.length + portraits.length * LENGTH);
    new DataView(bytes.buffer).setUint32(0, names.length);
    bytes.set(names, 4);
    portraits.forEach(function(portrait, i) {
        var max = Math.max.apply(null, portrait.numbers.map(Math.abs)) || 1;
        bytes.set(portrait.numbers.map(function(number) { return Math.round(number / max * 127); }), 4 + names.length + i * LENGTH);
    });
    return bytes;
};

// After an update the page, its worker and the index can be of different versions until the page is reloaded.
ImageSearch.OUTDATED = 'The page was updated, please reload it';

ImageSearch.unpack = function(buffer) {
    var start = 4 + new DataView(buffer).getUint32(0);
    var names = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, start - 4)));
    var numbers = Float32Array.from(new Int8Array(buffer, start));
    if (numbers.length !== names.length * LENGTH) throw new Error(ImageSearch.OUTDATED);
    for (var i = 0; i < names.length; i++) normalize(numbers, i * LENGTH, LENGTH);
    return { names: names, numbers: numbers };
};


/* * * * * Only in the page * * * * */

var INDEX_URL = '../common/data/portraits.bin';

var getPixels = function(source, width, height) {
    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    var context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
};

var loadImage = function(url) {
    return new Promise(function(resolve, reject) {
        var image = new Image();
        image.onload = function() { resolve(image); };
        image.onerror = function() { reject(new Error('No image: ' + url)); };
        image.src = url;
    });
};

var loadPortrait = function(name) {
    var file = name.slice(4);
    return loadImage(Utils.getThumbnailUrl(/^\d+$/.test(file) ? Number(file) : file, '..')[name.slice(0, 3)]).then(function(image) {
        return getPixels(image, image.naturalWidth, image.naturalHeight);
    });
};

// Both halves of a dual or VS unit have their own portraits, and a dual unit shows one for each type.
var getFiles = function(id) {
    return Array.from(new Set([ id ].concat([ '-1', '-2' ].flatMap(function(half) {
        var unit = window.units[id + half];
        return unit ? [ id + half, id + '-' + unit.type ] : [ ];
    }))));
};

// `null` for a portrait that does not exist. The Japanese one only counts if it is the only one or differs.
var describeFile = function(file) {
    return Promise.all([ 'glo/', 'jap/' ].map(function(language) {
        return loadPortrait(language + file).then(function(portrait) {
            return { name: language + file, numbers: ImageSearch.describePortrait(portrait) };
        }, function() { return null; });
    })).then(function(portraits) {
        var isSame = portraits[0] && portraits[1] && multiply(portraits[0].numbers, portraits[1].numbers, 0, LENGTH) > 0.97;
        return portraits.filter(function(portrait, i) { return portrait && !(i === 1 && isSame); });
    });
};

var describeUnits = async function(ids) {
    var files = ids.flatMap(getFiles), portraits = [ ];
    for (var i = 0; i < files.length; i += 50) portraits.push.apply(portraits, (await Promise.all(files.slice(i, i + 50).map(describeFile))).flat());
    return portraits;
};

var getUnitIds = function() {
    return Object.keys(window.units).filter(function(id) { return /^\d+$/.test(id) && window.units[id].name; });
};

/**
 * Run this in the console of the local page after adding many units and put the file into common/data. Until then the page reads
 * the portraits of the new units itself, which takes a moment.
 */
ImageSearch.saveIndex = async function() {
    var link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([ ImageSearch.pack(await describeUnits(getUnitIds())) ]));
    link.download = 'portraits.bin';
    link.click();
};

var indexReady = null;
var loadIndex = function() {
    if (!indexReady) {
        indexReady = fetch(INDEX_URL).then(function(response) {
            if (!response.ok) throw new Error(INDEX_URL + ': ' + response.status);
            return response.arrayBuffer();
        }).then(async function(buffer) {
            var index = ImageSearch.unpack(buffer), known = new Set(index.names.map(ImageSearch.getId));
            var added = await describeUnits(getUnitIds().filter(function(id) { return !known.has(Number(id)); }));
            var numbers = new Float32Array(index.numbers.length + added.length * LENGTH);
            numbers.set(index.numbers);
            added.forEach(function(portrait, i) { numbers.set(portrait.numbers, index.numbers.length + i * LENGTH); });
            return { names: index.names.concat(added.map(function(portrait) { return portrait.name; })), numbers: numbers };
        });
        indexReady.catch(function() { indexReady = null; }); // The next search tries again.
    }
    return indexReady;
};

var runWorker = function(image, index) {
    return new Promise(function(resolve, reject) {
        var worker = new Worker('js/image-search.js');
        worker.onmessage = function(e) { worker.terminate(); e.data.isOutdated ? reject(new Error(ImageSearch.OUTDATED)) : resolve(e.data); };
        worker.onerror = function(e) { worker.terminate(); reject(new Error(e.message)); };
        worker.postMessage({ image: image, index: index });
    });
};

// A light tint and a check mark in the middle, so that the recognized ones stand out at a glance.
var markFound = function(context, square) {
    var x = square.x + square.size / 2, y = square.y + square.size / 2, radius = square.size * 0.16;
    context.fillStyle = 'rgba(61, 220, 132, 0.25)';
    context.fillRect(square.x, square.y, square.size, square.size);
    context.fillStyle = '#3ddc84';
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fill();
    context.strokeStyle = '#fff';
    context.lineWidth = radius * 0.3;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo(x - radius * 0.5, y + radius * 0.05);
    context.lineTo(x - radius * 0.12, y + radius * 0.42);
    context.lineTo(x + radius * 0.52, y - radius * 0.38);
    context.stroke();
};

/**
 * @param {Blob} file A screenshot, or one cut out portrait
 * @returns {Promise<{ids: number[], count: number, preview: string, squares: Object[]}>} The units, how many portraits that were
 * (some units share a picture), the screenshot with a green frame and a check mark on each of them and a red frame where the table
 * has another portrait that was not recognized, and all places that were considered
 */
ImageSearch.find = async function(file) {
    var url = URL.createObjectURL(file);
    try {
        var source = await loadImage(url), index = await loadIndex();
        var pixels = source.naturalWidth * source.naturalHeight;
        var scale = Math.min(1, SIZE / Math.min(source.naturalWidth, source.naturalHeight), Math.sqrt(MAX_PIXELS / pixels));
        var width = Math.round(source.naturalWidth * scale), height = Math.round(source.naturalHeight * scale);
        // The margin gives a cut out portrait the edges that it needs to be found.
        var canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true }), MARGIN = 8;
        canvas.width = width + 2 * MARGIN;
        canvas.height = height + 2 * MARGIN;
        context.imageSmoothingQuality = 'high';
        context.fillStyle = '#777';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(source, MARGIN, MARGIN, width, height);

        var image = context.getImageData(0, 0, canvas.width, canvas.height);
        var found = await runWorker(image, index), squares = found.squares, ids = new Set(), count = 0;
        for (var square of squares) {
            var left = Math.max(0, Math.floor(square.x - square.size * 0.2)), top = Math.max(0, Math.floor(square.y - square.size * 0.2));
            var size = Math.ceil(square.size * 1.4), place = { x: square.x - left, y: square.y - top, size: square.size };
            var part = context.getImageData(left, top, Math.min(size, canvas.width - left), Math.min(size, canvas.height - top));
            var fits = await Promise.all(square.portraits.map(function(i) {
                return loadPortrait(index.names[i]).then(function(portrait) { return ImageSearch.compare(part, place, portrait); }, function() {
                    return { score: 0, lines: Infinity };
                });
            }));
            square.detail = Math.max.apply(null, fits.map(function(fit) { return fit.score; }));
            if (square.detail < (square.lead > CLEAR_LEAD ? MIN_DETAIL_CLEAR : MIN_DETAIL)) continue;
            square.isFound = true;
            count++;
            // Of the characters with this picture only those in the color of the screenshot.
            var alike = fits.filter(function(fit) { return fit.score > square.detail - 0.02; });
            square.lines = Math.min.apply(null, alike.map(function(fit) { return fit.lines; }));
            square.portraits.forEach(function(i, k) {
                if (alike.includes(fits[k]) && (square.lines >= CLEAR_LINES || fits[k].lines <= square.lines + LINE_MARGIN)) {
                    ids.add(ImageSearch.getId(index.names[i]));
                }
            });
        }
        // Red where a row and a column of recognized ones meet but nothing was recognized.
        var recognized = squares.filter(function(square) { return square.isFound; });
        var isInLine = function(place, key) {
            return recognized.some(function(square) {
                return Math.abs(square[key] - place[key]) < square.size * 0.1 && Math.abs(square.size - place.size) < square.size * 0.05;
            });
        };
        var missed = squares.concat(found.gaps).filter(function(place) {
            return !place.isFound && isInLine(place, 'x') && isInLine(place, 'y')
                && !recognized.some(function(square) { return getOverlap(square, place) > 0.3; });
        });
        context.lineWidth = 5;
        [ [ recognized, '#3ddc84' ], [ missed, '#ff3b30' ] ].forEach(function(frames) {
            context.strokeStyle = frames[1];
            frames[0].forEach(function(square) { context.strokeRect(square.x, square.y, square.size, square.size); });
        });
        recognized.forEach(function(square) { markFound(context, square); });
        return { ids: Array.from(ids), count: count, preview: canvas.toDataURL('image/jpeg', 0.8), squares: squares };
    } finally {
        URL.revokeObjectURL(url);
    }
};

root.ImageSearch = ImageSearch;

if (typeof WorkerGlobalScope !== 'undefined') {
    root.onmessage = function(e) {
        var index = e.data.index;
        root.postMessage(index.numbers.length !== index.names.length * LENGTH ? { isOutdated: true } : ImageSearch.findPortraits(e.data.image, index));
    };
}

})(typeof window === 'undefined' ? self : window);
