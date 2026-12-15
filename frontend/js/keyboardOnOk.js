/* exported holdKeyboardUntilOk */

// LG's on-screen keyboard swallows the first key typed when it opened because a text box got focus from an arrow
// press (focus moves on the arrow's keydown, so the keyboard opens with the arrow still held and its release lands in
// the keyboard). Opened with OK, it types every key. Measured on webOS 25 (2026-12-15): arrowing into the login boxes
// lost the first press every time; OK on a focused box never did, and the swallowed press never reached the page.
//
// So a text box that gets focus is held read-only, which keeps LG's keyboard closed, until OK is released on it: then
// it is made editable and focused again, and the keyboard opens with no button held. Arrowing past the boxes no longer
// pops the keyboard either. OK is kept from the page while the box is held, or it would submit the form.
//
// Installs once per page, should the script ever run twice in one (the shell did inject it twice before sean.6): a
// second copy would hold the box again as the first one re-focuses it, so OK would never open the keyboard.
function holdKeyboardUntilOk(win) {
    if (win.keyboardOnOkInstalled) {
        return;
    }
    win.keyboardOnOkInstalled = true;

    var OK = 13;
    var TextTypes = ['text', 'password', 'search', 'email', 'number', 'tel', 'url'];
    var held = null;
    var opening = false;

    function isTextBox(el) {
        return !!el && el.tagName === 'INPUT' && TextTypes.indexOf(el.type) !== -1;
    }

    function release() {
        held.readOnly = false;
        held = null;
    }

    function isOkOnHeldBox(e) {
        return e.keyCode === OK && held !== null && win.document.activeElement === held;
    }

    function stopKey(e) {
        e.preventDefault();
        e.stopPropagation();
    }

    win.addEventListener('focusin', function (e) {
        var el = e.target;
        if (opening || !isTextBox(el) || el.readOnly) {
            return;
        }
        el.readOnly = true;
        held = el;
    }, true);

    win.addEventListener('focusout', function (e) {
        if (!opening && e.target === held) {
            release();
        }
    }, true);

    win.addEventListener('keydown', function (e) {
        if (isOkOnHeldBox(e)) {
            stopKey(e);
        }
    }, true);

    win.addEventListener('keyup', function (e) {
        if (!isOkOnHeldBox(e)) {
            return;
        }
        stopKey(e);
        var box = held;
        release();
        opening = true;
        box.blur();
        box.focus();
        opening = false;
    }, true);
}

if (typeof module !== 'undefined') {
    module.exports = { holdKeyboardUntilOk: holdKeyboardUntilOk };
} else {
    holdKeyboardUntilOk(window);
}
