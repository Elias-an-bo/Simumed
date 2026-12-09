"use client";

import { useRef, useState } from "react";
import { usePhotosBusy } from "./ActionForm";

const MAX_PHOTOS = 3;
const MAX_SIDE = 1600;

/** Reduz a foto no navegador (lado maior 1600 px, JPEG ~0.8) para o envio caber no limite da requisição. */
async function downscale(file: File): Promise<File | null> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * k));
    canvas.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.8));
    return blob ? new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : null;
  } catch {
    return null;
  }
}

/** Campo de fotos (até 3). As fotos reduzidas voltam para o próprio campo, que o formulário envia. */
export function PhotoInput({ id = "photos" }: { id?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusyState] = useState(false);
  const notify = usePhotosBusy();
  const setBusy = (b: boolean) => {
    setBusyState(b);
    notify(b);
  };

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const picked = Array.from(input.files ?? []);
    setMsg(null);
    if (picked.length > MAX_PHOTOS) {
      input.value = "";
      setMsg(`Escolha no máximo ${MAX_PHOTOS} fotos por mensagem.`);
      return;
    }
    setBusy(true);
    const out: File[] = [];
    for (const f of picked) {
      const small = await downscale(f);
      // sem conversão possível (ex.: HEIC que o navegador não abre): o servidor decide pelo conteúdo
      out.push(small && small.size < f.size ? small : f);
    }
    const dt = new DataTransfer();
    out.forEach((f) => dt.items.add(f));
    if (ref.current) ref.current.files = dt.files;
    setBusy(false);
  }

  return (
    <div>
      <label htmlFor={id} className="label">Fotos (opcional, até {MAX_PHOTOS})</label>
      <input ref={ref} id={id} name="photos" type="file" accept="image/*" multiple onChange={onChange} className="field" />
      {busy && <p className="mt-1 text-sm text-muted">Preparando as fotos…</p>}
      {msg && <p role="alert" className="mt-1 text-sm text-danger">{msg}</p>}
      <p className="mt-1 text-sm text-muted">JPG, PNG ou WebP. As fotos ficam visíveis só para a sua escola e para a Simumed.</p>
    </div>
  );
}
