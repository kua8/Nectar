import { useEffect, useRef } from "react";

const LAUNCH_UNTIL = 9;
const LENGTH = 11.8;
const COLORS = [["#fff6dc", "#ffce73"], ["#ffd9e2", "#ff6f96"], ["#dfe6ff", "#7d92ff"], ["#d9fff4", "#58dcc0"], ["#ffffff", "#ffb050"]];

interface Spark { angle: number; reach: number; size: number }
interface Shell { at: number; x: number; y: number; from: number; radius: number; color: string[]; life: number; sparks: Spark[] }

const RISE = 0.7;

function makeShells(w: number, h: number): Shell[] {
  const shells: Shell[] = [];
  let slot = 0;
  for (let at = 0; at < LAUNCH_UNTIL; at += 0.2 + Math.random() * 0.25) {
    const x = w * (((slot++ * 0.382) % 1) * 0.84 + 0.08);
    const radius = Math.min(w, h) * (0.17 + Math.random() * 0.16);
    shells.push({
      at,
      x,
      y: h * (0.2 + Math.random() * 0.4),
      from: x + (Math.random() - 0.5) * w * 0.06,
      radius,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      life: 1.8 + Math.random() * 0.7,
      sparks: Array.from({ length: Math.round(60 + radius / 3) }, () => ({
        angle: Math.random() * Math.PI * 2,
        reach: Math.sqrt(1 - (Math.random() * 2 - 1) ** 2) * (0.9 + Math.random() * 0.1),
        size: 1.1 + Math.random() * 0.9,
      })),
    });
  }
  return shells;
}

function drawShell(c: CanvasRenderingContext2D, shell: Shell, time: number, h: number) {
  const { x, y, radius, color } = shell;
  if (time < RISE) {
    const at = (t: number) => {
      const p = 1 - (1 - Math.max(0, t) / RISE) ** 2;
      return [shell.from + (x - shell.from) * p, h + (y - h) * p] as const;
    };
    c.globalAlpha = 0.8;
    c.strokeStyle = color[1];
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(...at(time - 0.08));
    c.lineTo(...at(time));
    c.stroke();
    return;
  }
  const age = (time - RISE) / shell.life;
  if (age >= 1) return;
  const fade = age < 0.55 ? 1 : 1 - (age - 0.55) / 0.45;
  const spread = (t: number) => 1 - (1 - Math.max(0, t)) ** 4;

  const glow = c.createRadialGradient(x, y, 0, x, y, radius * 1.3);
  glow.addColorStop(0, color[1]);
  glow.addColorStop(1, `${color[1]}00`);
  c.globalAlpha = 0.34 * fade * (1 - age * 0.6);
  c.fillStyle = glow;
  c.fillRect(x - radius * 1.3, y - radius * 1.3, radius * 2.6, radius * 2.6);

  const drop = radius * 0.45;
  const head = spread(age);
  const tail = spread(age - 0.16);
  c.lineCap = "round";
  c.strokeStyle = color[1];
  for (const s of shell.sparks) {
    const dx = Math.cos(s.angle) * radius * s.reach;
    const dy = Math.sin(s.angle) * radius * s.reach;
    const hx = x + dx * head;
    const hy = y + dy * head + drop * age * age;
    c.globalAlpha = fade * 0.75;
    c.lineWidth = s.size;
    c.beginPath();
    c.moveTo(x + dx * tail, y + dy * tail + drop * Math.max(0, age - 0.16) ** 2);
    c.lineTo(hx, hy);
    c.stroke();
    c.globalAlpha = fade;
    c.fillStyle = color[0];
    c.beginPath();
    c.arc(hx, hy, s.size * 1.2, 0, Math.PI * 2);
    c.fill();
  }
}

export function Fireworks({ onDone }: { onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const canvas = canvasRef.current;
    const c = canvas?.getContext("2d");
    if (!canvas || !c) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2560 / w);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const shells = makeShells(w, h);
    const start = performance.now();
    let frame = 0;
    const draw = () => {
      const time = (performance.now() - start) / 1000;
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.globalCompositeOperation = "source-over";
      c.clearRect(0, 0, w, h);
      c.globalCompositeOperation = "lighter";
      for (const shell of shells) if (time >= shell.at) drawShell(c, shell, time - shell.at, h);
      frame = requestAnimationFrame(draw);
    };
    draw();
    const end = setTimeout(() => doneRef.current(), LENGTH * 1000);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(end);
    };
  }, []);

  return (
    <div className="ny-fireworks" style={{ animationDuration: `${LENGTH}s` }}>
      <canvas ref={canvasRef} />
    </div>
  );
}
