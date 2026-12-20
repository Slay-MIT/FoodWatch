/** Whole calories with a thousands separator, e.g. 2,760 (matches onboarding and trends). */
export const kcal = (n: number) => Math.round(n).toLocaleString();
export const grams = (n: number) => (n >= 10 ? `${Math.round(n)} g` : `${Math.round(n * 10) / 10} g`);
export const mg = (n: number) => `${Math.round(n)} mg`;
