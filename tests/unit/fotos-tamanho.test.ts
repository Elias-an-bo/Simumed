import { readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

/** Google Merchant Center: a partir de 31/01/2027, fotos de produto com menos de 500 x 500 px são reprovadas. */
const MIN = 500;
const dir = join(process.cwd(), "public", "fotos");

describe("fotos dos produtos", () => {
  it(`todas têm pelo menos ${MIN} x ${MIN} px`, async () => {
    const files = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) => readdirSync(join(dir, d.name)).map((f) => join(d.name, f)));
    expect(files.length).toBeGreaterThan(0);
    const small: string[] = [];
    for (const f of files) {
      const { width = 0, height = 0 } = await sharp(join(dir, f)).metadata();
      if (width < MIN || height < MIN) small.push(`${f} (${width}x${height})`);
    }
    expect(small).toEqual([]);
  });
});
