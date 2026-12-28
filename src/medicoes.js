export const arred = (n) => Math.round(n * 100) / 100;

export const contar = (obj, chave) => { obj[chave] = (obj[chave] ?? 0) + 1; };

export function percentis(valores) {
  if (!valores.length) return null;
  const v = Float64Array.from(valores).sort();
  const p = (x) => arred(v[Math.min(v.length - 1, Math.ceil(v.length * x) - 1)]);
  return { min: arred(v[0]), p50: p(0.5), p95: p(0.95), p99: p(0.99), max: arred(v.at(-1)) };
}
