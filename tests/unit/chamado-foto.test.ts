import { afterEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { deleteTicketPhoto, readTicketPhoto, saveTicketPhoto } from "@/lib/storage";

const saved: string[] = [];
afterEach(async () => {
  for (const k of saved.splice(0)) await deleteTicketPhoto(k);
});

const img = (format: "jpeg" | "png" | "webp" | "gif", w = 40, h = 30) =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#336699" } })
    [format]()
    .toBuffer();
const file = (data: BlobPart, name: string, type: string) => new File([data], name, { type });

describe("saveTicketPhoto", () => {
  it.each(["jpeg", "png", "webp"] as const)("aceita %s e devolve chave privada em WebP", async (f) => {
    const key = await saveTicketPhoto(file(await img(f), `x.${f}`, `image/${f}`));
    saved.push(key);
    expect(key).toMatch(/^chamado-[0-9a-f]{32}\.webp$/);
    const back = await readTicketPhoto(key);
    expect(back).not.toBeNull();
    expect((await sharp(Buffer.from(back!)).metadata()).format).toBe("webp");
  });

  it("recusa PDF renomeado para .jpg pelo conteúdo", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF");
    await expect(saveTicketPhoto(file(pdf, "foto.jpg", "image/jpeg"))).rejects.toThrow(/inválida/i);
  });

  it("recusa GIF mesmo com tipo image/jpeg", async () => {
    await expect(saveTicketPhoto(file(await img("gif"), "a.jpg", "image/jpeg"))).rejects.toThrow(/inválida/i);
  });

  it("recusa arquivo de mais de 5 MB", async () => {
    const big = new Uint8Array(6 * 1024 * 1024);
    await expect(saveTicketPhoto(file(big, "a.jpg", "image/jpeg"))).rejects.toThrow(/5 MB/);
  });

  it("recusa arquivo vazio e imagem corrompida", async () => {
    await expect(saveTicketPhoto(file(new Uint8Array(0), "a.jpg", "image/jpeg"))).rejects.toThrow(/inválida/i);
    const broken = (await img("jpeg")).subarray(0, 20);
    await expect(saveTicketPhoto(file(broken, "a.jpg", "image/jpeg"))).rejects.toThrow(/inválida/i);
  });

  it("recusa imagem com pixels demais (16000 x 16000) com mensagem em português", async () => {
    const huge = await sharp({ create: { width: 16000, height: 16000, channels: 3, background: "#000" } }).png({ compressionLevel: 9 }).toBuffer();
    expect(huge.length).toBeLessThan(5 * 1024 * 1024);
    await expect(saveTicketPhoto(file(huge, "a.png", "image/png"))).rejects.toThrow(/dimensões grandes demais/);
  });

  it("não lê chaves fora do formato (nada de caminhos)", async () => {
    expect(await readTicketPhoto("../../package.json")).toBeNull();
    expect(await readTicketPhoto("chamado-abc.webp")).toBeNull();
  });
});
