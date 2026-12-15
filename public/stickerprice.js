// Sticker order catalog and price math, shared by the partner Worker (the price it stores) and the
// partner admin (the price a shop sees before it sends the request). One table, one formula.
// BASE_CENTS are our estimated printer cost per sticker, not a vendor quote: confirm them against the
// printer's real price list before any order is charged. The markup is a separate, configurable number
// (STICKER_MARKUP_PCT on the partner Worker; DEFAULT_MARKUP_PCT when unset).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GCMStickerPrice = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const PRODUCTS = {
    vinyl: { label: 'Outdoor vinyl', blurb: 'Weatherproof vinyl with a matte laminate. Good for 3 to 5 years outside.', factor: 1 },
    reflective: { label: 'Reflective vinyl', blurb: 'Lights up in headlights, so the cart number reads at night.', factor: 1.6 },
  };
  // Inches, square with rounded corners.
  const SIZES = {
    '2x2': { label: '2 x 2 in', inches: 2 },
    '3x3': { label: '3 x 3 in', inches: 3 },
    '4x4': { label: '4 x 4 in', inches: 4 },
  };
  // Copies of each design (one design per QR link or cart).
  const COPIES = [1, 2, 5, 10, 25, 50];
  const MIN_TOTAL = 10;
  const MAX_TOTAL = 5000;
  // Unit cost in cents by total sticker count in the order. A row applies from its min up.
  const BREAKS = [10, 50, 100, 250, 500];
  const BASE_CENTS = {
    '2x2': [120, 70, 52, 38, 30],
    '3x3': [180, 110, 80, 58, 45],
    '4x4': [250, 150, 110, 80, 62],
  };
  const DEFAULT_MARKUP_PCT = 30;
  const MAX_MARKUP_PCT = 300;

  /** A markup percent from config: a number 0 to 300, else the default. */
  function markupPct(raw) {
    if (raw === undefined || raw === null || String(raw).trim() === '') return DEFAULT_MARKUP_PCT;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > MAX_MARKUP_PCT) return DEFAULT_MARKUP_PCT;
    return Math.round(n * 100) / 100;
  }

  function breakIndex(total) {
    let i = 0;
    for (let k = 0; k < BREAKS.length; k++) if (total >= BREAKS[k]) i = k;
    return i;
  }

  /**
   * Price for one order. opts: { product, size, copies, designs, markup_pct }.
   * Returns { quote } or { error } (a sentence a shop owner understands).
   */
  function quote(opts) {
    const o = opts || {};
    const p = PRODUCTS[o.product];
    if (!p) return { error: 'Pick a sticker type' };
    if (!SIZES[o.size]) return { error: 'Pick a sticker size' };
    const copies = Number(o.copies);
    if (!COPIES.includes(copies)) return { error: 'Pick how many copies of each sticker' };
    const designs = Number(o.designs);
    if (!Number.isInteger(designs) || designs < 1) return { error: 'Pick at least one QR code or cart to print' };
    const total = copies * designs;
    if (total < MIN_TOTAL) return { error: 'Sticker orders start at ' + MIN_TOTAL + ' stickers. Pick more carts or more copies.' };
    if (total > MAX_TOTAL) return { error: 'That is more than ' + MAX_TOTAL + ' stickers. Email us for a bigger run.' };
    const unit = Math.round(BASE_CENTS[o.size][breakIndex(total)] * p.factor);
    const base = unit * total;
    const pct = markupPct(o.markup_pct);
    const markup = Math.round(base * pct / 100);
    return { quote: {
      product: o.product, size: o.size, copies, designs, total_stickers: total,
      unit_cost_cents: unit, base_cents: base, markup_pct: pct, markup_cents: markup, total_cents: base + markup,
      unit_price_cents: Math.round((base + markup) / total),
    } };
  }

  function dollars(cents) {
    const n = Math.round(Number(cents) || 0);
    return '$' + (n / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  /** What the admin needs to draw the picker. markup is the effective percent. */
  function catalog(markup) {
    return {
      products: Object.entries(PRODUCTS).map(([id, p]) => ({ id, label: p.label, blurb: p.blurb })),
      sizes: Object.entries(SIZES).map(([id, s]) => ({ id, label: s.label, inches: s.inches })),
      copies: COPIES.slice(), min_total: MIN_TOTAL, markup_pct: markupPct(markup),
    };
  }

  return { PRODUCTS, SIZES, COPIES, MIN_TOTAL, MAX_TOTAL, BREAKS, BASE_CENTS, DEFAULT_MARKUP_PCT, MAX_MARKUP_PCT, markupPct, quote, dollars, catalog };
});
