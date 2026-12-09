import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const MAX_BYTES = 5 * 1024 * 1024;

async function toWebp(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .rotate()
    .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .webp({ quality: 82 })
    .toBuffer();
}

async function netlifyStore() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "fotos", consistency: "strong" });
}

/**
 * Salva uma foto enviada pelo painel e devolve a URL pública.
 * STORAGE_PROVIDER=netlify → Netlify Blobs (servido por /api/fotos/<chave>); senão → public/uploads.
 */
export async function saveProductImage(file: File, sku: string): Promise<string> {
  if (file.size > MAX_BYTES) throw new Error("Foto maior que 5 MB.");
  if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) throw new Error("Formato não suportado. Use JPG, PNG ou WebP.");
  const webp = await toWebp(Buffer.from(await file.arrayBuffer()));
  const key = `${sku.replace(/[^A-Za-z0-9-]/g, "")}-${Date.now()}-${randomBytes(3).toString("hex")}.webp`;
  if (process.env.STORAGE_PROVIDER === "netlify") {
    const store = await netlifyStore();
    await store.set(key, new Uint8Array(webp).buffer as ArrayBuffer);
    return `/api/fotos/${key}`;
  }
  const dir = path.join(process.cwd(), "public", "uploads");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, key), webp);
  return `/uploads/${key}`;
}

/** Remove o arquivo de uma foto enviada pelo painel (fotos do catálogo inicial ficam no código). */
export async function deleteStoredImage(url: string): Promise<void> {
  try {
    if (url.startsWith("/api/fotos/")) {
      const store = await netlifyStore();
      await store.delete(decodeURIComponent(url.slice("/api/fotos/".length)));
    } else if (url.startsWith("/uploads/")) {
      await unlink(path.join(process.cwd(), "public", url));
    }
  } catch (e) {
    console.warn("[storage] não foi possível remover", url, e);
  }
}

export async function readBlobImage(key: string): Promise<ArrayBuffer | null> {
  const store = await netlifyStore();
  return (await store.get(key, { type: "arrayBuffer" })) ?? null;
}

// ---- Fotos de chamados: privadas (store "chamados" na Netlify; data/uploads-privados em desenvolvimento) ----

export const TICKET_PHOTO_KEY = /^chamado-[0-9a-f]{32}\.webp$/;
const TICKET_FORMATS = new Set(["jpeg", "png", "webp"]);
const MAX_PIXELS = 40_000_000;
export const TOO_BIG_TICKET_PHOTO = "Foto com dimensões grandes demais. Reduza a imagem e tente de novo.";
export const INVALID_TICKET_PHOTO = "Foto inválida. Envie imagens JPG, PNG ou WebP de até 5 MB.";

async function ticketStore() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "chamados", consistency: "strong" });
}

const privateDir = () => path.join(process.cwd(), "data", "uploads-privados");

/** Confere tamanho e CONTEÚDO (não a extensão nem o tipo informado) e devolve a foto em WebP. */
export async function prepareTicketPhoto(file: File): Promise<Buffer> {
  if (file.size > MAX_BYTES) throw new Error("Foto maior que 5 MB.");
  if (file.size === 0) throw new Error(INVALID_TICKET_PHOTO);
  const input = Buffer.from(await file.arrayBuffer());
  let format: string | undefined;
  try {
    const meta = await sharp(input).metadata();
    format = meta.format;
    if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_PIXELS) throw new Error(TOO_BIG_TICKET_PHOTO);
  } catch (e) {
    if (e instanceof Error && e.message === TOO_BIG_TICKET_PHOTO) throw e;
    throw new Error(INVALID_TICKET_PHOTO);
  }
  if (!format || !TICKET_FORMATS.has(format)) throw new Error(INVALID_TICKET_PHOTO);
  try {
    return await sharp(input, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new Error(INVALID_TICKET_PHOTO);
  }
}

/** Grava uma foto já convertida e devolve a chave `chamado-<32 hex>.webp`. */
export async function storeTicketPhoto(webp: Buffer): Promise<string> {
  const key = `chamado-${randomBytes(16).toString("hex")}.webp`;
  if (process.env.STORAGE_PROVIDER === "netlify") {
    await (await ticketStore()).set(key, new Uint8Array(webp).buffer as ArrayBuffer);
  } else {
    await mkdir(privateDir(), { recursive: true });
    await writeFile(path.join(privateDir(), key), webp);
  }
  return key;
}

export async function saveTicketPhoto(file: File): Promise<string> {
  return storeTicketPhoto(await prepareTicketPhoto(file));
}

export async function readTicketPhoto(key: string): Promise<ArrayBuffer | null> {
  if (!TICKET_PHOTO_KEY.test(key)) return null;
  if (process.env.STORAGE_PROVIDER === "netlify") {
    return (await (await ticketStore()).get(key, { type: "arrayBuffer" })) ?? null;
  }
  try {
    const buf = await readFile(path.join(privateDir(), key));
    return new Uint8Array(buf).buffer as ArrayBuffer;
  } catch {
    return null;
  }
}

export async function deleteTicketPhoto(key: string): Promise<void> {
  if (!TICKET_PHOTO_KEY.test(key)) return;
  try {
    if (process.env.STORAGE_PROVIDER === "netlify") await (await ticketStore()).delete(key);
    else await unlink(path.join(privateDir(), key));
  } catch (e) {
    console.warn("[storage] não foi possível remover foto de chamado", key, e instanceof Error ? e.message : "falha");
  }
}
