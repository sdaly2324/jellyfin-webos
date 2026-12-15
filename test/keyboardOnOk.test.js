const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { holdKeyboardUntilOk } = require('../frontend/js/keyboardOnOk.js');

const OK = 13;
const ARROW_DOWN = 40;

// A fake window that delivers focus and key events the way the page's capture listeners see them.
class FakeWindow {
    constructor() {
        this.listeners = {};
        this.document = { activeElement: null };
    }
    addEventListener(type, fn) {
        (this.listeners[type] || (this.listeners[type] = [])).push(fn);
    }
    dispatch(type, event) {
        for (const fn of this.listeners[type] || []) fn(event);
        return event;
    }
}

function keyEvent(target, keyCode) {
    return {
        target,
        keyCode,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
    };
}

// A fake <input>. focus() and blur() fire focusin / focusout on the window, as the browser does; `opened` counts the
// times it got focus while editable, which is when LG's keyboard opens.
class FakeInput {
    constructor(win, type, readOnly = false) {
        this.win = win;
        this.tagName = 'INPUT';
        this.type = type;
        this.readOnly = readOnly;
        this.opened = 0;
    }
    focus() {
        this.win.document.activeElement = this;
        this.win.dispatch('focusin', { target: this });
        if (!this.readOnly) this.opened += 1;
    }
    blur() {
        this.win.document.activeElement = null;
        this.win.dispatch('focusout', { target: this });
    }
}

let win;
let box;
beforeEach(() => {
    win = new FakeWindow();
    holdKeyboardUntilOk(win);
    box = new FakeInput(win, 'password');
});

function pressOk(target) {
    const down = win.dispatch('keydown', keyEvent(target, OK));
    const up = win.dispatch('keyup', keyEvent(target, OK));
    return { down, up };
}

test('a text box that gets focus is held read-only, so LG\'s keyboard stays closed', () => {
    box.focus();
    assert.equal(box.readOnly, true);
    assert.equal(box.opened, 0);
});

test('OK on a held box opens the keyboard on release, and does not submit the form', () => {
    box.focus();
    const { down, up } = pressOk(box);
    assert.equal(down.defaultPrevented, true);
    assert.equal(down.propagationStopped, true);
    assert.equal(up.defaultPrevented, true);
    assert.equal(box.readOnly, false);
    assert.equal(box.opened, 1);
    assert.equal(win.document.activeElement, box);
});

test('the box is not held again by its own re-focus', () => {
    box.focus();
    pressOk(box);
    assert.equal(box.readOnly, false);
});

test('OK in a box whose keyboard is already open passes through to the page', () => {
    box.focus();
    pressOk(box);
    const { down, up } = pressOk(box);
    assert.equal(down.defaultPrevented, false);
    assert.equal(up.defaultPrevented, false);
    assert.equal(box.opened, 1);
});

test('leaving a held box without OK makes it editable again', () => {
    box.focus();
    box.blur();
    assert.equal(box.readOnly, false);
});

test('coming back to a box after typing in it holds it again', () => {
    box.focus();
    pressOk(box);
    box.blur();
    box.focus();
    assert.equal(box.readOnly, true);
    assert.equal(box.opened, 1);
});

test('installed twice in one page (the shell can inject its scripts twice), OK still opens the keyboard', () => {
    holdKeyboardUntilOk(win);
    box.focus();
    pressOk(box);
    assert.equal(box.readOnly, false);
    assert.equal(box.opened, 1);
});

test('a box the page made read-only is never made editable', () => {
    const fixed = new FakeInput(win, 'text', true);
    fixed.focus();
    const { down } = pressOk(fixed);
    fixed.blur();
    assert.equal(fixed.readOnly, true);
    assert.equal(down.defaultPrevented, false);
});

test('a checkbox is not a text box: OK on it passes through', () => {
    const checkbox = new FakeInput(win, 'checkbox');
    checkbox.focus();
    const { down } = pressOk(checkbox);
    assert.equal(checkbox.readOnly, false);
    assert.equal(down.defaultPrevented, false);
});

test('arrow keys on a held box are left alone', () => {
    box.focus();
    const down = win.dispatch('keydown', keyEvent(box, ARROW_DOWN));
    assert.equal(down.defaultPrevented, false);
    assert.equal(box.readOnly, true);
});
