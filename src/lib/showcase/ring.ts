/** Matemática do carrossel 3D (anel de cartões girando em torno do eixo Y). */

/** Raio do anel para `n` cartões de largura `cardW`, com uma folga entre eles. */
export function ringRadius(cardW: number, n: number, spacing = 1.15): number {
  if (n < 3) return cardW;
  return (cardW / 2 / Math.tan(Math.PI / n)) * spacing;
}

/** Ângulo em graus normalizado para o intervalo (-180, 180]. */
export function wrapDeg(a: number): number {
  const r = ((((a + 180) % 360) + 360) % 360) - 180;
  return r === -180 ? 180 : r;
}

/** Quanto o cartão `i` está de frente para quem olha: 1 de frente, 0 de lado, negativo atrás. */
export function facing(i: number, n: number, rotation: number): number {
  return Math.cos((wrapDeg(i * (360 / n) + rotation) * Math.PI) / 180);
}

/** Índice do cartão que está mais de frente. */
export function frontIndex(n: number, rotation: number): number {
  const step = 360 / n;
  return ((Math.round(-rotation / step) % n) + n) % n;
}

/** Rotação mais próxima da atual que deixa o cartão `i` de frente. */
export function rotationFor(i: number, n: number, current: number): number {
  const target = -i * (360 / n);
  return current + wrapDeg(target - current);
}

/** Intercala listas (uma por categoria) para a vitrine não ficar com a mesma área em sequência. */
export function interleave<T>(groups: T[][], max: number): T[] {
  const out: T[] = [];
  for (let round = 0; out.length < max; round++) {
    let added = false;
    for (const g of groups) {
      if (round < g.length) {
        out.push(g[round]);
        added = true;
        if (out.length === max) break;
      }
    }
    if (!added) break;
  }
  return out;
}
