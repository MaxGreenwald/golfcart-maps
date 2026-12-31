// Printable rack cards (4 x 9 in) and dash placards (5 x 7 in) for partner shops: the shop's name,
// logo and color, one QR code, and the main cart rules for the shop's town, taken only from the
// region rule data (public/data/rules.json plus the region's own rule in regions.json, through
// public/roadrule.js ruleFor, the same rule the shop's /p/ page uses). No rule text is made up:
// each line maps to one field, and the law cited is the data's own cite.
import roadrule from '../public/roadrule.js';

export const PRINT_KINDS = {
  rack_card: { label: 'Rack card', w: 4, h: 9 },
  placard: { label: 'Dash placard', w: 5, h: 7 },
};

/** The first clause of a cite ("S.C. Code 56-2-90 (2025 Act ...)" reads "S.C. Code 56-2-90"). */
export function shortCite(cite) {
  const s = String(cite || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const cut = s.split(/\s*[(:;]\s*/)[0].trim();
  return cut.length > 90 ? cut.slice(0, 87).replace(/\s+\S*$/, '') + '...' : cut;
}

/**
 * Rule lines for print. Returns { known, vehicle, who, lines, cite, url, state }.
 * Only these fields make a line: not_street_legal, max_posted, designated_only, daylight_only,
 * radius_mi, cross (false). The last line is always the signs and not-legal-advice reminder.
 */
export function printRules({ rules, region, vehicle }) {
  const veh = vehicle === 'lsv' ? 'lsv' : 'golf_cart';
  const known = !!(rules && region && rules[region.state]);
  const who = veh === 'lsv' ? 'Street-legal LSVs' : 'Golf carts';
  const lines = [];
  if (!known) {
    lines.push('Stay on the green roads on the map. They are the legal ones for your cart.');
    lines.push('Posted signs always take precedence. This is not legal advice.');
    return { known, vehicle: veh, who, lines, cite: '', url: '', state: '' };
  }
  const R = roadrule.ruleFor(rules, region, veh);
  const max = +R.max_posted;
  if (R.not_street_legal) lines.push('Plain golf carts are not allowed on public roads here. Cart paths only.');
  else if (max > 0) lines.push(who + ' may drive on roads posted ' + max + ' mph or less.');
  if (!R.not_street_legal && R.designated_only) lines.push('Only designated cart routes and cart paths.');
  if (!R.not_street_legal && R.daylight_only) lines.push('Daylight hours only.');
  if (!R.not_street_legal && +R.radius_mi > 0) lines.push('Stay within ' + (+R.radius_mi) + ' miles of where the cart is registered.');
  if (!R.not_street_legal && R.cross === false && max > 0) lines.push('Do not drive across roads posted over ' + max + ' mph.');
  lines.push('The green roads on the map are the legal ones. Scan the code to see them.');
  lines.push('Posted signs always take precedence. This is not legal advice.');
  const st = rules[region.state] || {};
  return { known, vehicle: veh, who, lines, cite: shortCite(R.cite), url: /^https:\/\//.test(String(R.url || '')) ? R.url : '', state: st.name || region.state || '' };
}
