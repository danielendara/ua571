import { always, eventually, now } from '@antithesishq/bombadil';
import { extract } from '@antithesishq/bombadil/browser';

export * from '@antithesishq/bombadil/browser/defaults';

// Matches THEME_COLORS in main.js (the browser-chrome colour for each theme).
const themeColors: Record<string, string> = {
  yellow: '#ffee00',
  phosphor: '#50fa7b',
  amber: '#ffb000',
  mono: '#e0e0e0',
};

const view = extract((state) => {
  const doc = state.document;
  const themeSelect = doc.getElementById('theme') as HTMLSelectElement | null;
  const themeMeta = doc.querySelector('meta[name="theme-color"]');
  const pad = doc.getElementById('touch-pad');
  const padToggle = doc.getElementById('touchPadToggle');
  const overview = doc.getElementById('sentry-overview');
  const units = Array.from(doc.querySelectorAll('#sentry-overview .sentry-unit'));
  return {
    theme: {
      selected: themeSelect?.value ?? '',
      page: doc.body.dataset.theme ?? '',
      chromeColor: themeMeta?.getAttribute('content') ?? '',
    },
    pad: pad && {
      hidden: pad.hasAttribute('hidden'),
      togglePressed: padToggle?.getAttribute('aria-pressed') ?? '',
    },
    sentry: overview && {
      hidden: overview.hasAttribute('hidden'),
      unitCount: units.length,
      selectedCount: units.filter((unit) => unit.getAttribute('aria-pressed') === 'true').length,
    },
  };
});

function themeChromeMatchesSelect(): boolean {
  const { selected, page, chromeColor } = view.current.theme;
  return page === selected && chromeColor === themeColors[selected];
}

function touchPadMatchesToggle(): boolean {
  const { pad } = view.current;
  return !pad || pad.togglePressed === String(!pad.hidden);
}

function sentryRowHasAtMostOneSelection(): boolean {
  const { sentry } = view.current;
  return !sentry || (sentry.unitCount === 4 && sentry.selectedCount <= 1);
}

// Operators see the page recoloured to the theme they picked: body theme and the
// browser-chrome colour follow the Theme select (a hotkey change repaints right away).
export const themeChromeFollowsSelect = always(
  now(themeChromeMatchesSelect).or(eventually(themeChromeMatchesSelect).within(1, 'seconds')),
);

// The Touch pad button always says whether the pad is open.
export const touchPadToggleMatchesPad = always(touchPadMatchesToggle);

// The sentry overview always shows four units and never marks two as selected at once.
export const sentryRowSelectsAtMostOne = always(sentryRowHasAtMostOneSelection);
