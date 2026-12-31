/**
 * Chrome live-region tests (no WASM, no jsdom).
 * Drive the exported helpers with a WASM-shaped stub and a #status node.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  announcementFromStatus,
  wasmAssetUrls,
  applyDocumentVisibility,
  applyThemeLive,
  THEME_COLORS,
  themeColorFor,
  applyFullscreenCanvasSize,
  bindFullscreen,
  fitCanvasSize,
  FULLSCREEN_LABELS,
  isFullscreenSupported,
  isStandaloneDisplay,
  syncFullscreenButton,
  bindPlaySurfaceRefocus,
  cycleThemeSelect,
  handleGameKeyDown,
  handleSkipToPlaySurface,
  handleThemeKeyDown,
  hasCommandModifier,
  nextThemeValue,
  themeStatusHint,
  themeValuesFromSelect,
  initialTouchPadVisible,
  refocusPlaySurface,
  shouldAdvanceFrame,
  shouldRefocusAfterBoot,
  syncChromeFromApp,
  writeLiveRegion,
  wasmLoadFailureStatus,
  startPage,
  applySoundChoice,
  boot,
  setBootInstanceLoaderForTests,
  TOUCH_PAD_ACTIONS,
  TOUCH_PAD_DEFAULT_QUERY,
  bindTouchPad,
  createFireHold,
  padIsInert,
  pressPadAction,
  setTouchPadVisible,
  syncTouchPad,
  touchPadFireHold,
} from "./main.js";
import {
  PREFS_STORAGE_KEY,
  applyPrefsToElements,
  hydrateChromePrefs,
  PREFS,
  pageStorage,
  prefsFromSearch,
  searchFromPrefs,
  snapshotPrefs,
  syncPrefs,
  syncShareUrl,
  readStoredPrefs,
  writeStoredPrefs,
  selectHasValue,
} from "./prefs.js";

const html = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "index.html"),
  "utf8"
);

function liveRegion(initial = "") {
  let text = initial;
  let writes = 0;
  return {
    id: "status",
    get textContent() {
      return text;
    },
    set textContent(value) {
      writes += 1;
      text = String(value);
    },
    writeCount() {
      return writes;
    },
  };
}

function canvasTarget() {
  return { closest: () => null };
}

/** Stub of ua571-web `Ua571Web` chrome getters + `KeyD` demo toggle. */
function mockApp(opts = {}) {
  let demo = false;
  let sound = false;
  let hint = null;
  let frames = 0;
  let link = opts.link ?? "LINK OK";
  return {
    frame() {
      frames += 1;
    },
    key_down(code, _repeat) {
      hint = null;
      if (code === "KeyD") {
        demo = !demo;
        hint = demo ? "Demo on" : "Demo off";
      }
      if (code === "KeyM") {
        sound = !sound;
        hint = sound ? "Sound on" : "Sound off";
      }
    },
    get demo_active() {
      return demo;
    },
    get sound_enabled() {
      return sound;
    },
    get should_quit() {
      return false;
    },
    screen_name() {
      return "options";
    },
    status_line() {
      const mode = demo ? "DEMO" : "MANUAL";
      const extra = hint ? ` · ${hint}` : "";
      const audio = sound ? "SND" : "MUTE";
      return `S1 · 500 rds · AUTO-REMOTE · SEARCH · SAFE · ${link} · ${mode} · ${audio}${extra}`;
    },
    frameCount() {
      return frames;
    },
  };
}

test("writeLiveRegion updates only when the text changes", () => {
  const status = liveRegion("OPTIONS · MANUAL");
  assert.equal(writeLiveRegion(status, "OPTIONS · MANUAL"), false);
  assert.equal(status.writeCount(), 0);
  assert.equal(writeLiveRegion(status, "OPTIONS · DEMO · Demo on"), true);
  assert.equal(status.textContent, "OPTIONS · DEMO · Demo on");
  assert.equal(status.writeCount(), 1);
  assert.equal(writeLiveRegion(status, "OPTIONS · DEMO · Demo on"), false);
  assert.equal(status.writeCount(), 1);
});

test("syncChromeFromApp writes #status only when chrome text changes", () => {
  const app = mockApp();
  const status = liveRegion("Loading WebAssembly…");
  const els = { status, demo: { checked: false }, sound: { checked: false } };

  assert.equal(syncChromeFromApp(app, els), true);
  assert.equal(status.writeCount(), 1);
  const first = status.textContent;
  assert.match(first, /^OPTIONS · /);
  assert.equal(app.frameCount(), 1);

  assert.equal(syncChromeFromApp(app, els), false);
  assert.equal(status.textContent, first);
  assert.equal(status.writeCount(), 1);
  assert.equal(app.frameCount(), 2);

  handleGameKeyDown(app, { code: "KeyD", repeat: false, target: canvasTarget() });
  assert.equal(syncChromeFromApp(app, els), true);
  assert.equal(status.writeCount(), 2);
  assert.notEqual(status.textContent, first);
});

test("hidden pauses/mutes; visible resumes without mutating game state", () => {
  const snapshot = { screen: "fire", rounds: 500, sound: true };
  const app = {
    hidden: false,
    soundPref: true,
    set_hidden(hidden) {
      this.hidden = hidden;
    },
    set_sound() {
      this.soundPref = !this.soundPref;
    },
  };
  let running = true;
  const loopCtl = {
    pause() {
      running = false;
    },
    resume() {
      running = true;
    },
  };

  const hidden = applyDocumentVisibility(true, app, loopCtl);
  assert.equal(hidden.paused, true);
  assert.equal(app.hidden, true);
  assert.equal(running, false);
  assert.equal(app.soundPref, true);
  assert.deepEqual(snapshot, { screen: "fire", rounds: 500, sound: true });

  const shown = applyDocumentVisibility(false, app, loopCtl);
  assert.equal(shown.paused, false);
  assert.equal(app.hidden, false);
  assert.equal(running, true);
  assert.equal(app.soundPref, true);
  assert.equal(shouldAdvanceFrame(false), true);
  assert.deepEqual(snapshot, { screen: "fire", rounds: 500, sound: true });
});

test("#status live region includes LINK OK / DOWN / OFFLINE", () => {
  for (const link of ["LINK OK", "LINK DOWN", "OFFLINE"]) {
    const app = mockApp({ link });
    const status = liveRegion("Loading WebAssembly…");
    const els = { status, demo: { checked: false }, sound: { checked: false } };
    syncChromeFromApp(app, els);
    assert.match(status.textContent, new RegExp(link));
    assert.match(status.textContent, /SEARCH/);
    assert.match(status.textContent, /MUTE/);
  }
});

test("announcementFromStatus strips only the rounds segment", () => {
  assert.equal(
    announcementFromStatus("FIRE · S1 · 487 rds · AUTO-REMOTE · SAFE"),
    "FIRE · S1 · AUTO-REMOTE · SAFE",
  );
  assert.equal(announcementFromStatus("LINK DOWN · MANUAL"), "LINK DOWN · MANUAL");
});

test("rounds-only change updates #status but not the announcer", () => {
  let rounds = 500;
  const app = mockApp();
  app.status_line = () => `S1 · ${rounds} rds · SAFE · LINK OK · MANUAL · MUTE`;
  const status = liveRegion("");
  const announce = liveRegion("");
  const els = { status, announce };
  syncChromeFromApp(app, els);
  assert.equal(announce.textContent, "OPTIONS · S1 · SAFE · LINK OK · MANUAL · MUTE");
  assert.equal(announce.writeCount(), 1);
  rounds = 499;
  syncChromeFromApp(app, els);
  assert.match(status.textContent, /499 rds/);
  assert.equal(announce.writeCount(), 1);
  app.status_line = () => `S1 · ${rounds} rds · ARMED · LINK OK · MANUAL · MUTE`;
  syncChromeFromApp(app, els);
  assert.equal(announce.writeCount(), 2);
  assert.match(announce.textContent, /ARMED/);
});

test("#status-announce is the polite live region; #status is not", () => {
  assert.match(html, /id="status-announce"[^>]*role="status"/s);
  assert.match(html, /id="status-announce"[^>]*aria-live="polite"/s);
  assert.doesNotMatch(html, /id="status"\s+class="status"\s+role=/);
  const css = readFileSync(new URL("./style.css", import.meta.url), "utf8");
  assert.match(css, /\.visually-hidden/);
});

test("themeColorFor maps themes, ignores case, falls back to yellow", () => {
  assert.equal(themeColorFor("phosphor"), "#50fa7b");
  assert.equal(themeColorFor("AMBER"), "#ffb000");
  assert.equal(themeColorFor("mono"), "#e0e0e0");
  assert.equal(themeColorFor(""), "#ffee00");
  assert.equal(themeColorFor(undefined), "#ffee00");
  assert.equal(themeColorFor("bogus"), "#ffee00");
});

