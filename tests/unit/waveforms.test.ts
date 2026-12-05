import { describe, expect, it } from "vitest";
import { capno, ecg, pleth, sample } from "@/lib/monitor/waveforms";

const grid = (n: number) => Array.from({ length: n }, (_, i) => i / n);

describe("ondas do monitor", () => {
  it("ECG: o pico R é o ponto mais alto, logo depois vem a onda S negativa", () => {
    const xs = grid(2000);
    const peak = xs.reduce((best, x) => (ecg(x) > ecg(best) ? x : best), 0);
    expect(peak).toBeGreaterThan(0.18);
    expect(peak).toBeLessThan(0.26);
    expect(ecg(peak)).toBeCloseTo(1, 1);
    expect(Math.min(...xs.filter((x) => x > peak && x < peak + 0.05).map(ecg))).toBeLessThan(-0.1);
    expect(Math.abs(ecg(0.8))).toBeLessThan(0.05); // linha de base entre batimentos
  });

  it("pletismografia: sobe depois do QRS e tem o entalhe dicrótico", () => {
    const xs = grid(2000);
    const peak = xs.reduce((best, x) => (pleth(x) > pleth(best) ? x : best), 0);
    expect(peak).toBeGreaterThan(0.3);
    expect(pleth(peak)).toBeCloseTo(1, 1);
    const after = xs.filter((x) => x > peak && x < 0.8).map(pleth);
    const hasSecondBump = after.some((v, i) => i > 0 && i < after.length - 1 && v > after[i - 1] && v >= after[i + 1]);
    expect(hasSecondBump).toBe(true);
  });

  it("capnografia: zero na inspiração, platô alto na expiração", () => {
    expect(capno(0.2)).toBeLessThan(0.02);
    expect(capno(0.75)).toBeGreaterThan(0.85);
    expect(capno(0.99)).toBeLessThan(0.1);
  });

  it("todas as ondas ficam entre -1 e 1 e repetem a cada ciclo", () => {
    for (const f of [ecg, pleth, capno]) {
      for (const x of grid(500)) {
        expect(f(x)).toBeGreaterThanOrEqual(-1);
        expect(f(x)).toBeLessThanOrEqual(1);
      }
    }
    expect(sample(ecg, 2.22, 1)).toBeCloseTo(ecg(0.22), 6);
    expect(sample(capno, 7.5, 3.75)).toBeCloseTo(capno(0), 6);
  });
});
