/** Sizes offered wherever sizes are picked by hand — one alpha row, one numeric. */
export const SIZE_PRESETS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '26', '28', '30', '32', '34', '36', '38', '40'];

/** Compares sizes by meaning: `XXL` and `2XL` are one size. */
export const sizeKey = (size: string): string =>
  size.trim().toUpperCase().replace(/^X{2,}(?=[SL]$)/, (x) => `${x.length}X`);

const rank = (size: string): number => {
  const i = SIZE_PRESETS.findIndex((p) => sizeKey(p) === sizeKey(size));
  return i < 0 ? SIZE_PRESETS.length : i;
};
export const bySize = (a: { size: string }, b: { size: string }): number => rank(a.size) - rank(b.size);

/** A new size's SKU, shaped like the style's other sizes: `X_32` → `X_34`; `CODE-34` when none end in their size. */
export function sizeSku(siblings: { sku: string; size: string }[], code: string, size: string): string {
  const like = siblings.find((s) => s.size && s.sku.toUpperCase().endsWith(s.size.toUpperCase()));
  return like ? `${like.sku.slice(0, -like.size.length)}${size}` : `${code}-${size}`;
}
