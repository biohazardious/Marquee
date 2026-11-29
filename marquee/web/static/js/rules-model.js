/* The rules the Selection page owns -- what kinds of game the library takes, as
   opposed to where things are -- and whether the ones on screen differ from the
   saved ones. Imports nothing, so node can test it. */

export const RULE_KEYS = [
  'parents_only', 'preferred_regions', 'allow_mature', 'console_mame_version',
  'cabinet_controls', 'max_buttons', 'cabinet_screen',
];

const sorted = (list) => JSON.stringify([...(list || [])].sort());

const SAME = {
  // The one list whose order matters: it is which version one game one ROM keeps.
  preferred_regions: (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []),
  cabinet_controls: (a, b) => sorted(a) === sorted(b),
  parents_only: (a, b) => Boolean(a) === Boolean(b),
  allow_mature: (a, b) => Boolean(a) === Boolean(b),
  max_buttons: (a, b) => Number(a || 0) === Number(b || 0),
};

const text = (a, b) => (a ?? '') === (b ?? '');

/* Only the keys `now` reports: a rule that is not on screen has not changed. */
export function changedRules(saved, now) {
  return RULE_KEYS.some((key) => now[key] !== undefined
    && !(SAME[key] || text)(saved[key], now[key]));
}
