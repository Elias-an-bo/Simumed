"use client";

import { Heart } from "lucide-react";
import { useEffect, useRef } from "react";
import { capno, ecg, pleth } from "@/lib/monitor/waveforms";

/**
 * Monitor multiparamétrico da página inicial: ECG, pletismografia e capnografia varrendo a tela
 * como num centro de simulação. Pausa fora da tela e com a aba escondida; com "reduzir movimento"
 * ligado no sistema, desenha as curvas paradas.
 */

type Row = { wave: (p: number) => number; color: string; weight: number; baseline: number; amp: number; clock: "heart" | "resp" };

const ROWS: Row[] = [
  { wave: ecg, color: "#46d6c2", weight: 46, baseline: 0.64, amp: 0.5, clock: "heart" },
  { wave: pleth, color: "#7cc4ff", weight: 30, baseline: 0.84, amp: 0.66, clock: "heart" },
  { wave: capno, color: "#f5b85c", weight: 24, baseline: 0.86, amp: 0.64, clock: "resp" },
];
const pxPerSecond = (w: number) => Math.max(80, Math.min(160, w / 6)); // velocidade da varredura
const GAP = 22; // faixa apagada à frente do cursor
const RESP_PERIOD = 60 / 16;

export function VitalMonitor() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hrText = useRef<HTMLSpanElement>(null);
  const heart = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const box = wrap.current;
    const ctx = el?.getContext("2d");
    if (!el || !box || !ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let x = 0;
    let heartPhase = 0;
    let respPhase = 0.3;
    let hr = 72;
    let beats = 0;
    let last: number | null = null;
    let raf = 0;
    let visible = true;
    const prev: (number | null)[] = ROWS.map(() => null);

    const rowGeom = () => {
      const total = ROWS.reduce((s, r) => s + r.weight, 0);
      let top = 0;
      return ROWS.map((r) => {
        const rh = (r.weight / total) * h;
        const g = { top, rh };
        top += rh;
        return g;
      });
    };
    let geom = rowGeom();
    const yOf = (i: number, v: number) => geom[i].top + geom[i].rh * (ROWS[i].baseline - v * ROWS[i].amp);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = box.getBoundingClientRect();
      w = Math.max(1, Math.floor(r.width));
      h = Math.max(1, Math.floor(r.height));
      el.width = w * dpr;
      el.height = h * dpr;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      geom = rowGeom();
      x = 0;
      prev.fill(null);
      // o monitor já abre com a tela cheia; a varredura vai sobrescrevendo, como num aparelho real
      drawStatic();
      if (!reduce) ctx.clearRect(0, 0, GAP, h);
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, w, h);
      const speed = pxPerSecond(w);
      ROWS.forEach((row, i) => {
        ctx.strokeStyle = row.color;
        ctx.beginPath();
        for (let px = 0; px <= w; px++) {
          const t = px / speed;
          const phase = row.clock === "heart" ? t / (60 / hr) : t / RESP_PERIOD + 0.3;
          const y = yOf(i, row.wave(phase));
          if (px === 0) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }
        ctx.stroke();
      });
    };

    const step = (dt: number) => {
      const speed = pxPerSecond(w);
      let remaining = dt * speed;
      while (remaining > 0) {
        const d = Math.min(1, remaining);
        remaining -= d;
        const before = heartPhase;
        heartPhase += (d / speed) / (60 / hr);
        respPhase += (d / speed) / RESP_PERIOD;
        // pico R: pisca o coração e, de vez em quando, a FC varia um pouco
        if (Math.floor(before - 0.22) !== Math.floor(heartPhase - 0.22)) {
          beats++;
          heart.current?.animate([{ opacity: 1, transform: "scale(1.25)" }, { opacity: 0.35, transform: "scale(1)" }], { duration: 380, easing: "ease-out" });
          if (beats % 5 === 0) {
            hr = Math.max(68, Math.min(78, hr + Math.round(Math.random() * 4 - 2)));
            if (hrText.current) hrText.current.textContent = String(hr);
          }
        }
        const nx = x + d;
        ROWS.forEach((row, i) => {
          const v = row.wave(row.clock === "heart" ? heartPhase : respPhase);
          const y = yOf(i, v);
          const py = prev[i];
          if (py !== null) {
            ctx.strokeStyle = row.color;
            ctx.beginPath();
            ctx.moveTo(x, py);
            ctx.lineTo(nx, y);
            ctx.stroke();
          }
          prev[i] = y;
        });
        x = nx;
        if (x >= w) {
          x = 0;
          prev.fill(null);
        }
        ctx.clearRect(x + 1, 0, GAP, h);
        if (x + 1 + GAP > w) ctx.clearRect(0, 0, x + 1 + GAP - w, h);
      }
    };

    const frame = (ts: number) => {
      if (last !== null) step(Math.min(0.05, (ts - last) / 1000));
      last = ts;
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (reduce || raf || !visible || document.hidden) return;
      last = null;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    resize();
    const ro = new ResizeObserver(() => resize());
    ro.observe(box);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(box);
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    start();
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <div className="monitor" aria-hidden="true">
      <div className="monitor-traces" ref={wrap}>
        <canvas ref={canvas} className="absolute inset-0" />
        <span className="monitor-label" style={{ top: "4%", color: "#46d6c2" }}>II</span>
        <span className="monitor-label" style={{ top: "48%", color: "#7cc4ff" }}>Pleth</span>
        <span className="monitor-label" style={{ top: "78%", color: "#f5b85c" }}>CO₂</span>
      </div>
      <dl className="monitor-numerics">
        <div style={{ color: "#46d6c2" }}>
          <dt>FC <span ref={heart} className="inline-flex opacity-40"><Heart className="size-3 fill-current" /></span></dt>
          <dd><span ref={hrText}>72</span><small>bpm</small></dd>
        </div>
        <div style={{ color: "#7cc4ff" }}>
          <dt>SpO₂</dt>
          <dd>98<small>%</small></dd>
        </div>
        <div style={{ color: "#f5b85c" }}>
          <dt>etCO₂</dt>
          <dd>35<small>mmHg</small></dd>
        </div>
      </dl>
    </div>
  );
}
