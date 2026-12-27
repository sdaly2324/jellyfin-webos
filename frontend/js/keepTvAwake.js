/* exported keepTvAwake */

// LG's screensaver (its text and clock) comes up when the remote is idle, unless the TV sees full-screen video. Music
// has no video, so it came up over the lyrics page. Before it starts, the TV asks every registered app: ack false
// refuses it, ack true allows it. The call is not documented by LG; Kodi's webOS build uses the same one.
//
// Refused only while music plays AND a screen marked data-keep-tv-awake is showing. jellyfin-web marks its own
// full-screen music screens, so a new one there needs no change here. Everywhere else a still picture could burn into
// the OLED, so the screensaver is allowed.
//
// Runs in the shell (index.html), not in the jellyfin-web frame: the TV takes one registration per client name, and
// refuses a second with "The client is already registered". Registered from the frame, it was lost at the first reload
// (seen on the TV 2026-12-27). The shell never reloads, and looks into the frame at each request.
function keepTvAwake(win) {
    if (typeof win.PalmServiceBridge !== 'function') {
        return;
    }

    var ServiceUri = 'luna://com.webos.service.tvpower/power/';
    var ClientName = 'org.jellyfin.webos';

    // jellyfin-web keeps pages it left in the document, hidden (display: none).
    function isShowing(el) {
        return el.getClientRects().length > 0;
    }

    function isPlaying(audio) {
        return !audio.paused && !audio.ended;
    }

    function shouldKeepAwake() {
        // null while the frame holds a page of another origin
        var page = win.document.getElementById('contentFrame').contentDocument;

        function hasMatch(selector, predicate) {
            return Array.prototype.some.call(page.querySelectorAll(selector), predicate);
        }

        return !!page && hasMatch('[data-keep-tv-awake]', isShowing) && hasMatch('audio', isPlaying);
    }

    function answerRequest(timestamp) {
        new win.PalmServiceBridge().call(ServiceUri + 'responseScreenSaverRequest', JSON.stringify({
            clientName: ClientName,
            ack: !shouldKeepAwake(),
            timestamp: timestamp
        }));
    }

    // Kept on the window so the bridge, and with it the TV's requests, is not garbage collected.
    var bridge = win.keepTvAwakeBridge = new win.PalmServiceBridge();
    bridge.onservicecallback = function (response) {
        var message = JSON.parse(response);
        console.log('[keepTvAwake] ' + response);
        // Only a request to start the screensaver has a timestamp; the registration's own reply has none.
        if (message.timestamp) {
            answerRequest(message.timestamp);
        }
    };
    bridge.call(ServiceUri + 'registerScreenSaverRequest', JSON.stringify({
        subscribe: true,
        clientName: ClientName
    }));
}

if (typeof module !== 'undefined') {
    module.exports = { keepTvAwake: keepTvAwake };
} else {
    keepTvAwake(window);
}
