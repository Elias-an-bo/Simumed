"use client";

import { useEffect, useRef, useState } from "react";

/** Microscópio 3D da abertura. O three.js só carrega no navegador, depois da página pronta. */
export function Microscope3D() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    import("@/lib/three/microscope-scene")
      .then((m) => {
        if (cancelled || !canvas.current) return;
        cleanup = m.mountMicroscope(canvas.current, { reduceMotion });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  return (
    <div className="microscope-stage" aria-hidden="true">
      {!failed && <canvas ref={canvas} className="microscope-canvas" />}
    </div>
  );
}
