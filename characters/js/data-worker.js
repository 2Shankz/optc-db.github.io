// Reads a file of common/data in the background, as the page would stand still meanwhile, and hands it over in small parts.
// `new Worker('js/data-worker.js?details')` reads `window.details` of details.js, see `createLoader` in utils.js.
self.window = self;

var name = self.location.search.slice(1);
importScripts('../../common/data/' + name + '.js');

var entries = Object.entries(self[name]);
for (var i = 0; i < entries.length; i += 200) self.postMessage(entries.slice(i, i + 200));
self.postMessage(null);
