const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { keepTvAwake } = require('../frontend/js/keepTvAwake.js');

const REGISTER = 'luna://com.webos.service.tvpower/power/registerScreenSaverRequest';
const RESPOND = 'luna://com.webos.service.tvpower/power/responseScreenSaverRequest';

// The app's outer window (the shell) with the TV's service bridge, holding jellyfin-web in #contentFrame. `screens` are
// jellyfin-web's elements marked data-keep-tv-awake, `players` its music player elements; only the three selectors
// the code may ask for are answered.
class FakeWindow {
    constructor() {
        const calls = this.calls = [];
        this.PalmServiceBridge = class {
            call(uri, payload) {
                calls.push({ bridge: this, uri, payload: JSON.parse(payload) });
            }
        };
        this.frame = {};
        this.document = { getElementById: (id) => (id === 'contentFrame' ? this.frame : null) };
        this.loadPage();
    }
    // jellyfin-web loads (or reloads): the frame gets a new document.
    loadPage() {
        this.screens = [];
        this.players = [];
        this.frame.contentDocument = {
            querySelectorAll: (selector) => {
                if (selector === '[data-keep-tv-awake]') return this.screens;
                if (selector === '[data-keep-tv-awake="without-music"]') return this.screens.filter((el) => el.mark === 'without-music');
                if (selector === 'audio') return this.players;
                throw new Error(`unexpected selector ${selector}`);
            }
        };
    }
    callsTo(uri) {
        return this.calls.filter((call) => call.uri === uri);
    }
    // What the TV sends on the registration.
    send(message) {
        this.callsTo(REGISTER)[0].bridge.onservicecallback(JSON.stringify(message));
    }
    // The TV asks to start its screensaver; returns the app's answers to that request.
    askForScreensaver(timestamp = '1388518297') {
        this.send({ returnValue: true, state: 'Active', timestamp });
        return this.callsTo(RESPOND).map((call) => call.payload);
    }
}

// A hidden page (display: none) has no client rects.
const screen = ({ isShowing, mark = 'true' }) => ({ mark, getClientRects: () => (isShowing ? [{}] : []) });
const player = ({ paused = false, ended = false } = {}) => ({ paused, ended });

let win;
beforeEach(() => {
    win = new FakeWindow();
    keepTvAwake(win);
});

test('registers for the TV\'s screensaver requests', () => {
    const [{ payload }] = win.callsTo(REGISTER);
    assert.deepEqual(payload, { subscribe: true, clientName: 'org.jellyfin.webos' });
});

test('refuses the screensaver while a marked screen is showing and music is playing', () => {
    win.screens = [screen({ isShowing: true })];
    win.players = [player()];
    assert.deepEqual(win.askForScreensaver('42'), [
        { clientName: 'org.jellyfin.webos', ack: false, timestamp: '42' }
    ]);
});

test('allows it when the music is paused', () => {
    win.screens = [screen({ isShowing: true })];
    win.players = [player({ paused: true })];
    assert.equal(win.askForScreensaver()[0].ack, true);
});

test('allows it when the music has ended', () => {
    win.screens = [screen({ isShowing: true })];
    win.players = [player({ ended: true })];
    assert.equal(win.askForScreensaver()[0].ack, true);
});

test('allows it when nothing was ever played', () => {
    win.screens = [screen({ isShowing: true })];
    assert.equal(win.askForScreensaver()[0].ack, true);
});

test('allows it when music plays on a screen without the mark', () => {
    win.players = [player()];
    assert.equal(win.askForScreensaver()[0].ack, true);
});

test('allows it when the marked screen is still in the page but hidden', () => {
    win.screens = [screen({ isShowing: false })];
    win.players = [player()];
    assert.equal(win.askForScreensaver()[0].ack, true);
});

test('refuses it without music on a screen marked as needing none (the photo slideshow)', () => {
    win.screens = [screen({ isShowing: true, mark: 'without-music' })];
    assert.equal(win.askForScreensaver()[0].ack, false);
});

test('allows it when the screen that needs no music is hidden', () => {
    win.screens = [screen({ isShowing: false, mark: 'without-music' })];
    assert.equal(win.askForScreensaver()[0].ack, true);
});

test('decides anew at every request', () => {
    win.screens = [screen({ isShowing: true })];
    win.players = [player()];
    win.askForScreensaver('1');
    win.players[0].paused = true;
    assert.deepEqual(win.askForScreensaver('2').map((answer) => answer.ack), [false, true]);
});

test('does not answer the registration\'s own reply, which has no timestamp', () => {
    win.send({ returnValue: true, subscribed: true });
    assert.equal(win.callsTo(RESPOND).length, 0);
});

test('still refuses after jellyfin-web reloads, on the one registration', () => {
    win.loadPage();
    win.screens = [screen({ isShowing: true })];
    win.players = [player()];
    assert.equal(win.askForScreensaver()[0].ack, false);
    assert.equal(win.callsTo(REGISTER).length, 1);
});

test('allows it when the frame holds no page the app may read', () => {
    win.frame.contentDocument = null;
    assert.equal(win.askForScreensaver()[0].ack, true);
});

test('does nothing where the TV\'s service bridge is missing', () => {
    const plain = new FakeWindow();
    delete plain.PalmServiceBridge;
    keepTvAwake(plain);
    assert.equal(plain.calls.length, 0);
});
