import { describe, expect, it } from "vitest";
import { facing, frontIndex, interleave, ringRadius, rotationFor, wrapDeg } from "@/lib/showcase/ring";

describe("carrossel 3D", () => {
  it("calcula o raio para os cartões não se sobreporem", () => {
    // 12 cartões de 240px: cada um ocupa 30°; a corda de 30° no raio tem que ser maior que a largura
    const r = ringRadius(240, 12);
    const chord = 2 * r * Math.sin(Math.PI / 12);
    expect(chord).toBeGreaterThan(240);
    expect(ringRadius(240, 12, 1)).toBeCloseTo(120 / Math.tan(Math.PI / 12), 6);
  });

  it("normaliza ângulos", () => {
    expect(wrapDeg(0)).toBe(0);
    expect(wrapDeg(190)).toBe(-170);
    expect(wrapDeg(-190)).toBe(170);
    expect(wrapDeg(720 + 45)).toBe(45);
    expect(wrapDeg(180)).toBe(180);
    expect(wrapDeg(-180)).toBe(180);
  });

  it("sabe qual cartão está de frente", () => {
    expect(facing(0, 12, 0)).toBeCloseTo(1);
    expect(facing(3, 12, 0)).toBeCloseTo(0);
    expect(facing(6, 12, 0)).toBeCloseTo(-1);
    expect(frontIndex(12, 0)).toBe(0);
    expect(frontIndex(12, -30)).toBe(1);
    expect(frontIndex(12, 30)).toBe(11);
    expect(frontIndex(12, -360 * 3 - 61)).toBe(2);
  });

  it("gira pelo caminho mais curto até o cartão pedido", () => {
    expect(rotationFor(1, 12, 0)).toBe(-30);
    expect(rotationFor(11, 12, 0)).toBe(30);
    // já deu voltas: continua de onde está, sem voltar tudo
    expect(rotationFor(0, 12, -715)).toBe(-720);
    expect(frontIndex(12, rotationFor(7, 12, 1234))).toBe(7);
  });

  it("intercala as categorias na vitrine", () => {
    expect(interleave([["a1", "a2", "a3"], ["b1"], ["c1", "c2"]], 10)).toEqual(["a1", "b1", "c1", "a2", "c2", "a3"]);
    expect(interleave([["a1", "a2"], ["b1", "b2"]], 3)).toEqual(["a1", "b1", "a2"]);
    expect(interleave([], 5)).toEqual([]);
  });
});
