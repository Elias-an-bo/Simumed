"use client";

import Link from "next/link";
import { MessageCircle, Package, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { reply, STARTER_CHIPS, type AssistantFacts, type Reply } from "@/lib/assistant/brain";

type Product = { name: string; href: string; image: string | null; price: string | null; note: string };
type Msg =
  | { id: number; from: "user"; text: string }
  | { id: number; from: "bot"; reply: Reply; products?: Product[]; total?: number; more?: string; loading?: boolean };

let seq = 0;
const nextId = () => ++seq;

export function AssistantWidget({ facts, whatsappUrl }: { facts: Omit<AssistantFacts, "hasWhatsapp">; whatsappUrl: string | null }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>(() => [
    {
      id: nextId(),
      from: "bot",
      reply: { text: "Olá! Sou o assistente da Simumed. Tiro dúvidas sobre compra e entrega e procuro produtos no catálogo.", chips: STARTER_CHIPS },
    },
  ]);
  const lastQuestion = useRef("");
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const fullFacts: AssistantFacts = { ...facts, hasWhatsapp: Boolean(whatsappUrl) };

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [msgs]);

  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q) return;
    lastQuestion.current = q;
    setInput("");
    const r = reply(q, fullFacts);
    const botId = nextId();
    setMsgs((m) => [...m, { id: nextId(), from: "user", text: q }, { id: botId, from: "bot", reply: r, loading: Boolean(r.search) }]);
    if (!r.search) return;
    try {
      const res = await fetch(`/api/assistente/produtos?q=${encodeURIComponent(r.search)}`);
      const data = res.ok ? await res.json() : { items: [], total: 0 };
      const found = (data.items ?? []) as Product[];
      const update: Reply = found.length
        ? r
        : {
            text: "Não encontrei esse item no catálogo do site. Trabalhamos com muitos produtos sob encomenda: mande o pedido de orçamento ou fale com a equipe.",
            links: [{ href: "/orcamento", label: "Pedir orçamento" }],
            handoff: Boolean(whatsappUrl),
          };
      setMsgs((m) => m.map((x) => (x.id === botId ? { ...x, reply: update, products: found, total: data.total, more: data.more, loading: false } : x)));
    } catch {
      setMsgs((m) =>
        m.map((x) => (x.id === botId ? { ...x, loading: false, reply: { text: "Não consegui buscar agora. Tente de novo ou fale com a equipe.", handoff: Boolean(whatsappUrl) } } : x)),
      );
    }
  }

  const waHref = (q: string) => (whatsappUrl ? `${whatsappUrl}?text=${encodeURIComponent(`Olá! Vim pelo site da Simumed.${q ? ` ${q}` : ""}`)}` : "#");
  const lastBot = [...msgs].reverse().find((m) => m.from === "bot");

  return (
    <>
      <button
        ref={launcher}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls="assistente"
        aria-label={open ? "Fechar atendimento" : "Abrir atendimento"}
        className="fixed bottom-20 right-5 z-40 flex size-14 items-center justify-center rounded-full bg-brand text-white shadow-[var(--shadow-lift)] transition-transform duration-150 hover:scale-105"
      >
        {open ? <X className="size-6" aria-hidden /> : <MessageCircle className="size-7" aria-hidden />}
      </button>

      <section
        id="assistente"
        role="dialog"
        aria-label="Atendimento Simumed"
        hidden={!open}
        className="assistant-panel fixed inset-x-3 bottom-36 z-40 flex max-h-[70vh] flex-col overflow-hidden rounded-[18px] border border-line bg-white shadow-[0_24px_60px_-20px_rgb(10_26_47/45%)] sm:inset-x-auto sm:right-5 sm:w-[380px]"
      >
        <header className="flex items-start justify-between gap-3 bg-ink px-4 py-3 text-white">
          <div>
            <p className="font-[family-name:var(--font-display)] text-[17px] font-bold">Atendimento Simumed</p>
            <p className="text-[13px] text-white/70">Respostas automáticas. Para falar com a equipe, use o WhatsApp.</p>
          </div>
          <button type="button" onClick={close} className="rounded-md p-1 text-white/80 hover:bg-white/10 hover:text-white" aria-label="Fechar">
            <X className="size-5" aria-hidden />
          </button>
        </header>

        <div ref={list} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
          {msgs.map((m) =>
            m.from === "user" ? (
              <p key={m.id} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-brand-soft px-3.5 py-2 text-[15px] text-ink">
                {m.text}
              </p>
            ) : (
              <div key={m.id} className="max-w-[92%] space-y-2">
                <p className="w-fit rounded-2xl rounded-bl-md bg-surface px-3.5 py-2 text-[15px] text-text">
                  {m.loading ? "Procurando no catálogo…" : m.reply.text}
                </p>
                {!m.loading && m.products && m.products.length > 0 && (
                  <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                    {m.products.map((p) => (
                      <li key={p.href}>
                        <Link href={p.href} onClick={() => setOpen(false)} className="flex items-center gap-3 p-2.5 hover:bg-surface">
                          <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface">
                            {p.image ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={p.image} alt="" className="size-full object-contain p-1 mix-blend-multiply" loading="lazy" />
                            ) : (
                              <Package className="size-5 text-brand" strokeWidth={1.5} aria-hidden />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="line-clamp-2 text-[14px] font-semibold leading-snug text-ink">{p.name}</span>
                            <span className="text-[13px] text-muted">
                              {p.price ? <strong className="text-ink">{p.price}</strong> : null} {p.note}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                    {m.total && m.more && m.total > m.products.length ? (
                      <li>
                        <Link href={m.more} onClick={() => setOpen(false)} className="block p-2.5 text-center text-[14px] font-semibold text-brand hover:bg-surface">
                          Ver os {m.total} resultados
                        </Link>
                      </li>
                    ) : null}
                  </ul>
                )}
                {!m.loading && (m.reply.links?.length || m.reply.handoff) ? (
                  <div className="flex flex-wrap gap-2">
                    {m.reply.links?.map((l) => (
                      <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-full border border-brand px-3 py-1 text-[14px] font-semibold text-brand hover:bg-brand-soft">
                        {l.label}
                      </Link>
                    ))}
                    {m.reply.handoff && whatsappUrl && (
                      <a href={waHref(lastQuestion.current)} target="_blank" rel="noopener" className="rounded-full bg-[#1f9d55] px-3 py-1 text-[14px] font-semibold text-white hover:bg-[#178246]">
                        Continuar no WhatsApp
                      </a>
                    )}
                  </div>
                ) : null}
                {m === lastBot && m.reply.chips && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {m.reply.chips.map((c) => (
                      <button key={c} type="button" onClick={() => ask(c)} className="rounded-full border border-line bg-white px-3 py-1 text-[14px] text-navy hover:border-brand hover:text-brand">
                        {c}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ),
          )}
        </div>

        <form
          className="flex items-center gap-2 border-t border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <label htmlFor="assistente-campo" className="sr-only">Sua pergunta</label>
          <input
            ref={field}
            id="assistente-campo"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={200}
            autoComplete="off"
            placeholder="Pergunte ou digite um produto"
            className="field h-11 flex-1"
          />
          <button type="submit" className="btn btn-primary h-11 px-3" aria-label="Enviar" disabled={!input.trim()}>
            <Send className="size-4" aria-hidden />
          </button>
        </form>
        <p className="px-3 pb-2 text-center text-[12px] text-muted">
          Não guardamos esta conversa. <Link href="/privacidade" className="underline" onClick={() => setOpen(false)}>Privacidade</Link>
        </p>
      </section>
    </>
  );
}
