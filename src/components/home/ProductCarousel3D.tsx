"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Package, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { facing, frontIndex, ringRadius, rotationFor } from "@/lib/showcase/ring";

export type ShowcaseItem = { href: string; name: string; image: string | null; category: string; price: string | null; note: string };

const AUTO_DEG_PER_S = 6;

/**
 * Vitrine giratória em 3D (só CSS 3D, sem biblioteca): os cartões formam um anel que gira devagar.
 * Dá para arrastar, usar as setas ou o teclado; o cartão da frente fica em destaque.
 * Para de girar com o ponteiro em cima, com foco dentro e com "reduzir movimento" ligado.
 */
export function ProductCarousel3D({ items }: { items: ShowcaseItem[] }) {
  const stage = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLUListElement>(null);
  const cards = useRef<(HTMLLIElement | null)[]>([]);
  const live = useRef<HTMLParagraphElement>(null);
  const api = useRef<{ go: (delta: number) => void; focus: (i: number) => void } | null>(null);
  const pausedRef = useRef(false);
  const [paused, setPaused] = useState(false);
  const n = items.length;

  const togglePause = () => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };

  useEffect(() => {
    const el = stage.current;
    const ringEl = ring.current;
    if (!el || !ringEl || n < 3) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = 360 / n;
    if (reduce) {
      pausedRef.current = true;
      setPaused(true);
    }

    let rot = 0;
    let vel = 0; // graus por segundo, depois de soltar o arrasto
    let target: number | null = null;
    let hover = false;
    let focusInside = false;
    let dragging = false;
    let moved = 0;
    let lastX = 0;
    let lastT = 0;
    let radius = 0;
    let front = -1;
    let raf = 0;
    let prev = 0;
    let visible = true;

    const layout = () => {
      const w = cards.current[0]?.offsetWidth ?? 240;
      radius = ringRadius(w, n);
      cards.current.forEach((c, i) => {
        if (c) c.style.transform = `rotateY(${i * step}deg) translateZ(${radius}px)`;
      });
      paint();
    };

    const paint = () => {
      ringEl.style.transform = `translateZ(${-radius}px) rotateY(${rot}deg)`;
      cards.current.forEach((c, i) => {
        if (!c) return;
        const f = facing(i, n, rot);
        // atrás do anel some; dos lados escurece um pouco
        c.style.opacity = String(Math.max(0, Math.min(1, 0.25 + f * 0.9)));
        c.dataset.front = f > 0.97 ? "true" : "false";
      });
      const fi = frontIndex(n, rot);
      if (fi !== front) {
        front = fi;
        if (live.current) live.current.textContent = `${fi + 1} de ${n}: ${items[fi].name}`;
      }
    };

    const tick = (now: number) => {
      const dt = prev ? Math.min(0.05, (now - prev) / 1000) : 0;
      prev = now;
      if (!dragging) {
        if (target !== null) {
          const d = target - rot;
          rot += d * Math.min(1, dt * 7);
          if (Math.abs(d) < 0.05) {
            rot = target;
            target = null;
          }
        } else if (Math.abs(vel) > 0.5) {
          rot += vel * dt;
          vel *= Math.pow(0.08, dt);
        } else if (!pausedRef.current && !hover && !focusInside) {
          vel = 0;
          rot -= AUTO_DEG_PER_S * dt;
        }
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    const play = () => {
      if (raf || !visible || document.hidden) return;
      prev = 0;
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const moveTo = (r: number) => {
      vel = 0;
      // só anuncia a troca quando foi a pessoa que mudou, não no giro automático
      live.current?.setAttribute("aria-live", "polite");
      if (reduce) {
        rot = r;
        target = null;
        paint();
      } else target = r;
    };
    api.current = {
      go: (delta) => moveTo(rotationFor((frontIndex(n, target ?? rot) + delta + n) % n, n, target ?? rot)),
      focus: (i) => moveTo(rotationFor(i, n, rot)),
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = 0;
      lastX = e.clientX;
      lastT = e.timeStamp;
      vel = 0;
      target = null;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      moved += Math.abs(dx);
      if (moved > 6 && !el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId);
      const deg = dx * 0.22;
      rot += deg;
      const dtMs = Math.max(8, e.timeStamp - lastT);
      vel = (deg / dtMs) * 1000;
      lastX = e.clientX;
      lastT = e.timeStamp;
      if (reduce) paint();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      if (moved <= 6) vel = 0;
      // termina com um cartão de frente
      const coast = rot + vel * 0.35;
      vel = 0;
      moveTo(rotationFor(frontIndex(n, coast), n, rot));
    };
    // arrastar não é clicar
    const onClick = (e: MouseEvent) => {
      if (moved > 6) {
        e.preventDefault();
        e.stopPropagation();
      }
      moved = 0;
    };
    const onEnter = () => (hover = true);
    const onLeave = () => (hover = false);
    const onFocusIn = () => (focusInside = true);
    const onFocusOut = (e: FocusEvent) => {
      if (!el.contains(e.relatedTarget as Node)) focusInside = false;
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("click", onClick, true);
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);

    const ro = new ResizeObserver(layout);
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) play();
      else stop();
    });
    io.observe(el);
    const onVis = () => (document.hidden ? stop() : play());
    document.addEventListener("visibilitychange", onVis);
    layout();
    play();

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("click", onClick, true);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("focusout", onFocusOut);
      api.current = null;
    };
  }, [n, items]);

  if (n === 0) return null;

  return (
    <div className="showcase" aria-roledescription="carrossel" aria-label="Vitrine de produtos">
      <div
        ref={stage}
        className="showcase-stage"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.preventDefault();
            api.current?.go(1);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            api.current?.go(-1);
          }
        }}
      >
        <ul ref={ring} className="showcase-ring">
          {items.map((p, i) => (
            <li
              key={p.href}
              ref={(el) => {
                cards.current[i] = el;
              }}
              className="showcase-card"
              aria-roledescription="slide"
              aria-label={`${i + 1} de ${n}`}
            >
              <Link href={p.href} draggable={false} onFocus={() => api.current?.focus(i)} className="showcase-link">
                <span className="showcase-photo">
                  {p.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.image} alt="" loading="lazy" draggable={false} />
                  ) : (
                    <Package className="size-10 text-brand" strokeWidth={1.3} aria-hidden />
                  )}
                </span>
                <span className="showcase-meta">
                  <span className="showcase-cat">{p.category}</span>
                  <span className="showcase-name">{p.name}</span>
                  <span className="showcase-price">
                    {p.price ? <strong>{p.price}</strong> : null} <span>{p.note}</span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="showcase-controls">
        <button type="button" className="showcase-btn" onClick={() => api.current?.go(-1)} aria-label="Produto anterior">
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <button type="button" className="showcase-btn" onClick={togglePause} aria-label={paused ? "Girar a vitrine" : "Pausar a vitrine"} aria-pressed={paused}>
          {paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
        </button>
        <button type="button" className="showcase-btn" onClick={() => api.current?.go(1)} aria-label="Próximo produto">
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>
      <p ref={live} className="showcase-status" aria-live="off" />
    </div>
  );
}
