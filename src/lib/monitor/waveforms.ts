/**
 * Ondas de um monitor multiparamétrico, normalizadas em -1..1, em função da fase do ciclo (0..1).
 * Usadas só na animação da página inicial (desenho, não dado clínico).
 */
const g = (x: number, mu: number, sigma: number) => Math.exp(-((x - mu) ** 2) / (2 * sigma * sigma));
const clamp = (v: number) => Math.max(-1, Math.min(1, v));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** ECG derivação II: P, QRS e T. */
export function ecg(phase: number): number {
  const x = phase - Math.floor(phase);
  return clamp(
    0.12 * g(x, 0.1, 0.022) - 0.12 * g(x, 0.195, 0.007) + 1.02 * g(x, 0.22, 0.011) - 0.28 * g(x, 0.243, 0.009) + 0.3 * g(x, 0.45, 0.045),
  );
}

/** Curva de pulso do oxímetro: sobe depois do QRS, com entalhe dicrótico. */
export function pleth(phase: number): number {
  const x = phase - Math.floor(phase);
  return clamp(1.0 * g(x, 0.36, 0.07) + 0.24 * g(x, 0.58, 0.05) - 0.03);
}

/** Capnografia: zero na inspiração, subida rápida, platô alveolar, queda na nova inspiração. */
export function capno(phase: number): number {
  const x = phase - Math.floor(phase);
  const rise = smooth(0.42, 0.5, x);
  const plateau = 0.9 + 0.1 * smooth(0.5, 0.9, x);
  const fall = 1 - smooth(0.9, 0.96, x);
  return clamp(rise * plateau * fall);
}

/** Valor da onda no tempo `t` (s) para um ciclo de `period` segundos. */
export function sample(wave: (phase: number) => number, t: number, period: number): number {
  return wave(t / period);
}
