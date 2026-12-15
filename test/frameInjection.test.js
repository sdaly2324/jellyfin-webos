const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { armFrameInjection } = require('../frontend/js/frameInjection.js');

// A fake <iframe> that navigates the way a browser's does: unload fires on the old window, the old document stays
// in place for a moment, then a new window + document appear and go loading -> <head> -> interactive
// (DOMContentLoaded) -> complete (the frame's load).
class Target {
    constructor() { this.listeners = {}; }
    addEventListener(type, fn) {
        const list = this.listeners[type] || (this.listeners[type] = []);
        if (!list.includes(fn)) list.push(fn);
    }
    removeEventListener(type, fn) {
        this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn);
    }
    dispatch(type) { for (const fn of [...(this.listeners[type] || [])]) fn(); }
}

class FakeDocument extends Target {
    constructor(name, readyState, head) {
        super();
        this.name = name;
        this.readyState = readyState;
        this.head = head ? {} : null;
    }
}

class FakeFrame extends Target {
    constructor() {
        super();
        this.contentWindow = new Target();
        this.contentDocument = new FakeDocument('about:blank', 'complete', true);
        this.count = 0;
    }
    // unload fires on the old window; the old document is still the frame's document until newDocument().
    leave() { this.contentWindow.dispatch('unload'); }
    newDocument(readyState = 'loading', head = false) {
        this.count += 1;
        this.contentWindow = new Target();
        this.contentDocument = new FakeDocument(`page ${this.count}`, readyState, head);
        return this.contentDocument;
    }
    head() { this.contentDocument.head = {}; }
    interactive() { this.contentDocument.readyState = 'interactive'; this.contentDocument.dispatch('DOMContentLoaded'); }
    complete() { this.contentDocument.readyState = 'complete'; this.dispatch('load'); }
}

// The shell polls with setInterval(fn, 0). node's mock timers re-fire a 0 ms interval forever inside one tick, so
// this fake runs each live interval once per tick: one turn of the browser's event loop.
let intervals;
let nextInterval;
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
const tick = () => { for (const [id, fn] of [...intervals]) if (intervals.has(id)) fn(); };

let frame;
let calls;
beforeEach(() => {
    intervals = new Map();
    nextInterval = 1;
    globalThis.setInterval = (fn) => { const id = nextInterval++; intervals.set(id, fn); return id; };
    globalThis.clearInterval = (id) => { intervals.delete(id); };
    frame = new FakeFrame();
    calls = [];
    armFrameInjection(frame, {
        scripts: (doc) => calls.push(`scripts ${doc.name} ${doc.readyState}`),
        styles: (doc) => calls.push(`styles ${doc.name} ${doc.readyState}`)
    });
});
afterEach(() => {
    globalThis.setInterval = realSetInterval;
    globalThis.clearInterval = realClearInterval;
});

// One full page load, ticking the poll at each step the way the browser's event loop would.
function loadPage() {
    frame.leave();
    tick();
    tick(); // the old document is still there: nothing may go into it
    frame.newDocument();
    tick(); // no <head> yet
    frame.head();
    tick();
    frame.interactive();
    tick();
    frame.complete();
    tick();
}

test('the first page gets the scripts while it is still loading, and the styles at DOMContentLoaded', () => {
    loadPage();
    assert.deepEqual(calls, ['scripts page 1 loading', 'styles page 1 interactive']);
});

test('a reload of the frame gets the scripts again, before its own scripts run', () => {
    loadPage();
    calls = [];
    loadPage();
    assert.deepEqual(calls, ['scripts page 2 loading', 'styles page 2 interactive']);
});

test('every later page load gets them too', () => {
    loadPage();
    loadPage();
    calls = [];
    loadPage();
    assert.deepEqual(calls, ['scripts page 3 loading', 'styles page 3 interactive']);
});

test('nothing goes into the old document between unload and the new one', () => {
    loadPage();
    calls = [];
    frame.leave();
    for (let i = 0; i < 5; i++) tick();
    assert.deepEqual(calls, []);
});

test('a page the poll first sees already interactive gets the scripts and styles at once', () => {
    loadPage();
    calls = [];
    frame.leave();
    frame.newDocument('interactive', true);
    tick();
    frame.complete();
    tick();
    assert.deepEqual(calls, ['scripts page 2 interactive', 'styles page 2 interactive']);
});

test('a page the poll never sees still gets them from the frame load', () => {
    loadPage();
    calls = [];
    frame.leave();
    frame.newDocument('complete', true);
    frame.dispatch('load');
    tick();
    assert.deepEqual(calls, ['scripts page 2 complete', 'styles page 2 complete']);
});

test('the load after a missed page is armed again', () => {
    loadPage();
    frame.leave();
    frame.newDocument('complete', true);
    frame.dispatch('load');
    calls = [];
    loadPage();
    assert.deepEqual(calls, ['scripts page 3 loading', 'styles page 3 interactive']);
});

test('arming the frame again (a second Connect from the server picker) injects each page once, with the new hooks', () => {
    loadPage();
    calls = [];
    armFrameInjection(frame, {
        scripts: (doc) => calls.push(`new scripts ${doc.name} ${doc.readyState}`),
        styles: (doc) => calls.push(`new styles ${doc.name} ${doc.readyState}`)
    });
    loadPage();
    assert.deepEqual(calls, ['new scripts page 2 loading', 'new styles page 2 interactive']);
});

test('the poll stops once a page is injected', () => {
    loadPage();
    calls = [];
    for (let i = 0; i < 5; i++) tick();
    frame.dispatch('load'); // a stray second load event of the same page
    assert.deepEqual(calls, []);
});
