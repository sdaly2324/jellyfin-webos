/* exported armFrameInjection */

// Puts the shell's scripts (AppInfo, DeviceInfo, webOS.js = window.NativeShell) into the jellyfin-web frame BEFORE
// jellyfin-web's own scripts run: jellyfin-web reads NativeShell's app name, version, device name and id once, when it
// creates its ApiClient, and its bundles are deferred, so they run just before DOMContentLoaded. Injected at
// DOMContentLoaded, the server saw the TV as "Jellyfin Web <web version>". So the scripts go in as soon as the frame's
// <head> exists; the styles wait for DOMContentLoaded, as they need <body>.
//
// Every page the frame loads gets them, not just the first: a reload, or jellyfin-web's own navigations, load a new
// document with a new window. When only the first page got them, every later page ran as plain "Jellyfin Web" with
// its own device id, and the Dashboard showed the TV twice (2026-12-15).
//
// Call it before setting the frame's src. hooks.scripts(document) and hooks.styles(document) do the injecting.
//
// A frame is armed once. Each Connect from the server picker calls this again for the same frame; it only swaps in
// the new hooks. Arming it anew left the first arming's listeners in place, so every page after a second Connect got
// the scripts twice (every webOS.js listener fired twice; seen on the TV 2026-12-15).
function armFrameInjection(contentFrame, hooks) {
    if (contentFrame.frameInjection) {
        contentFrame.frameInjection.hooks = hooks;
        return;
    }
    var armed = { hooks: hooks };
    contentFrame.frameInjection = armed;

    var timer;
    var scriptsDocument = null;
    var stylesDocument = null;

    function injectScripts(contentDocument) {
        if (scriptsDocument === contentDocument) {
            return;
        }
        scriptsDocument = contentDocument;

        armed.hooks.scripts(contentDocument);
    }

    // The unload listener lives on the page's window, which goes away with the page: add it again for each page.
    function watchWindow() {
        contentFrame.contentWindow.addEventListener('unload', onUnload);
    }

    function onLoad() {
        var contentDocument = contentFrame.contentDocument;

        clearInterval(timer);
        contentDocument.removeEventListener('DOMContentLoaded', onLoad);

        injectScripts(contentDocument);

        if (stylesDocument !== contentDocument) {
            stylesDocument = contentDocument;
            armed.hooks.styles(contentDocument);
        }

        watchWindow();
    }

    function onUnload() {
        // Until the new page replaces it, the frame still holds the old document.
        var oldDocument = contentFrame.contentDocument;

        clearInterval(timer);
        timer = setInterval(function () {
            var contentDocument = contentFrame.contentDocument;

            if (contentDocument === oldDocument) {
                return;
            }

            switch (contentDocument.readyState) {
                case 'loading':
                    // Keep polling until the parser has created <head>.
                    if (!contentDocument.head) {
                        break;
                    }
                    clearInterval(timer);
                    injectScripts(contentDocument);
                    contentDocument.addEventListener('DOMContentLoaded', onLoad);
                    break;

                // In the case of "loading" is not caught
                case 'interactive':
                    onLoad();
                    break;
            }
        }, 0);
    }

    watchWindow();

    // In the case of "loading" and "interactive" are not caught. The frame element outlives its pages, so this one
    // stays for good.
    contentFrame.addEventListener('load', onLoad);
}

if (typeof module !== 'undefined') {
    module.exports = { armFrameInjection: armFrameInjection };
}
