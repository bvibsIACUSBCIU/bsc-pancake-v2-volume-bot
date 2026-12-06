import { useEffect, useRef } from 'react';

// An engraved BNB medallion. The artwork is independent of market data.
export function CoinEngraving() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.setTransform(3, 0, 0, 3, 0, 0);
    ctx.clearRect(0, 0, 350, 190);
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = '#45614f';
    for (let x = -400; x < 640; x += 32) {
      line(x, 190, x + 350, 30);
      line(x, 25, x + 350, 185);
    }
    const ring = (rx: number, ry: number, y: number, fill?: string) => {
      ctx.beginPath();
      ctx.ellipse(0, y, rx, ry, 0, 0, 2 * Math.PI);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.stroke();
    };
    function stack(x: number, y: number, scale: number, count: number) {
      if (!ctx) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.rotate(-0.15);
      const rx = 76,
        ry = 34,
        depth = 7;
      for (let i = count - 1; i >= 0; i--) {
        const top = i * (depth + 1);
        ctx.strokeStyle = '#a0b696';
        ctx.lineWidth = 0.8;
        ring(rx, ry, top + depth, '#354b3c');
        for (let j = 0; j <= 56; j++) {
          const a = (j * Math.PI) / 56,
            cx = Math.cos(a) * rx,
            cy = Math.sin(a) * ry;
          line(cx, top + cy, cx, top + cy + depth - 1);
        }
        ring(rx, ry, top, '#394e3d');
      }
      ctx.strokeStyle = '#c9d2ac';
      ctx.lineWidth = 1;
      ring(rx - 2, ry - 1, 0);
      ring(rx - 8, ry - 4, 0);
      ctx.strokeStyle = '#9daf94';
      ctx.setLineDash([1, 2]);
      ring(rx - 11, ry - 6, 0);
      ctx.setLineDash([]);
      ctx.scale(1, ry / rx);
      ctx.rotate(-0.16);
      const polygon = (points: number[][]) => {
        ctx.beginPath();
        points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.fillStyle = '#c0cba5';
        ctx.fill();
      };
      polygon([
        [-27, -10],
        [0, -37],
        [27, -10],
        [18, -1],
        [0, -19],
        [-18, -1],
      ]);
      polygon([
        [-27, 10],
        [-18, 1],
        [0, 19],
        [18, 1],
        [27, 10],
        [0, 37],
      ]);
      for (const cx of [-33, 0, 33])
        polygon([
          [cx, -9],
          [cx + 9, 0],
          [cx, 9],
          [cx - 9, 0],
        ]);
      ctx.restore();
    }
    stack(173, 68, 1.03, 6);
    stack(253, 127, 0.73, 3);
  }, []);
  return (
    <canvas className="coin-engraving" ref={ref} width={1050} height={570} aria-hidden="true" />
  );
}