test("THEME_COLORS matches #theme options and style.css --fg", () => {
  const select = html.match(/<select id="theme">([\s\S]*?)<\/select>/);
  assert.ok(select, "expected #theme select");
  const values = [...select[1].matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(values, Object.keys(THEME_COLORS));
  const css = readFileSync(new URL("./style.css", import.meta.url), "utf8");
  for (const [theme, color] of Object.entries(THEME_COLORS)) {
    const block = css.match(new RegExp(`body\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`));
    assert.ok(block, `style.css block for ${theme}`);
    assert.equal(block[1].match(/--fg:\s*(#[0-9a-f]{6})/i)[1].toLowerCase(), color);
  }
  assert.match(html, /<meta name="theme-color" content="#ffee00"/);
});

test("skip-link in index.html targets the focusable canvas", () => {
  assert.match(html, /class="skip-link"/);
  assert.match(html, /href="#ua571"/);
  assert.match(html, /id="ua571"/);
  assert.match(html, /tabindex="0"/);
  const skipAt = html.indexOf('class="skip-link"');
  const canvasAt = html.indexOf('id="ua571"');
  assert.ok(skipAt >= 0 && skipAt < canvasAt, "skip-link must precede the canvas");
});

test("footer key legend mentions Esc toggle, matching pixel's help text", () => {
  const keysMatch = html.match(/<p class="keys">([\s\S]*?)<\/p>/);
  assert.ok(keysMatch, "expected a .keys legend in index.html");
  const legend = keysMatch[1];
  assert.match(legend, /<kbd>Esc<\/kbd>/);
  assert.match(legend.toLowerCase(), /esc<\/kbd>\s*toggle/);
});

test("footer key legend mentions T theme", () => {
  const keysMatch = html.match(/<p class="keys">([\s\S]*?)<\/p>/);
  assert.ok(keysMatch, "expected a .keys legend in index.html");
  const legend = keysMatch[1];
  assert.match(legend, /<kbd>T<\/kbd>/);
  assert.match(legend.toLowerCase(), /t<\/kbd>\s*theme/);
});

test("theme helpers cycle select options in Theme::ALL order", () => {
  const select = mockThemeSelect("yellow");
  assert.deepEqual(themeValuesFromSelect(select), [
    "yellow",
    "phosphor",
    "amber",
    "mono",
  ]);
  assert.equal(nextThemeValue("yellow", themeValuesFromSelect(select)), "phosphor");
  assert.equal(cycleThemeSelect(select), "phosphor");
  assert.equal(select.value, "phosphor");
  assert.equal(cycleThemeSelect(select), "amber");
  assert.equal(cycleThemeSelect(select), "mono");
  assert.equal(cycleThemeSelect(select), "yellow");
  assert.equal(themeStatusHint("amber"), "THEME AMBER");
  assert.equal(themeStatusHint("mono"), "THEME MONO");
});

test("KeyT cycles theme, persists, and shows THEME hint in #status", () => {
  const select = mockThemeSelect("yellow");
  const storage = memoryStorage();
  const status = liveRegion("OPTIONS · MANUAL");
  const sync = themeSync(select, storage);

  const first = handleThemeKeyDown(
    { code: "KeyT", repeat: false, target: canvasTarget() },
    { select, status, sync }
  );
  assert.deepEqual(first, { theme: "phosphor", hint: "THEME PHOSPHOR" });
  assert.equal(select.value, "phosphor");
  assert.equal(status.textContent, "THEME PHOSPHOR");
  assert.equal(readStoredPrefs(storage).theme, "phosphor");

  const second = handleThemeKeyDown(
    { code: "KeyT", repeat: false, target: canvasTarget() },
    { select, status, sync }
  );
  assert.deepEqual(second, { theme: "amber", hint: "THEME AMBER" });
  assert.equal(status.textContent, "THEME AMBER");

  assert.equal(
    handleThemeKeyDown(
      { code: "KeyT", repeat: true, target: canvasTarget() },
      { select, status, sync }
    ),
    false
  );
  assert.equal(select.value, "amber");

  assert.equal(
    handleThemeKeyDown(
      { code: "KeyT", repeat: false, target: { closest: () => ({}) } },
      { select, status, sync }
    ),
    false
  );
  assert.equal(select.value, "amber");

  assert.equal(
    handleThemeKeyDown(
      { code: "KeyD", repeat: false, target: canvasTarget() },
      { select, status, sync }
    ),
    false
  );

  // Clear the one-shot theme hint so later tests see normal chrome status.
  handleGameKeyDown(mockApp(), {
    code: "KeyD",
    repeat: false,
    target: canvasTarget(),
  });
});

test("hasCommandModifier is true only for Ctrl, Cmd or Alt", () => {
  assert.equal(hasCommandModifier({ code: "KeyF", ctrlKey: true }), true);
  assert.equal(hasCommandModifier({ code: "KeyD", metaKey: true }), true);
  assert.equal(hasCommandModifier({ code: "KeyA", altKey: true }), true);
  assert.equal(hasCommandModifier({ code: "KeyF", shiftKey: true }), false);
  assert.equal(hasCommandModifier({ code: "KeyF" }), false);
  assert.equal(hasCommandModifier(null), false);
});

test("Ctrl/Cmd/Alt + game key is left to the browser", () => {
  const calls = [];
  let prevented = 0;
  const app = { key_down: (code) => calls.push(code) };
  const press = (init) =>
    handleGameKeyDown(app, {
      repeat: false,
      target: canvasTarget(),
      preventDefault() {
        prevented += 1;
      },
      ...init,
    });

  assert.equal(press({ code: "KeyF", ctrlKey: true }), false);
  assert.equal(press({ code: "KeyD", metaKey: true }), false);
  assert.equal(press({ code: "KeyA", altKey: true }), false);
  assert.equal(press({ code: "Space", ctrlKey: true }), false);
  assert.equal(press({ code: "ArrowLeft", metaKey: true }), false);
  assert.deepEqual(calls, []);
  assert.equal(prevented, 0);

  assert.equal(press({ code: "KeyF", shiftKey: true }), true);
  assert.deepEqual(calls, ["KeyF"]);
  assert.equal(press({ code: "KeyF" }), true);
  assert.deepEqual(calls, ["KeyF", "KeyF"]);
});

test("Ctrl/Cmd+D does not toggle demo or touch the share URL", () => {
  const app = mockApp();
  const storage = memoryStorage();
  const loc = mockLocation("", "/");
  const history = mockHistory(loc);
  const status = liveRegion("Loading WebAssembly…");
  const demo = { checked: false };
  const els = { status, demo, sound: { checked: false } };

  assert.equal(
    handleGameKeyDown(app, { code: "KeyD", metaKey: true, target: canvasTarget() }),
    false
  );
  syncChromeFromApp(app, els);
  assert.match(status.textContent, /MANUAL/);
  assert.doesNotMatch(status.textContent, /Demo on/);
  assert.equal(demo.checked, false);
  assert.deepEqual(history.urls, []);
  assert.equal(storage.getItem(PREFS_STORAGE_KEY), null);
});

test("Ctrl/Cmd/Alt + T leaves the theme, storage and history unchanged", () => {
  const select = mockThemeSelect("yellow");
  const storage = memoryStorage();
  const status = liveRegion("OPTIONS · MANUAL");
  const history = mockHistory(mockLocation());
  const loc = mockLocation();
  const deps = { select, status, sync: themeSync(select, storage, loc, history) };

  assert.equal(
    handleThemeKeyDown({ code: "KeyT", ctrlKey: true, target: canvasTarget() }, deps),
    false
  );
  assert.equal(
    handleThemeKeyDown({ code: "KeyT", metaKey: true, target: canvasTarget() }, deps),
    false
  );
  assert.equal(
    handleThemeKeyDown({ code: "KeyT", altKey: true, target: canvasTarget() }, deps),
    false
  );
  assert.equal(select.value, "yellow");
  assert.deepEqual(storage.map, {});
  assert.deepEqual(history.urls, []);
  assert.equal(status.textContent, "OPTIONS · MANUAL");
});

test("applyThemeLive calls set_theme on the live app", () => {
  const calls = [];
  const app = { set_theme: (t) => calls.push(t) };
  assert.equal(applyThemeLive(app, "amber"), true);
  assert.deepEqual(calls, ["amber"]);
});

test("applyThemeLive returns false without an app or set_theme", () => {
  assert.equal(applyThemeLive(null, "amber"), false);
  assert.equal(applyThemeLive({}, "amber"), false);
});

test("skip-link focuses the canvas play surface", () => {
  let focused = false;
  let prevented = false;
  const canvas = {
    id: "ua571",
    focus() {
      focused = true;
    },
  };
  assert.equal(
    handleSkipToPlaySurface(
      {
        preventDefault() {
          prevented = true;
        },
      },
      canvas
    ),
    true
  );
  assert.equal(prevented, true);
  assert.equal(focused, true);
});

test("chrome change/button click refocuses the canvas", () => {
  let focused = 0;
  const canvas = {
    focus() {
      focused += 1;
    },
  };
  const listeners = {};
  const chromeRoot = {
    addEventListener(type, fn) {
      listeners[type] = fn;
    },
    removeEventListener(type) {
      delete listeners[type];
    },
  };

  const unbind = bindPlaySurfaceRefocus(chromeRoot, canvas);
  listeners.change();
  assert.equal(focused, 1);
  listeners.click({ target: { closest: (sel) => (sel === "button" ? {} : null) } });
  assert.equal(focused, 2);
  listeners.click({ target: { closest: () => null } });
  assert.equal(focused, 2, "select/checkbox click must not steal focus early");
  unbind();
  assert.equal(typeof listeners.change, "undefined");
});

function refocusHarness() {
  let focused = 0;
  const canvas = {
    focus() {
      focused += 1;
    },
  };
  const listeners = {};
  const chromeRoot = {
    addEventListener(type, fn) {
      listeners[type] = fn;
    },
    removeEventListener(type) {
      delete listeners[type];
    },
  };
  const unbind = bindPlaySurfaceRefocus(chromeRoot, canvas);
  return { listeners, unbind, count: () => focused };
}

function fakeSelect() {
  return { tagName: "SELECT", closest: (sel) => (sel.includes("select") ? {} : null) };
}

test("keyboard-stepping a SELECT keeps focus; Enter/Escape return it to the canvas", () => {
  const { listeners, count } = refocusHarness();
  const select = fakeSelect();

  listeners.keydown({ key: "ArrowDown", target: select });
  listeners.change({ target: select });
  assert.equal(count(), 0, "arrow-key change must not refocus the canvas");
  listeners.keydown({ key: "ArrowDown", target: select });
  listeners.change({ target: select });
  assert.equal(count(), 0, "a second step still keeps focus on the select");

  listeners.keydown({ key: "Enter", target: select });
  assert.equal(count(), 1);
  listeners.keydown({ key: "Escape", target: select });
  assert.equal(count(), 2);
});

test("SELECT type-ahead and Home/End keep focus too", () => {
  const { listeners, count } = refocusHarness();
  const select = fakeSelect();
  for (const key of ["Home", "End", "PageDown", "a"]) {
    listeners.keydown({ key, target: select });
    listeners.change({ target: select });
  }
  assert.equal(count(), 0);
});

test("a SELECT change with no preceding keydown still refocuses the canvas", () => {
  const { listeners, count } = refocusHarness();
  listeners.change({ target: fakeSelect() });
  assert.equal(count(), 1);
});

test("keyboard state is cleared by a later pointer click", () => {
  const { listeners, count } = refocusHarness();
  const select = fakeSelect();
  listeners.keydown({ key: "ArrowDown", target: select });
  listeners.click({ target: { closest: () => null } });
  listeners.change({ target: select });
  assert.equal(count(), 1);
});

test("non-SELECT keydown and a checkbox change do not affect refocus", () => {
  const { listeners, count } = refocusHarness();
  const checkbox = { tagName: "INPUT", closest: () => ({}) };
  listeners.keydown({ key: "ArrowDown", target: checkbox });
  listeners.change({ target: checkbox });
  assert.equal(count(), 1, "checkbox change still refocuses");
  listeners.click({ target: { closest: (sel) => (sel === "button" ? {} : null) } });
  assert.equal(count(), 2, "button click still refocuses");
});

test("unbind removes the keydown listener", () => {
  const { listeners, unbind } = refocusHarness();
  assert.equal(typeof listeners.keydown, "function");
  unbind();
  assert.equal(typeof listeners.keydown, "undefined");
  assert.equal(typeof listeners.change, "undefined");
  assert.equal(typeof listeners.click, "undefined");
});

test("shouldRefocusAfterBoot skips chrome selects/inputs and allows body, canvas, null", () => {
  const chrome = (tag) => ({ tagName: tag, closest: () => ({}) });
  const plain = (tag) => ({ tagName: tag, closest: () => null });
  assert.equal(shouldRefocusAfterBoot(chrome("SELECT")), false);
  assert.equal(shouldRefocusAfterBoot(chrome("INPUT")), false);
  assert.equal(shouldRefocusAfterBoot(plain("BODY")), true);
  assert.equal(shouldRefocusAfterBoot(plain("CANVAS")), true);
  assert.equal(shouldRefocusAfterBoot(null), true);
});

test("refocusPlaySurface no-ops without a canvas", () => {
  assert.equal(refocusPlaySurface(null), false);
  assert.equal(refocusPlaySurface({}), false);
});

test("Demo on/off appears in #status after key d", () => {
  const app = mockApp();
  const status = liveRegion("Loading WebAssembly…");
  const demo = { checked: false };
  const els = { status, demo, sound: { checked: false } };

  syncChromeFromApp(app, els);
  assert.match(status.textContent, /MANUAL/);
  assert.equal(demo.checked, false);

  handleGameKeyDown(app, { code: "KeyD", repeat: false, target: canvasTarget() });
  syncChromeFromApp(app, els);
  assert.match(status.textContent, /Demo on/);
  assert.match(status.textContent, /DEMO/);
  assert.equal(demo.checked, true);

  handleGameKeyDown(app, { code: "KeyD", repeat: false, target: canvasTarget() });
  syncChromeFromApp(app, els);
  assert.match(status.textContent, /Demo off/);
  assert.match(status.textContent, /MANUAL/);
  assert.doesNotMatch(status.textContent, /Demo on/);
  assert.equal(demo.checked, false);
});

function memoryStorage(seed) {
  const map = { ...(seed || {}) };
  return {
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null;
    },
    setItem(k, v) {
      map[k] = String(v);
    },
    map,
  };
}

function chromeEls(values = {}) {
  return {
    theme: { value: values.theme ?? "yellow" },
    scale: { value: values.scale ?? "3" },
    sound: { checked: values.sound ?? false },
    skipBoot: { checked: values.skipBoot ?? false },
    demo: { checked: values.demo ?? false },
  };
}

function mockLocation(search = "", pathname = "/", hash = "") {
  return { pathname, search, hash };
}

function mockHistory(loc) {
  const hist = {
    state: null,
    urls: [],
    replaceState(state, _title, url) {
      hist.state = state;
      hist.urls.push(String(url));
      const raw = String(url);
      const hashAt = raw.indexOf("#");
      loc.hash = hashAt >= 0 ? raw.slice(hashAt) : "";
      const noHash = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
      const qAt = noHash.indexOf("?");
      loc.pathname = qAt >= 0 ? noHash.slice(0, qAt) : noHash;
      loc.search = qAt >= 0 ? noHash.slice(qAt) : "";
    },
  };
  return hist;
}

/** A `sync` callback for handleThemeKeyDown: one syncPrefs over a theme-only form. */
function themeSync(select, storage, location, history) {
  let last = snapshotPrefs({ els: { theme: select } });
  return () => {
    last = syncPrefs({ els: { theme: select }, storage, location, history }, last);
  };
}

function mockThemeSelect(current = "yellow") {
  const values = ["yellow", "phosphor", "amber", "mono"];
  let value = current;
  return {
    options: values.map((v) => ({ value: v })),
    get value() {
      return value;
    },
    set value(v) {
      value = v;
    },
  };
}

test("syncPrefs round-trips theme/scale/sound/skipBoot", () => {
  const storage = memoryStorage();
  const els = chromeEls({
    theme: "amber",
    scale: "4",
    sound: true,
    skipBoot: true,
    demo: true,
  });
  syncPrefs({ els, storage }, {});
  const stored = readStoredPrefs(storage);
  assert.equal(stored.theme, "amber");
  assert.equal(stored.scale, "4");
  assert.equal(stored.sound, true);
  assert.equal(stored.skipBoot, true);
  assert.equal(stored.demo, undefined);
  assert.doesNotMatch(storage.map[PREFS_STORAGE_KEY], /demo/);
});

test("readStoredPrefs/writeStoredPrefs round-trip systemMode/weaponStatus/iffStatus", () => {
  const storage = memoryStorage();
  writeStoredPrefs(storage, {
    systemMode: "ManOverride",
    weaponStatus: "Armed",
    iffStatus: "Engaged",
  });
  const stored = readStoredPrefs(storage);
  assert.equal(stored.systemMode, "ManOverride");
  assert.equal(stored.weaponStatus, "Armed");
  assert.equal(stored.iffStatus, "Engaged");
});

test("readStoredPrefs ignores a non-string/empty option value", () => {
  const storage = memoryStorage({
    [PREFS_STORAGE_KEY]: JSON.stringify({ systemMode: "", weaponStatus: 5 }),
  });
  const stored = readStoredPrefs(storage);
  assert.equal(stored.systemMode, undefined);
  assert.equal(stored.weaponStatus, undefined);
});

test("touchPad round-trips and keeps other stored keys", () => {
  const storage = memoryStorage();
  writeStoredPrefs(storage, { theme: "amber" });
  writeStoredPrefs(storage, { touchPad: true });
  const stored = readStoredPrefs(storage);
  assert.equal(stored.touchPad, true);
  assert.equal(stored.theme, "amber");
});

test("readStoredPrefs ignores a non-boolean touchPad", () => {
  const storage = memoryStorage({
    [PREFS_STORAGE_KEY]: JSON.stringify({ touchPad: "yes" }),
  });
  assert.equal(readStoredPrefs(storage).touchPad, undefined);
});

test("initialTouchPadVisible: stored choice wins, else pointer query", () => {
  assert.equal(initialTouchPadVisible({ touchPad: false }, true), false);
  assert.equal(initialTouchPadVisible({ touchPad: true }, false), true);
  assert.equal(initialTouchPadVisible({}, true), true);
  assert.equal(initialTouchPadVisible({}, false), false);
});

test("searchFromPrefs never emits a touch pad key", () => {
  assert.equal(searchFromPrefs({ touchPad: true }), "");
});

test("syncPrefs writes options only when a value actually changes", () => {
  const storage = memoryStorage();
  const app = { system_mode: "AutoRemote", weapon_status: "Safe", iff_status: "Search" };
  let last = {};

  last = syncPrefs({ app, storage }, last);
  assert.deepEqual(readStoredPrefs(storage), {
    systemMode: "AutoRemote",
    weaponStatus: "Safe",
    iffStatus: "Search",
  });

  // No change: `last` stays the same object the caller already has.
  const unchanged = syncPrefs({ app, storage }, last);
  assert.equal(unchanged, last);

  app.weapon_status = "Armed";
  last = syncPrefs({ app, storage }, last);
  assert.equal(readStoredPrefs(storage).weaponStatus, "Armed");
  assert.equal(readStoredPrefs(storage).systemMode, "AutoRemote");
});

test("syncPrefs options are a no-op without an app", () => {
  const storage = memoryStorage();
  const last = {};
  assert.equal(syncPrefs({ storage }, last), last);
  assert.equal(storage.map[PREFS_STORAGE_KEY], undefined);
});

test("syncPrefs does nothing when sound and demo are unchanged", () => {
  const storage = memoryStorage();
  let sets = 0;
  const counting = { ...storage, setItem: (k, v) => { sets++; storage.setItem(k, v); } };
  const loc = mockLocation("?sound=1");
  const hist = mockHistory(loc);
  const last = { sound: true, demo: false };
  const app = { sound_enabled: true, demo_active: false };
  assert.equal(syncPrefs({ app, storage: counting, location: loc, history: hist }, last), last);
  assert.equal(syncPrefs({ storage: counting }, last), last);
  assert.equal(sets, 0);
  assert.deepEqual(hist.urls, []);
});

test("syncPrefs stores sound on and adds ?sound=1", () => {
  const storage = memoryStorage();
  const loc = mockLocation("");
  const hist = mockHistory(loc);
  const app = { sound_enabled: true, demo_active: false };
  const next = syncPrefs(
    { app, storage, location: loc, history: hist },
    { sound: false, demo: false }
  );
  assert.deepEqual([next.sound, next.demo], [true, false]);
  assert.equal(readStoredPrefs(storage).sound, true);
  assert.match(loc.search, /sound=1/);
});

test("syncPrefs drops sound from the URL when muted with M", () => {
  const storage = memoryStorage();
  const loc = mockLocation("?sound=1");
  const hist = mockHistory(loc);
  const app = { sound_enabled: false, demo_active: false };
  syncPrefs({ app, storage, location: loc, history: hist }, { sound: true, demo: false });
  assert.equal(readStoredPrefs(storage).sound, false);
  assert.doesNotMatch(loc.search, /sound/);
  assert.equal(loc.search, "");
});

test("syncPrefs drops demo from the URL and never stores it", () => {
  const storage = memoryStorage();
  const loc = mockLocation("?demo=1");
  const hist = mockHistory(loc);
  const app = { sound_enabled: false, demo_active: false };
  const next = syncPrefs(
    { app, storage, location: loc, history: hist },
    { sound: false, demo: true }
  );
  assert.deepEqual([next.sound, next.demo], [false, false]);
  assert.equal(loc.search, "");
  assert.equal(storage.map[PREFS_STORAGE_KEY], undefined);
});

test("failed unlock leaves sound:false stored after the checkbox pref is re-persisted", async () => {
  const storage = memoryStorage();
  const els = chromeEls({ sound: true });
  let last = syncPrefs({ els, storage }, {});
  assert.equal(readStoredPrefs(storage).sound, true);
  const app = {
    sound_enabled: false,
    set_sound(on) { this.sound_enabled = on; },
    unlock_audio: async () => false,
  };
  await applySoundChoice(app, true, { sound: els.sound });
  assert.equal(els.sound.checked, false);
  syncPrefs({ app, els, storage }, last);
  assert.equal(readStoredPrefs(storage).sound, false);
});

test("hydrateChromePrefs restores storage then query params win", () => {
  const storage = memoryStorage();
  writeStoredPrefs(storage, {
    theme: "phosphor",
    scale: "2",
    sound: true,
    skipBoot: true,
  });

  const restored = chromeEls();
  hydrateChromePrefs({ storage, search: "", els: restored });
  assert.equal(restored.theme.value, "phosphor");
  assert.equal(restored.scale.value, "2");
  assert.equal(restored.sound.checked, true);
  assert.equal(restored.skipBoot.checked, true);

  const overridden = chromeEls();
  hydrateChromePrefs({
    storage,
    search: "?theme=mono&scale=4&sound=0&boot=1",
    els: overridden,
  });
  assert.equal(overridden.theme.value, "mono");
  assert.equal(overridden.scale.value, "4");
  assert.equal(overridden.sound.checked, false);
  assert.equal(overridden.skipBoot.checked, false);
});

test("prefsFromSearch only sets keys that are present", () => {
  assert.deepEqual(prefsFromSearch(""), {});
  assert.deepEqual(prefsFromSearch("?demo=1"), { demo: true });
  assert.equal(prefsFromSearch("?sound=1").sound, true);
  assert.equal(prefsFromSearch("?sound=0").sound, false);
  assert.equal(prefsFromSearch("?boot=0").skipBoot, true);
  const els = chromeEls({ theme: "yellow", sound: false });
  applyPrefsToElements({ theme: "amber", sound: true, demo: true }, els);
  assert.equal(els.theme.value, "amber");
  assert.equal(els.sound.checked, true);
  assert.equal(els.demo.checked, true);
  assert.equal(els.scale.value, "3");
});

test("searchFromPrefs omits defaults and round-trips prefsFromSearch", () => {
  assert.equal(searchFromPrefs({}), "");
  assert.equal(
    searchFromPrefs({
      theme: "yellow",
      scale: 3,
      sound: false,
      skipBoot: false,
      demo: false,
    }),
    ""
  );
  assert.equal(searchFromPrefs({ theme: "amber" }), "?theme=amber");
  assert.equal(searchFromPrefs({ scale: 4 }), "?scale=4");
  assert.equal(searchFromPrefs({ sound: true }), "?sound=1");
  assert.equal(searchFromPrefs({ sound: false }), "");
  assert.equal(searchFromPrefs({ skipBoot: true }), "?boot=0");
  assert.equal(searchFromPrefs({ demo: true }), "?demo=1");
  assert.equal(
    searchFromPrefs({
      theme: "mono",
      scale: "4",
      sound: true,
      skipBoot: true,
      demo: true,
    }),
    "?theme=mono&scale=4&sound=1&boot=0&demo=1"
  );

  const share = "?theme=amber&scale=4&sound=1&boot=0&demo=1";
  assert.deepEqual(prefsFromSearch(share), {
    theme: "amber",
    scale: "4",
    sound: true,
    skipBoot: true,
    demo: true,
  });
  assert.equal(searchFromPrefs(prefsFromSearch(share)), share);
  // Inbound `sound=0` means off; outbound omits the muted default.
  assert.equal(prefsFromSearch("?sound=0").sound, false);
  assert.equal(searchFromPrefs(prefsFromSearch("?sound=0")), "");
});

test("KeyT writeback puts theme in the URL and still persists LS", () => {
  const select = mockThemeSelect("yellow");
  const storage = memoryStorage();
  const status = liveRegion("OPTIONS · MANUAL");
  const loc = mockLocation("");
  const hist = mockHistory(loc);

  handleThemeKeyDown(
    { code: "KeyT", repeat: false, target: canvasTarget() },
    { select, status, sync: themeSync(select, storage, loc, hist) }
  );
  assert.equal(select.value, "phosphor");
  assert.equal(readStoredPrefs(storage).theme, "phosphor");
  assert.match(loc.search, /theme=phosphor/);
  assert.equal(hist.urls.length, 1);

  handleGameKeyDown(mockApp(), {
    code: "KeyD",
    repeat: false,
    target: canvasTarget(),
  });
});

test("syncShareUrl writes sound/demo/boot snapshot without rAF or LS demo", () => {
  const storage = memoryStorage();
  syncPrefs({ els: chromeEls({ sound: true, demo: true }), storage }, {});
  assert.equal(readStoredPrefs(storage).demo, undefined);
  assert.doesNotMatch(storage.map[PREFS_STORAGE_KEY], /demo/);
  assert.equal(readStoredPrefs(storage).sound, true);

  const loc = mockLocation("");
  const hist = mockHistory(loc);
  const opts = {
    theme: "yellow",
    scale: 3,
    sound: true,
    skipBoot: false,
    demo: true,
  };
  assert.equal(syncShareUrl(opts, loc, hist), "?sound=1&demo=1");
  assert.equal(loc.search, "?sound=1&demo=1");

  opts.sound = false;
  opts.demo = false;
  assert.equal(syncShareUrl(opts, loc, hist), "");
  assert.equal(loc.search, "");
  assert.equal(readStoredPrefs(storage).demo, undefined);

  opts.skipBoot = true;
  assert.equal(syncShareUrl(opts, loc, hist), "?boot=0");
  assert.match(loc.search, /boot=0/);
  assert.doesNotMatch(loc.search, /sound=/);

  // Unchanged URL must not replaceState again.
  const calls = hist.urls.length;
  assert.equal(syncShareUrl(opts, loc, hist), "?boot=0");
  assert.equal(hist.urls.length, calls);
});

test("URL chrome still wins over LS; later writeback is the new snapshot", () => {
  const storage = memoryStorage();
  writeStoredPrefs(storage, {
    theme: "phosphor",
    scale: "2",
    sound: true,
    skipBoot: true,
  });
  const els = chromeEls();
  hydrateChromePrefs({
    storage,
    search: "?theme=mono&scale=4",
    els,
  });
  assert.equal(els.theme.value, "mono");
  assert.equal(els.scale.value, "4");
  assert.equal(els.sound.checked, true);
  assert.equal(els.skipBoot.checked, true);

  const loc = mockLocation("?theme=mono&scale=4");
  const hist = mockHistory(loc);
  // Hydrated values are the baseline; only the change (sound off) is written.
  const ctx = { els, storage, location: loc, history: hist };
  const seeded = snapshotPrefs(ctx);
  els.sound.checked = false;
  syncPrefs(ctx, seeded);
  assert.equal(loc.search, "?theme=mono&scale=4&boot=0");
  assert.doesNotMatch(loc.search, /sound=/);
  assert.equal(readStoredPrefs(storage).theme, "phosphor");
  assert.equal(readStoredPrefs(storage).sound, false);
  assert.equal(readStoredPrefs(storage).demo, undefined);
});

test("Sound on/off appears in #status after key m once", () => {
  const app = mockApp();
  const status = liveRegion("Loading WebAssembly…");
  const sound = { checked: false };
  const els = { status, demo: { checked: false }, sound };

  syncChromeFromApp(app, els);
  assert.match(status.textContent, /MUTE/);
  assert.doesNotMatch(status.textContent, /Sound on|Sound off/);
  assert.equal(sound.checked, false);
  const writesAfterIdle = status.writeCount();

  handleGameKeyDown(app, { code: "KeyM", repeat: false, target: canvasTarget() });
  syncChromeFromApp(app, els);
  assert.match(status.textContent, /Sound on/);
  assert.match(status.textContent, /SND/);
  assert.equal(sound.checked, true);
  assert.equal(status.writeCount(), writesAfterIdle + 1);

  // Same chrome text is not rewritten every frame (no live-region chatter).
  syncChromeFromApp(app, els);
  syncChromeFromApp(app, els);
  assert.equal(status.writeCount(), writesAfterIdle + 1);

  handleGameKeyDown(app, { code: "KeyM", repeat: false, target: canvasTarget() });
  syncChromeFromApp(app, els);
  assert.match(status.textContent, /Sound off/);
  assert.match(status.textContent, /MUTE/);
  assert.doesNotMatch(status.textContent, /Sound on/);
  assert.equal(sound.checked, false);
});

function installBootDom({ page = false } = {}) {
  const listeners = { keydown: [], keyup: [], visibilitychange: [] };
  const els = {};
  function makeEl(id, extra = {}) {
    const handlers = [];
    const node = {
      id,
      value: extra.value ?? "",
      checked: Boolean(extra.checked),
      textContent: extra.textContent ?? "",
      dataset: {},
      hidden: extra.hidden ?? false,
      href: "",
      focusCount: page ? undefined : 0,
      focus() {
        if (node.focusCount != null) node.focusCount += 1;
      },
      addEventListener(type, fn) {
        if (page) handlers.push({ type, fn });
      },
      removeEventListener() {},
      click() {
        if (!page) return;
        for (const h of handlers) if (h.type === "click") h.fn();
      },
      fire(type) {
        for (const h of handlers) if (h.type === type) h.fn({ target: node });
      },
    };
    els[id] = node;
    return node;
  }
  makeEl("status", { textContent: "Loading WebAssembly…" });
  makeEl("ua571");
  makeEl("theme", { value: "yellow" });
  makeEl("scale", { value: "3" });
  makeEl("demo");
  makeEl("skipBoot");
  makeEl("sound");
  if (page) {
    makeEl("restart");
    makeEl("app-version-wrap", { hidden: true });
    makeEl("app-version");
  }

  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    location: globalThis.location,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  const rafs = [];
  let nextRaf = 1;
  globalThis.document = {
    body: { dataset: {} },
    hidden: false,
    getElementById(id) {
      return els[id] || null;
    },
    querySelector() {
      return null;
    },
    addEventListener(type, fn) {
      if (page) return;
      (listeners[type] ||= []).push(fn);
    },
    removeEventListener(type, fn) {
      if (page) return;
      const list = listeners[type] || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
  };
  globalThis.window = {
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners[type] || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    location: page ? null : undefined,
    history: page ? { replaceState() {}, state: null } : undefined,
  };
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRaf++;
    rafs.push({ id, cb });
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    const i = rafs.findIndex((r) => r.id === id);
    if (i >= 0) rafs.splice(i, 1);
  };
  const out = {
    els,
    listeners,
    rafs,
    restore() {
      const put = (key, value) => {
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
      };
      put("document", prev.document);
      put("window", prev.window);
      put("location", prev.location);
      put("requestAnimationFrame", prev.requestAnimationFrame);
      put("cancelAnimationFrame", prev.cancelAnimationFrame);
    },
  };
  if (page) {
    out.setHost = (hostname) => {
      globalThis.location = {
        hostname,
        search: "",
        pathname: "/",
        hash: "",
      };
      globalThis.window.location = globalThis.location;
    };
  }
  return out;
}

function wasmStandIn(id = 0) {
  const inst = {
    id,
    freed: false,
    keys: [],
    frames: 0,
    free() {
      this.freed = true;
    },
    key_down(code) {
      this.keys.push(code);
    },
    key_up() {},
    frame() {
      this.frames += 1;
    },
    screen_name() {
      return "fire";
    },
    status_line() {
      return "READY";
    },
    get sound_enabled() {
      return false;
    },
    get demo_active() {
      return false;
    },
    get should_quit() {
      return false;
    },
    get system_mode() {
      return "";
    },
    get weapon_status() {
      return "";
    },
    get iff_status() {
      return "";
    },
  };
  return inst;
}

test("overlapping boots free the older instance and leave one key listener pair", async () => {
  const dom = installBootDom();
  const gates = [];
  const instances = [];
  setBootInstanceLoaderForTests(
    () =>
      new Promise((resolve) => {
        const inst = wasmStandIn(instances.length + 1);
        instances.push(inst);
        gates.push(() => resolve(inst));
      })
  );
  try {
    const first = boot();
    const second = boot();
    gates[0]();
    await first;
    assert.equal(instances[0].freed, true);
    assert.equal(dom.listeners.keydown.length, 0);
    gates[1]();
    await second;
    assert.equal(instances[1].freed, false);
    assert.equal(dom.listeners.keydown.length, 1);
    assert.equal(dom.listeners.keyup.length, 1);

    dom.listeners.keydown[0]({
      code: "KeyF",
      repeat: false,
      target: { closest: () => null },
    });
    assert.deepEqual(instances[0].keys, []);
    assert.deepEqual(instances[1].keys, ["KeyF"]);
  } finally {
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("an older boot that finishes last frees its instance and does not stack listeners", async () => {
  const dom = installBootDom();
  const gates = [];
  const instances = [];
  setBootInstanceLoaderForTests(
    () =>
      new Promise((resolve) => {
        const inst = wasmStandIn(instances.length + 1);
        instances.push(inst);
        gates.push(() => resolve(inst));
      })
  );
  try {
    const first = boot();
    const second = boot();
    gates[1]();
    await second;
    assert.equal(instances[1].freed, false);
    assert.equal(dom.listeners.keydown.length, 1);
    gates[0]();
    await first;
    assert.equal(instances[0].freed, true);
    assert.equal(instances[1].freed, false);
    assert.equal(dom.listeners.keydown.length, 1);
    assert.equal(dom.listeners.keyup.length, 1);
    dom.listeners.keydown[0]({
      code: "KeyM",
      repeat: false,
      target: { closest: () => null },
    });
    assert.deepEqual(instances[0].keys, []);
    assert.deepEqual(instances[1].keys, ["KeyM"]);
  } finally {
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("a reboot frees the previous live instance", async () => {
  const dom = installBootDom();
  const instances = [];
  setBootInstanceLoaderForTests(async () => {
    const inst = wasmStandIn(instances.length + 1);
    instances.push(inst);
    return inst;
  });
  try {
    await boot();
    assert.equal(instances[0].freed, false);
    await boot();
    assert.equal(instances[0].freed, true);
    assert.equal(instances[1].freed, false);
  } finally {
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("a single boot focuses the canvas and runs the frame loop", async () => {
  const dom = installBootDom();
  const inst = wasmStandIn(1);
  setBootInstanceLoaderForTests(async () => inst);
  try {
    await boot();
    assert.equal(inst.freed, false);
    assert.equal(dom.els.ua571.focusCount, 1);
    assert.equal(dom.listeners.keydown.length, 1);
    assert.equal(dom.listeners.keyup.length, 1);
    assert.equal(dom.rafs.length, 1);
    dom.rafs[0].cb();
    assert.equal(inst.frames, 1);
    assert.match(dom.els.status.textContent, /FIRE · READY/);
  } finally {
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("the frame loop does not advance while the document is hidden", async () => {
  assert.equal(shouldAdvanceFrame(true), false);
  const dom = installBootDom();
  const inst = wasmStandIn(1);
  setBootInstanceLoaderForTests(async () => inst);
  try {
    await boot();
    dom.rafs[0].cb();
    assert.equal(inst.frames, 1);
    globalThis.document.hidden = true;
    dom.rafs[0].cb();
    assert.equal(inst.frames, 1);
  } finally {
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("a failed boot shows the load-failure status and does not attach game listeners", async () => {
  const dom = installBootDom();
  const errors = [];
  const orig = console.error;
  console.error = (...args) => {
    errors.push(args);
  };
  setBootInstanceLoaderForTests(async () => {
    throw new Error("wasm missing");
  });
  try {
    await boot();
    assert.equal(dom.listeners.keydown.length, 0);
    assert.equal(dom.listeners.keyup.length, 0);
    assert.equal(dom.rafs.length, 0);
    assert.equal(dom.els.ua571.focusCount, 0);
    assert.match(dom.els.status.textContent, /Console did not load/);
    assert.match(dom.els.status.textContent, /Restart/);
    assert.doesNotMatch(dom.els.status.textContent, /build-web\.sh/);
    assert.equal(errors.length, 1);
    assert.doesNotMatch(dom.els.status.textContent, /Loading WebAssembly/);
  } finally {
    console.error = orig;
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

function mockSoundApp(unlock) {
  let sound = false;
  let hint = null;
  return {
    set_sound(on) {
      if (on !== sound) {
        sound = on;
        hint = on ? "Sound on" : "Sound off";
      }
    },
    sound_did_not_start() {
      sound = false;
      hint = "Sound did not start";
    },
    unlock_audio: unlock,
    get sound_enabled() {
      return sound;
    },
    screen_name() {
      return "options";
    },
    get should_quit() {
      return false;
    },
    status_line() {
      const audio = sound ? "SND" : "MUTE";
      return hint ? `S1 · ${audio} · ${hint}` : `S1 · ${audio}`;
    },
  };
}

test("turning sound on keeps Sound on when resume resolves", async () => {
  const app = mockSoundApp(async () => true);
  const status = liveRegion("Loading WebAssembly…");
  const sound = { checked: true };
  const result = await applySoundChoice(app, true, { sound, status });
  assert.equal(result.started, true);
  assert.equal(result.on, true);
  assert.equal(sound.checked, true);
  assert.equal(app.sound_enabled, true);
  assert.match(status.textContent, /Sound on/);
  assert.match(status.textContent, /SND/);
  assert.doesNotMatch(status.textContent, /did not start/);
});

test("AudioContext construction failure leaves sound off", async () => {
  const app = mockSoundApp(async () => false);
  const status = liveRegion("S1 · MUTE");
  const sound = { checked: true };
  await applySoundChoice(app, true, { sound, status });
  assert.equal(sound.checked, false);
  assert.equal(app.sound_enabled, false);
  assert.match(status.textContent, /did not start/i);
  assert.match(status.textContent, /MUTE/);
  assert.doesNotMatch(status.textContent, /Sound on/);
  assert.doesNotMatch(status.textContent, /Sound off/);
});

test("a rejected resume() leaves sound off and says it did not start", async () => {
  const app = mockSoundApp(async () => {
    throw new Error("resume rejected");
  });
  const status = liveRegion("S1 · MUTE");
  const sound = { checked: true };
  await applySoundChoice(app, true, { sound, status });
  assert.equal(sound.checked, false);
  assert.equal(app.sound_enabled, false);
  assert.match(status.textContent, /did not start/i);
  assert.match(status.textContent, /MUTE/);
  assert.doesNotMatch(status.textContent, /Sound on/);
  assert.doesNotMatch(status.textContent, /Sound off/);
});

test("unchecking Sound mutes and shows Sound off", async () => {
  const app = mockSoundApp(async () => true);
  const status = liveRegion("");
  const sound = { checked: true };
  await applySoundChoice(app, true, { sound, status });
  await applySoundChoice(app, false, { sound, status });
  assert.equal(sound.checked, false);
  assert.equal(app.sound_enabled, false);
  assert.match(status.textContent, /Sound off/);
  assert.match(status.textContent, /MUTE/);
  assert.doesNotMatch(status.textContent, /did not start/);
  assert.doesNotMatch(status.textContent, /Sound on/);
});

test("narrow chrome CSS wraps controls at 480px without overflow", () => {
  const css = readFileSync(new URL("./style.css", import.meta.url), "utf8");
  assert.match(css, /@media \(max-width:\s*480px\)/);
  const block = css.split(/@media \(max-width:\s*480px\)/)[1] || "";
  assert.match(block, /overflow-x:\s*hidden/);
  assert.match(block, /#ua571/);
  assert.match(block, /width:\s*100%/);
  assert.match(block, /grid-template-columns/);
  assert.match(block, /\.controls/);
  assert.match(block, /\.status/);
  assert.doesNotMatch(css, /overflow-x:\s*scroll/);
});

test("wasm load failure text is player-facing except on localhost", () => {
  assert.match(html, /id="status"/);
  assert.match(html, /role="status"/);
  assert.equal((html.match(/id="restart"/g) || []).length, 1);

  for (const host of ["ua571.danielendara.com", "example.com", ""]) {
    const text = wasmLoadFailureStatus(host);
    assert.match(text, /Restart/);
    assert.match(text, /did not load/i);
    assert.doesNotMatch(text, /build-web\.sh/);
  }
  for (const host of ["localhost", "127.0.0.1"]) {
    const text = wasmLoadFailureStatus(host);
    assert.match(text, /Restart/);
    assert.match(text, /\.\/scripts\/build-web\.sh/);
  }
});

test("Restart after a failed load calls boot again and success replaces the failure", async () => {
  const dom = installBootDom({ page: true });
  dom.setHost("ua571.danielendara.com");
  let calls = 0;
  const orig = console.error;
  console.error = () => {};
  setBootInstanceLoaderForTests(async () => {
    calls += 1;
    if (calls === 1) throw new Error("wasm missing");
    return wasmStandIn();
  });
  try {
    startPage();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.match(dom.els.status.textContent, /Restart/);
    assert.doesNotMatch(dom.els.status.textContent, /build-web\.sh/);
    assert.equal(calls, 1);

    dom.els.restart.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(calls, 2);
    assert.ok(dom.rafs.length >= 1);
    dom.rafs[dom.rafs.length - 1].cb();
    assert.match(dom.els.status.textContent, /FIRE · READY/);
    assert.doesNotMatch(dom.els.status.textContent, /did not load/i);
    assert.doesNotMatch(dom.els.status.textContent, /Loading WebAssembly/);
  } finally {
    console.error = orig;
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("booted frames do not look up DOM elements again", async () => {
  const dom = installBootDom({ page: true });
  dom.setHost("ua571.danielendara.com");
  setBootInstanceLoaderForTests(async () => wasmStandIn());
  try {
    startPage();
    await new Promise((resolve) => setTimeout(resolve, 0));
    let lookups = 0;
    const getElementById = document.getElementById;
    document.getElementById = (id) => {
      lookups += 1;
      return getElementById(id);
    };
    dom.rafs[dom.rafs.length - 1].cb();
    dom.rafs[dom.rafs.length - 1].cb();
    assert.equal(lookups, 0);
  } finally {
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("startPage + boot: a shared ?theme= link writes nothing on the first frame", async () => {
  const dom = installBootDom({ page: true });
  dom.setHost("ua571.danielendara.com");
  globalThis.location.search = "?theme=green";
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  });
  const replaced = [];
  globalThis.window.history.replaceState = (...args) => replaced.push(args);
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  setBootInstanceLoaderForTests(async () => {
    await gate;
    return wasmStandIn();
  });
  try {
    startPage();
    // Before the wasm app exists only startPage's seed guards the baseline.
    dom.els.sound.fire("change");
    assert.equal(store.has("ua571.chrome"), false, "nothing stored before boot");
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(dom.els.theme.value, "green");
    assert.ok(dom.rafs.length >= 1);
    dom.rafs[dom.rafs.length - 1].cb();
    assert.equal(store.has("ua571.chrome"), false, "nothing stored");
    assert.deepEqual(replaced, [], "URL not rewritten");
    assert.equal(
      [...store.values()].some((v) => v.includes("touchPad")),
      false
    );
  } finally {
    setBootInstanceLoaderForTests(null);
    if (prevStorage) Object.defineProperty(globalThis, "localStorage", prevStorage);
    else delete globalThis.localStorage;
    dom.restore();
  }
});

/* ---------- On-screen touch pad ---------- */

function padApp({ screen = "fire", quit = false } = {}) {
  return {
    screen,
    quit,
    calls: [],
    key_down(code, repeat) {
      this.calls.push(["down", code, repeat]);
    },
    key_up(code) {
      this.calls.push(["up", code]);
    },
    screen_name() {
      return this.screen;
    },
    get should_quit() {
      return this.quit;
    },
  };
}

test("quit ignores game keys without forwarding them to WASM", async () => {
  const dom = installBootDom();
  const inst = padApp({ quit: true });
  setBootInstanceLoaderForTests(async () => inst);
  try {
    await boot();
    for (const code of [
      "Space", "Enter", "Digit3", "KeyA", "KeyR", "KeyD", "KeyM", "KeyF", "KeyO",
      "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
    ]) {
      dom.listeners.keydown[0]({ code, repeat: false, target: canvasTarget() });
    }
    assert.deepEqual(inst.calls, []);
  } finally {
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("quit only restarts on a fresh unmodified Q and keeps chrome preferences", async () => {
  const dom = installBootDom();
  const inst = padApp({ quit: true });
  const restarted = wasmStandIn();
  const loads = [];
  dom.els.theme.options = mockThemeSelect().options;
  dom.els.scale.value = "2";
  dom.els.skipBoot.checked = true;
  const themes = [];
  inst.set_theme = (theme) => themes.push(theme);
  setBootInstanceLoaderForTests(async (opts) => {
    loads.push(opts);
    return loads.length === 1 ? inst : restarted;
  });
  try {
    await boot();
    const keydown = dom.listeners.keydown[0];
    const event = { code: "KeyQ", repeat: false, target: canvasTarget() };
    for (const flags of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      await keydown({ ...event, ...flags });
      assert.equal(loads.length, 1);
    }

    keydown({ ...event, code: "KeyT" });
    assert.deepEqual(themes, ["phosphor"]);
    dom.els.demo.checked = true;
    dom.els.sound.checked = true;
    await keydown(event);
    assert.equal(loads.length, 2);
    assert.deepEqual(loads[1], {
      ...loads[0],
      theme: "phosphor",
      demo: true,
      sound: true,
    });
    dom.rafs[0].cb();
    assert.equal(dom.els.status.textContent, "FIRE · READY");
    assert.deepEqual(inst.calls, []);
  } finally {
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

function fakeTimers() {
  let next = 1;
  const timeouts = new Map();
  const intervals = new Map();
  return {
    setTimeout(fn, ms) {
      const id = next++;
      timeouts.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
    setInterval(fn, ms) {
      const id = next++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    runTimeouts() {
      for (const [id, t] of [...timeouts]) {
        timeouts.delete(id);
        t.fn();
      }
    },
    tickIntervals(n = 1) {
      for (let i = 0; i < n; i++) for (const t of [...intervals.values()]) t.fn();
    },
    pending() {
      return timeouts.size + intervals.size;
    },
  };
}

function padButtonStub(action) {
  const classes = new Set();
  const attrs = {};
  const node = {
    dataset: { padAction: action },
    disabled: false,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      has: (c) => classes.has(c),
    },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => {
      attrs[k] = String(v);
    },
    closest(sel) {
      return sel === "[data-pad-action]" ? node : null;
    },
  };
  return node;
}

function padRootStub(actions = Object.keys(TOUCH_PAD_ACTIONS)) {
  const handlers = {};
  const buttons = Object.fromEntries(actions.map((a) => [a, padButtonStub(a)]));
  return {
    buttons,
    handlers,
    addEventListener(type, fn) {
      handlers[type] = fn;
    },
    removeEventListener(type, fn) {
      if (handlers[type] === fn) delete handlers[type];
    },
    querySelectorAll() {
      return Object.values(buttons);
    },
    querySelector(sel) {
      const m = sel.match(/data-pad-action="(\w+)"/);
      return m ? buttons[m[1]] || null : null;
    },
    fire(type, action, extra = {}) {
      let prevented = false;
      handlers[type]({
        target: buttons[action],
        detail: 1,
        preventDefault() {
          prevented = true;
        },
        ...extra,
      });
      return prevented;
    },
  };
}

test("each pad button dispatches the same key code as its keyboard key", () => {
  assert.deepEqual(TOUCH_PAD_ACTIONS, {
    left: "ArrowLeft",
    right: "ArrowRight",
    up: "ArrowUp",
    down: "ArrowDown",
    fire: "Space",
    arm: "KeyA",
    reload: "KeyR",
    panel: "Escape",
  });
  for (const [action, code] of Object.entries(TOUCH_PAD_ACTIONS)) {
    const app = padApp();
    assert.equal(pressPadAction(app, action), true, action);
    assert.deepEqual(app.calls, [
      ["down", code, false],
      ["up", code],
    ]);
  }
  assert.equal(pressPadAction(padApp(), "bogus"), false);
});

test("pad is inert during POST, after Quit, and before WASM loads", () => {
  for (const app of [padApp({ screen: "boot" }), padApp({ quit: true }), null]) {
    assert.equal(padIsInert(app), true);
    assert.equal(pressPadAction(app, "arm"), false);
    const hold = createFireHold(() => app, fakeTimers());
    assert.equal(hold.start(), false);
    if (app) assert.deepEqual(app.calls, []);
  }
  assert.equal(padIsInert(padApp({ screen: "options" })), false);
});

test("hold-to-fire repeats like key repeat and release always stops it", () => {
  const timers = fakeTimers();
  const app = padApp();
  const hold = createFireHold(() => app, timers);

  assert.equal(hold.start(), true);
  assert.equal(hold.start(), false, "a second pointer does not stack a hold");
  assert.deepEqual(app.calls, [["down", "Space", false]]);

  timers.runTimeouts();
  timers.tickIntervals(3);
  assert.deepEqual(app.calls.slice(1), [
    ["down", "Space", true],
    ["down", "Space", true],
    ["down", "Space", true],
  ]);

  assert.equal(hold.stop(), true);
  assert.equal(timers.pending(), 0);
  assert.deepEqual(app.calls.at(-1), ["up", "Space"]);
  const count = app.calls.length;
  timers.tickIntervals(2);
  assert.equal(app.calls.length, count);
  assert.equal(hold.stop(), false, "stop is idempotent");
});

test("hold-to-fire stops itself when the app goes to POST or Quit mid-hold", () => {
  const timers = fakeTimers();
  const app = padApp();
  const hold = createFireHold(() => app, timers);
  hold.start();
  timers.runTimeouts();
  app.quit = true;
  timers.tickIntervals(1);
  assert.equal(hold.active(), false);
  assert.deepEqual(app.calls.at(-1), ["up", "Space"]);
  assert.equal(timers.pending(), 0);
});

test("pad pointer events: fire holds until pointerup / pointercancel / pointerleave", () => {
  for (const endEvent of ["pointerup", "pointercancel", "pointerleave"]) {
    const timers = fakeTimers();
    const app = padApp();
    const hold = createFireHold(() => app, timers);
    const root = padRootStub();
    const canvas = { focusCount: 0, focus() { this.focusCount += 1; } };
    bindTouchPad(root, { getApp: () => app, canvas, hold });

    assert.equal(root.fire("pointerdown", "fire"), true, "pointerdown prevents focus/selection");
    assert.equal(hold.active(), true);
    assert.equal(root.buttons.fire.classList.has("is-held"), true);

    root.fire(endEvent, "fire");
    assert.equal(hold.active(), false, endEvent);
    assert.equal(root.buttons.fire.classList.has("is-held"), false);
    assert.deepEqual(app.calls.at(-1), ["up", "Space"]);
    assert.equal(canvas.focusCount, 0, "pointer presses leave focus alone");
  }
});

test("pad taps on pointerdown; keyboard click taps and refocuses the canvas; no context menu", () => {
  const app = padApp();
  const hold = createFireHold(() => app, fakeTimers());
  const root = padRootStub();
  const canvas = { focusCount: 0, focus() { this.focusCount += 1; } };
  const unbind = bindTouchPad(root, { getApp: () => app, canvas, hold });

  root.fire("pointerdown", "right");
  root.fire("click", "right", { detail: 1 });
  assert.deepEqual(app.calls, [
    ["down", "ArrowRight", false],
    ["up", "ArrowRight"],
  ], "the pointer's follow-up click does not double-dispatch");

  root.fire("click", "reload", { detail: 0 });
  assert.deepEqual(app.calls.slice(-2), [
    ["down", "KeyR", false],
    ["up", "KeyR"],
  ]);
  assert.equal(canvas.focusCount, 1);

  assert.equal(root.fire("contextmenu", "fire"), true);

  unbind();
  assert.equal(root.handlers.pointerdown, undefined);
});

test("disabled pad buttons ignore pointer presses", () => {
  const app = padApp();
  const root = padRootStub();
  bindTouchPad(root, { getApp: () => app, canvas: null, hold: createFireHold(() => app, fakeTimers()) });
  root.buttons.arm.disabled = true;
  root.fire("pointerdown", "arm");
  assert.deepEqual(app.calls, []);
});

test("syncTouchPad disables the pad while inert and mirrors toggle state", () => {
  const root = padRootStub();
  const app = padApp({ screen: "boot" });
  syncTouchPad(app, root);
  assert.ok(Object.values(root.buttons).every((b) => b.disabled));

  app.screen = "options";
  Object.defineProperty(app, "armed", { value: true });
  syncTouchPad(app, root);
  assert.ok(Object.values(root.buttons).every((b) => !b.disabled));
  assert.equal(root.buttons.panel.getAttribute("aria-pressed"), "true");
  assert.equal(root.buttons.arm.getAttribute("aria-pressed"), "true");

  app.screen = "fire";
  syncTouchPad(app, root);
  assert.equal(root.buttons.panel.getAttribute("aria-pressed"), "false");
  syncTouchPad(null, null);
});

test("setTouchPadVisible toggles the pad and the header aria-pressed", () => {
  const pad = { hidden: true };
  const attrs = {};
  const toggle = { setAttribute: (k, v) => (attrs[k] = v) };
  assert.equal(setTouchPadVisible(pad, toggle, true), true);
  assert.equal(pad.hidden, false);
  assert.equal(attrs["aria-pressed"], "true");
  assert.equal(setTouchPadVisible(pad, toggle, false), false);
  assert.equal(pad.hidden, true);
  assert.equal(attrs["aria-pressed"], "false");
  assert.equal(TOUCH_PAD_DEFAULT_QUERY, "(pointer: coarse)");
});

test("hiding the tab stops a held pad fire", async () => {
  const dom = installBootDom();
  const inst = wasmStandIn(1);
  const released = [];
  inst.key_up = (code) => released.push(code);
  setBootInstanceLoaderForTests(async () => inst);
  try {
    await boot();
    const hold = touchPadFireHold();
    assert.equal(hold.start(), true);
    assert.deepEqual(inst.keys, ["Space"]);
    globalThis.document.hidden = true;
    for (const fn of dom.listeners.visibilitychange) fn();
    assert.equal(hold.active(), false);
    assert.deepEqual(released, ["Space"]);
  } finally {
    touchPadFireHold().stop();
    setBootInstanceLoaderForTests(null);
    dom.restore();
  }
});

test("index.html pad: real buttons for every action, header toggle, below the canvas", () => {
  for (const action of Object.keys(TOUCH_PAD_ACTIONS)) {
    assert.match(html, new RegExp(`<button type="button"[^>]*data-pad-action="${action}"[^>]*aria-label="[^"]+"`));
  }
  assert.match(html, /data-pad-action="panel"[^>]*aria-pressed="false"/);
  assert.match(html, /id="touchPadToggle"[^>]*aria-controls="touch-pad"[^>]*aria-pressed="false"/);
  assert.ok(html.indexOf('id="touch-pad"') > html.indexOf('id="ua571"'));
});

test("pad CSS: 44px targets, touch-action manipulation, no selection, fits 480px", () => {
  const css = readFileSync(new URL("./style.css", import.meta.url), "utf8");
  const pad = css.split(".touch-pad button {")[1] || "";
  assert.match(pad, /min-width:\s*44px/);
  assert.match(pad, /min-height:\s*44px/);
  assert.match(pad, /touch-action:\s*manipulation/);
  assert.match(pad, /user-select:\s*none/);
  assert.match(pad, /-webkit-touch-callout:\s*none/);
  const narrow = css.split(/@media \(max-width:\s*480px\)/)[1] || "";
  assert.match(narrow, /\.touch-pad/);
  assert.doesNotMatch(css, /overflow-x:\s*scroll/);
});

// --- Fullscreen -------------------------------------------------------

function fullscreenButtonStub() {
  const handlers = {};
  const attrs = { "aria-pressed": "false" };
  return {
    hidden: true,
    textContent: "Fullscreen",
    getAttribute(name) {
      return attrs[name] ?? null;
    },
    setAttribute(name, value) {
      attrs[name] = String(value);
    },
    addEventListener(type, fn) {
      handlers[type] = fn;
    },
    removeEventListener(type) {
      delete handlers[type];
    },
    click() {
      handlers.click?.();
    },
  };
}

function fullscreenHarness({ enabled = true, padHidden = true, padHeight = 0, reject = false } = {}) {
  const calls = { request: 0, exit: 0, focus: 0 };
  const docHandlers = {};
  const winHandlers = {};
  const stage = {
    requestFullscreen() {
      calls.request += 1;
      return reject ? Promise.reject(new Error("denied")) : Promise.resolve();
    },
  };
  const doc = {
    fullscreenEnabled: enabled,
    fullscreenElement: null,
    exitFullscreen() {
      calls.exit += 1;
      return Promise.resolve();
    },
    addEventListener(type, fn) {
      docHandlers[type] = fn;
    },
    removeEventListener(type) {
      delete docHandlers[type];
    },
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 1024,
    addEventListener(type, fn) {
      winHandlers[type] = fn;
    },
    removeEventListener(type) {
      delete winHandlers[type];
    },
  };
  const canvas = {
    width: 1920,
    height: 720,
    style: { width: "", height: "" },
    focus() {
      calls.focus += 1;
    },
  };
  const pad = { hidden: padHidden, offsetHeight: padHeight };
  const button = fullscreenButtonStub();
  const enter = () => {
    doc.fullscreenElement = stage;
    docHandlers.fullscreenchange();
  };
  const leave = () => {
    doc.fullscreenElement = null;
    docHandlers.fullscreenchange();
  };
  return { calls, doc, win, stage, canvas, pad, button, docHandlers, winHandlers, enter, leave };
}

test("fitCanvasSize keeps the canvas aspect ratio and the largest fit", () => {
  const canvas = { canvasWidth: 1920, canvasHeight: 720 };
  // Width-bound (4:3 monitor): letterbox top/bottom.
  assert.deepEqual(fitCanvasSize({ ...canvas, viewportWidth: 1280, viewportHeight: 1024 }), {
    width: 1280,
    height: 480,
  });
  // 21:9 ultrawide is still narrower than the 8:3 console, so it's width-bound too.
  assert.deepEqual(fitCanvasSize({ ...canvas, viewportWidth: 3440, viewportHeight: 1440 }), {
    width: 3440,
    height: 1290,
  });
  // Height-bound (wider than 8:3): letterbox left/right.
  assert.deepEqual(fitCanvasSize({ ...canvas, viewportWidth: 2560, viewportHeight: 720 }), {
    width: 1920,
    height: 720,
  });
  // Upscales past the WASM pixel size on big screens (CSS-only, pixelated).
  assert.deepEqual(fitCanvasSize({ ...canvas, viewportWidth: 3840, viewportHeight: 2160 }), {
    width: 3840,
    height: 1440,
  });
  // Phone landscape with the touch pad reserving room below.
  assert.deepEqual(
    fitCanvasSize({ ...canvas, viewportWidth: 844, viewportHeight: 390, reservedHeight: 150 }),
    { width: 640, height: 240 }
  );
  // Degenerate input never produces NaN.
  assert.deepEqual(fitCanvasSize({ ...canvas, viewportWidth: 0, viewportHeight: 800 }), {
    width: 0,
    height: 0,
  });
  assert.deepEqual(
    fitCanvasSize({ ...canvas, viewportWidth: 800, viewportHeight: 100, reservedHeight: 200 }),
    { width: 0, height: 0 }
  );
});

test("Fullscreen button is hidden when the Fullscreen API is unavailable", () => {
  const off = fullscreenHarness({ enabled: false });
  off.button.hidden = false;
  bindFullscreen(off);
  assert.equal(off.button.hidden, true);
  assert.equal(off.docHandlers.fullscreenchange, undefined);

  const noRequest = fullscreenHarness();
  delete noRequest.stage.requestFullscreen;
  assert.equal(isFullscreenSupported(noRequest.doc, noRequest.stage), false);
  bindFullscreen(noRequest);
  assert.equal(noRequest.button.hidden, true);

  const on = fullscreenHarness();
  bindFullscreen(on);
  assert.equal(on.button.hidden, false);
  assert.equal(on.button.getAttribute("aria-pressed"), "false");
  assert.equal(on.button.textContent, FULLSCREEN_LABELS.enter);

  // Missing button (e.g. an older page) is a no-op.
  assert.doesNotThrow(() => bindFullscreen({ ...on, button: null }).refit());
});

test("Fullscreen button requests fullscreen on the stage, exits when active", async () => {
  const h = fullscreenHarness();
  bindFullscreen(h);

  h.button.click();
  assert.equal(h.calls.request, 1);
  assert.equal(h.calls.exit, 0);

  h.enter();
  h.button.click();
  assert.equal(h.calls.exit, 1);

  const denied = fullscreenHarness({ reject: true });
  bindFullscreen(denied);
  denied.button.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(denied.button.getAttribute("aria-pressed"), "false");
  assert.equal(denied.calls.focus, 1, "a refused request still returns focus to the canvas");
});

test("fullscreenchange syncs aria-pressed/label, sizes the canvas, and refocuses it", () => {
  const h = fullscreenHarness();
  bindFullscreen(h);

  h.enter();
  assert.equal(h.button.getAttribute("aria-pressed"), "true");
  assert.equal(h.button.textContent, FULLSCREEN_LABELS.exit);
  assert.equal(h.canvas.style.width, "1280px");
  assert.equal(h.canvas.style.height, "480px");
  assert.equal(h.calls.focus, 1);
  // WASM keeps owning the canvas pixel size.
  assert.equal(h.canvas.width, 1920);
  assert.equal(h.canvas.height, 720);

  // Browser Esc (or any other exit) arrives as the same event.
  h.leave();
  assert.equal(h.button.getAttribute("aria-pressed"), "false");
  assert.equal(h.button.textContent, FULLSCREEN_LABELS.enter);
  assert.equal(h.canvas.style.width, "");
  assert.equal(h.canvas.style.height, "");
  assert.equal(h.calls.focus, 2);
});

test("fullscreen refits on resize and leaves room for an open touch pad", () => {
  const h = fullscreenHarness({ padHidden: false, padHeight: 138 });
  const fullscreen = bindFullscreen(h);

  h.win.innerWidth = 844;
  h.win.innerHeight = 390;
  h.enter();
  // 390 - (138 + 12 gap) = 240 → 640×240.
  assert.equal(h.canvas.style.width, "640px");
  assert.equal(h.canvas.style.height, "240px");

  h.pad.hidden = true;
  fullscreen.refit();
  assert.equal(h.canvas.style.width, "844px");
  assert.equal(h.canvas.style.height, "316px");

  h.win.innerWidth = 1920;
  h.win.innerHeight = 1080;
  h.winHandlers.resize();
  assert.equal(h.canvas.style.width, "1920px");

  // Resizes outside fullscreen never touch the page layout.
  h.leave();
  h.winHandlers.resize();
  assert.equal(h.canvas.style.width, "");

  fullscreen.unbind();
  assert.equal(h.docHandlers.fullscreenchange, undefined);
  assert.equal(h.winHandlers.resize, undefined);
});

test("syncFullscreenButton and applyFullscreenCanvasSize tolerate missing nodes", () => {
  assert.doesNotThrow(() => syncFullscreenButton(null, true));
  assert.doesNotThrow(() => applyFullscreenCanvasSize(null, { active: true }));
});

test("standalone display hides the Fullscreen button and does not request fullscreen", () => {
  const media = fullscreenHarness();
  media.win.matchMedia = (query) => ({ matches: query === "(display-mode: standalone)", media: query });
  media.button.hidden = false;
  bindFullscreen(media);
  assert.equal(isStandaloneDisplay(media.win, {}), true);
  assert.equal(media.button.hidden, true);
  media.button.click();
  assert.equal(media.calls.request, 0);
  assert.equal(media.docHandlers.fullscreenchange, undefined);

  const ios = fullscreenHarness();
  ios.button.hidden = false;
  bindFullscreen({ ...ios, nav: { standalone: true } });
  assert.equal(isStandaloneDisplay(ios.win, { standalone: true }), true);
  assert.equal(ios.button.hidden, true);
  ios.button.click();
  assert.equal(ios.calls.request, 0);

  const browser = fullscreenHarness();
  browser.win.matchMedia = () => ({ matches: false });
  bindFullscreen({ ...browser, nav: { standalone: false } });
  assert.equal(isStandaloneDisplay(browser.win, { standalone: false }), false);
  assert.equal(browser.button.hidden, false);
  browser.button.click();
  assert.equal(browser.calls.request, 1);
});

test("manifest parses, theme matches yellow --fg, and listed icons exist", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.webmanifest"), "utf8"));
  const css = readFileSync(join(dir, "style.css"), "utf8");
  const yellow = css.slice(css.indexOf('body[data-theme="yellow"]'), css.indexOf('body[data-theme="phosphor"]'));
  const fg = yellow.match(/--fg:\s*(#[0-9a-fA-F]{6})/);
  assert.ok(fg, "default yellow theme defines --fg");
  assert.equal(manifest.name.length > 0, true);
  assert.equal(manifest.short_name, "UA 571-C");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.background_color.toLowerCase(), "#000000");
  assert.equal(manifest.theme_color.toLowerCase(), fg[1].toLowerCase());
  assert.equal(manifest.theme_color.toLowerCase(), "#ffee00");

  const icons = manifest.icons;
  assert.ok(icons.some((icon) => icon.sizes === "192x192" && icon.type === "image/png"));
  assert.ok(icons.some((icon) => icon.sizes === "512x512" && icon.type === "image/png" && icon.purpose !== "maskable"));
  assert.ok(
    icons.some(
      (icon) => icon.sizes === "512x512" && icon.type === "image/png" && String(icon.purpose).includes("maskable")
    )
  );
  for (const icon of icons) {
    const file = join(dir, icon.src.replace(/^\//, ""));
    assert.equal(existsSync(file), true, icon.src);
    const png = readFileSync(file);
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    assert.equal(`${w}x${h}`, icon.sizes);
  }

  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest"\s*\/?>/);
  assert.match(html, new RegExp(`<meta name="theme-color" content="${manifest.theme_color}"\\s*\\/?>`));
  assert.match(html, /<link rel="apple-touch-icon" href="apple-touch-icon\.png" sizes="180x180"\s*\/?>/);
  assert.match(html, /<meta name="mobile-web-app-capable" content="yes"\s*\/?>/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes"\s*\/?>/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="black"\s*\/?>/);
  const touch = readFileSync(join(dir, "apple-touch-icon.png"));
  assert.equal(touch.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(touch.readUInt32BE(16), 180);
  assert.equal(touch.readUInt32BE(20), 180);
});

/** @param {string} html */
function* linkElements(html) {
  let i = 0;
  while (i < html.length) {
    const start = html.indexOf("<link", i);
    if (start === -1) break;
    const end = html.indexOf(">", start);
    assert.notEqual(end, -1, "unclosed <link in index.html");
    const tag = html.slice(start, end + 1);
    /** @type {Record<string, string>} */
    const attrs = {};
    for (const m of tag.matchAll(/\s([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attrs[m[1]] = m[2] ?? m[3];
    }
    yield attrs;
    i = end + 1;
  }
}

/** @param {string} svgText */
function assertValidFaviconSvg(svgText) {
  const trimmed = svgText.replace(/^\uFEFF/, "").trim();
  assert.match(trimmed, /^<svg\b/, "favicon root element must be <svg>");
  const openEnd = trimmed.indexOf(">");
  assert.ok(openEnd > 0, "favicon <svg> opening tag");
  const openTag = trimmed.slice(0, openEnd + 1);
  assert.match(openTag, /\bviewBox\s*=\s*["'][^"']+["']/, "favicon <svg> needs viewBox");
}

test("index.html favicon link resolves to a valid SVG under web/", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const iconLink = [...linkElements(html)].find((attrs) => attrs.rel === "icon");
  assert.ok(iconLink, "index.html must declare rel=icon");
  assert.equal(iconLink.type, "image/svg+xml");
  assert.ok(iconLink.href, "icon link needs href");
  assert.equal(iconLink.href.includes("/"), false, "icon href must be site-relative");
  const iconPath = join(dir, iconLink.href);
  assert.equal(existsSync(iconPath), true, iconLink.href);
  assertValidFaviconSvg(readFileSync(iconPath, "utf8"));
});

test("index.html: Fullscreen button in .controls, stage wraps canvas + pad, Esc documented", () => {
  const controls = html.slice(html.indexOf('<div class="controls">'), html.indexOf("</header>"));
  assert.match(controls, /<button id="fullscreenToggle" type="button"[^>]*aria-pressed="false"[^>]*hidden>/);
  const stage = html.slice(html.indexOf('id="console-stage"'), html.indexOf('id="status"'));
  assert.ok(stage.includes('<canvas id="ua571"'));
  assert.ok(stage.includes('id="touch-pad"'));
  assert.match(html, /browser takes the first <kbd>Esc<\/kbd> to exit/);
});


function throwingStorage() {
  return {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
}

test("writeStoredPrefs returns false instead of throwing when setItem throws", () => {
  assert.equal(writeStoredPrefs(throwingStorage(), { theme: "amber" }), false);
  assert.equal(writeStoredPrefs(null, { theme: "amber" }), false);
  assert.equal(writeStoredPrefs(memoryStorage(), { theme: "amber" }), true);
});

test("syncPrefs options still return next when storage throws", () => {
  const app = { system_mode: "ManOverride", weapon_status: "Safe", iff_status: "Search" };
  const next = syncPrefs({ app, storage: throwingStorage() }, {});
  assert.deepEqual(
    [next.systemMode, next.weaponStatus, next.iffStatus],
    ["ManOverride", "Safe", "Search"]
  );
});

test("syncPrefs toggles still return next when storage throws", () => {
  const loc = mockLocation("");
  const app = { sound_enabled: true, demo_active: false };
  const next = syncPrefs(
    { app, storage: throwingStorage(), location: loc, history: mockHistory(loc) },
    { sound: false, demo: false }
  );
  assert.deepEqual([next.sound, next.demo], [true, false]);
});

test("pageStorage returns null when the localStorage getter throws or is missing", () => {
  const fake = memoryStorage();
  assert.equal(pageStorage({ get localStorage() { throw new Error("SecurityError"); } }), null);
  assert.equal(pageStorage({ localStorage: fake }), fake);
  assert.equal(pageStorage({}), null);
});

test("hydrateChromePrefs ignores unknown theme/scale values", () => {
  const els = {
    theme: mockThemeSelect("yellow"),
    scale: { options: [{ value: "2" }, { value: "3" }, { value: "4" }], value: "3" },
  };
  hydrateChromePrefs({ storage: memoryStorage(), search: "?theme=green&scale=5", els });
  assert.equal(els.theme.value, "yellow");
  assert.equal(els.scale.value, "3");
  hydrateChromePrefs({ storage: memoryStorage(), search: "?theme=AMBER&scale=4", els });
  assert.equal(els.theme.value, "amber");
  assert.equal(els.scale.value, "4");
});

test("hydrateChromePrefs: bogus stored theme stays default; valid stored survives bad query", () => {
  const els = { theme: mockThemeSelect("yellow") };
  const bad = memoryStorage();
  writeStoredPrefs(bad, { theme: "bogus" });
  hydrateChromePrefs({ storage: bad, search: "", els });
  assert.equal(els.theme.value, "yellow");
  const ok = memoryStorage();
  writeStoredPrefs(ok, { theme: "phosphor" });
  hydrateChromePrefs({ storage: ok, search: "?theme=green", els });
  assert.equal(els.theme.value, "phosphor");
});

test("selectHasValue", () => {
  const sel = { options: [{ value: "a" }] };
  assert.equal(selectHasValue(sel, "a"), true);
  assert.equal(selectHasValue(sel, "b"), false);
  assert.equal(selectHasValue({}, "x"), true);
  assert.equal(selectHasValue(null, "x"), false);
});

test("prefs.js imports with no DOM globals and main.js re-exports it", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const prefsUrl = pathToFileURL(join(here, "prefs.js")).href;
  // Fresh process: no window/document exist, so any module-level DOM access throws.
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `if (typeof window !== "undefined" || typeof document !== "undefined") process.exit(2);
       await import(${JSON.stringify(prefsUrl)});`,
    ],
    { stdio: "pipe" }
  );
  assert.equal(PREFS_STORAGE_KEY, "ua571.chrome");
  assert.equal(typeof pageStorage, "function");
});

// ---- PREFS table guardrails ----

/**
 * Per PREFS key: a non-default form/app state to drive through `read`, and where
 * it must persist. Declared here too (not derived from PREFS) so flipping a
 * `store`/`url` flag in PREFS fails instead of silently skipping the check.
 */
const EXPECTED = {
  theme: { ctx: { els: { theme: { value: "amber" } } }, store: true, url: true },
  scale: { ctx: { els: { scale: { value: "4" } } }, store: true, url: true },
  sound: { ctx: { app: { sound_enabled: true } }, store: true, url: true },
  skipBoot: { ctx: { els: { skipBoot: { checked: true } } }, store: true, url: true },
  demo: { ctx: { app: { demo_active: true } }, store: false, url: true },
  touchPad: { ctx: { touchPad: true }, store: true, url: false },
  systemMode: { ctx: { app: { system_mode: "ManOverride" } }, store: true, url: false },
  weaponStatus: { ctx: { app: { weapon_status: "Armed" } }, store: true, url: false },
  iffStatus: { ctx: { app: { iff_status: "Off" } }, store: true, url: false },
};

test("every PREFS key round-trips through syncPrefs to its storage and URL", () => {
  for (const [key, def] of Object.entries(PREFS)) {
    const want = EXPECTED[key];
    assert.ok(want, `pref "${key}" has no EXPECTED entry in web/main.test.js; add one`);
    const storage = memoryStorage();
    const loc = mockLocation("");
    const ctx = { ...want.ctx, storage, location: loc, history: mockHistory(loc) };
    const value = def.read(ctx);
    assert.notEqual(value, undefined, `pref "${key}" sample reads undefined`);
    assert.notEqual(value, def.default, `pref "${key}" sample is its default`);
    const next = syncPrefs(ctx, {});
    assert.equal(next[key], value);
    if (want.store) {
      assert.equal(
        readStoredPrefs(storage)[key],
        value,
        `pref "${key}" did not round-trip through storage; wire it in PREFS in web/prefs.js`
      );
    }
    if (want.url) {
      assert.equal(
        prefsFromSearch(searchFromPrefs(next))[key],
        value,
        `pref "${key}" did not round-trip through url; wire it in PREFS in web/prefs.js`
      );
    }
  }
  assert.deepEqual(Object.keys(EXPECTED), Object.keys(PREFS));
});

test("no side doors: prefs are persisted only via syncPrefs()", async () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const prefs = await import(pathToFileURL(join(here, "prefs.js")).href);
  const msg = "persist prefs only via syncPrefs() in web/prefs.js";
  assert.deepEqual(
    Object.keys(prefs).filter((k) => /^persist/.test(k)),
    [],
    msg
  );
  const main = readFileSync(join(here, "main.js"), "utf8");
  assert.doesNotMatch(main, /\bwriteStoredPrefs\b/, msg);
});

test("syncPrefs seeded from a shared link writes nothing and leaves the URL alone", () => {
  const storage = memoryStorage();
  const loc = mockLocation("?theme=green");
  const hist = mockHistory(loc);
  const els = chromeEls();
  hydrateChromePrefs({ storage, search: loc.search, els });
  const ctx = { els, storage, location: loc, history: hist };
  const seeded = snapshotPrefs(ctx);
  assert.equal(syncPrefs(ctx, seeded), seeded);
  assert.deepEqual(storage.map, {});
  assert.deepEqual(hist.urls, []);

  hydrateChromePrefs({ storage, search: "?theme=amber&sound=1", els: (ctx.els = chromeEls({ theme: "yellow" })) });
  const shared = snapshotPrefs(ctx);
  assert.equal(shared.theme, "amber");
  assert.equal(syncPrefs(ctx, shared), shared);
  assert.deepEqual(storage.map, {});
  assert.deepEqual(hist.urls, []);
});

test("syncPrefs never writes an unchosen touchPad", () => {
  const storage = memoryStorage();
  const els = chromeEls();
  let last = snapshotPrefs({ els });
  els.theme.value = "amber";
  last = syncPrefs({ els, storage }, last);
  assert.equal(readStoredPrefs(storage).theme, "amber");
  assert.equal("touchPad" in readStoredPrefs(storage), false);
  syncPrefs({ els, storage, touchPad: false }, last);
  assert.equal(readStoredPrefs(storage).touchPad, false);
});

test("syncPrefs reads sound/demo from the checkboxes when there is no app", () => {
  const storage = memoryStorage();
  const loc = mockLocation("");
  const els = chromeEls();
  const last = snapshotPrefs({ els });
  els.sound.checked = true;
  els.demo.checked = true;
  syncPrefs({ els, storage, location: loc, history: mockHistory(loc) }, last);
  assert.equal(readStoredPrefs(storage).sound, true);
  assert.equal(loc.search, "?sound=1&demo=1");
});

// Regression golden for syncPrefs.
const GOLDEN = [
  {
    name: "defaults",
    els: chromeEls(),
    app: { system_mode: "ManOverride", weapon_status: "Safe", iff_status: "Search" },
    stored:
      '{"theme":"yellow","scale":"3","sound":false,"skipBoot":false,"systemMode":"ManOverride","weaponStatus":"Safe","iffStatus":"Search"}',
    search: "",
  },
  {
    name: "everything non-default",
    els: chromeEls({ theme: "amber", scale: "4", sound: true, skipBoot: true, demo: true }),
    app: {
      system_mode: "AutoRemote",
      weapon_status: "Armed",
      iff_status: "Off",
      sound_enabled: true,
      demo_active: true,
    },
    stored:
      '{"theme":"amber","scale":"4","sound":true,"skipBoot":true,"systemMode":"AutoRemote","weaponStatus":"Armed","iffStatus":"Off"}',
    search: "?theme=amber&scale=4&sound=1&boot=0&demo=1",
  },
  {
    name: "M and D toggles",
    els: chromeEls(),
    app: {
      system_mode: "ManOverride",
      weapon_status: "Safe",
      iff_status: "Search",
      sound_enabled: true,
      demo_active: true,
    },
    stored:
      '{"theme":"yellow","scale":"3","sound":true,"skipBoot":false,"systemMode":"ManOverride","weaponStatus":"Safe","iffStatus":"Search"}',
    search: "?sound=1&demo=1",
  },
];

for (const g of GOLDEN) {
  test(`stored JSON and share URL are byte-identical to main: ${g.name}`, () => {
    const storage = memoryStorage();
    const loc = mockLocation("");
    const hist = mockHistory(loc);
    // Form-owned values first, then the live app, like boot -> frame loop.
    const last = syncPrefs({ els: g.els, storage, location: loc, history: hist }, {});
    syncPrefs({ app: g.app, els: g.els, storage, location: loc, history: hist }, last);
    assert.equal(storage.map[PREFS_STORAGE_KEY], g.stored);
    assert.equal(loc.search, g.search);
  });
}

test("wasmAssetUrls puts the same v= on glue and wasm URLs", () => {
  const u = wasmAssetUrls("abc123", "https://example.test/app/main.js");
  assert.equal(u.glue, "https://example.test/app/pkg/ua571_web.js?v=abc123");
  assert.equal(u.wasm, "https://example.test/app/pkg/ua571_web_bg.wasm?v=abc123");
});
