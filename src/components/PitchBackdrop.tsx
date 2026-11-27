import { useEffect, useRef } from 'react';

interface PitchBackdropProps {
  dimmed?: boolean;
}

export function PitchBackdrop({ dimmed = false }: PitchBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobile = window.innerWidth < 768;
    if (isReduced || isMobile) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const particles = Array.from({ length: 28 }, (_, i) => ({
      x: (i * 97) % window.innerWidth,
      y: (i * 53) % window.innerHeight,
      r: 1.2 + (i % 3) * 0.8,
      vx: 0.15 + (i % 4) * 0.08,
      vy: -0.25 - (i % 3) * 0.1,
      alpha: 0.12 + (i % 5) * 0.06,
    }));

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    let t = 0;
    const draw = () => {
      t += 0.012;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Subtle moving stadium spotlight sweep
      const beamX = canvas.width * (0.5 + 0.28 * Math.sin(t * 0.6));
      const grad = ctx.createRadialGradient(beamX, 0, 20, beamX, canvas.height * 0.35, canvas.width * 0.55);
      grad.addColorStop(0, 'rgba(52, 211, 153, 0.11)');
      grad.addColorStop(0.5, 'rgba(16, 185, 129, 0.04)');
      grad.addColorStop(1, 'rgba(9, 13, 22, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < -10) p.y = canvas.height + 10;
        if (p.x > canvas.width + 10) p.x = -10;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(167, 243, 208, ${p.alpha})`;
        ctx.fill();
      }

      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-0 overflow-hidden pointer-events-none transition-opacity duration-300 ${
        dimmed ? 'opacity-20' : 'opacity-100'
      }`}
    >
      <img
        src="/src/assets/images/stadium_night_backdrop_1795774548830.jpg"
        alt="Işıklandırılmış gece halı saha stadyumu"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover scale-[1.03] saturate-110 contrast-105 opacity-75 md:opacity-80"
      />
      <canvas ref={canvasRef} className="hidden md:block absolute inset-0 w-full h-full" />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(9,13,22,0.88) 0%, rgba(9,13,22,0.52) 55%, rgba(9,13,22,0.84) 100%), linear-gradient(180deg, rgba(9,13,22,0.72) 0%, rgba(9,13,22,0.34) 45%, rgba(9,13,22,0.92) 100%)',
        }}
      />
    </div>
  );
}
