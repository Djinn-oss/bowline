// Draws the agreement as rope. Each site has one rope. It hangs loose until the site holds,
// reaches the ring when it does, and pulls tight when the booking is made.

const POINTS = 26;
const LOOK = {
  idle: { reach: 0, color: "#8d7a58", slack: 1 }, asking: { reach: 0.62, color: "#a99064", slack: 1 },
  asked: { reach: 0.8, color: "#c3a570", slack: 1.05 }, held: { reach: 1, color: "#d3b27a", slack: 1.13 },
  sending: { reach: 1, color: "#e0bc74", slack: 1.03 }, unsure: { reach: 1, color: "#f39a56", slack: 1.08, shake: 1 },
  committed: { reach: 1, color: "#f4c64e", slack: 0.9, pull: 1 }, stuck: { reach: 1, color: "#f0695c", slack: 0.92, pull: 1 },
  broken: { reach: 0, color: "#f0695c", slack: 1 }, refused: { reach: 0, color: "#f0695c", slack: 1 },
  clear: { reach: 0, color: "#7f8f8c", slack: 1 }, lapsing: { reach: 0, color: "#7f8f8c", slack: 1 },
};

export class Stage {
  constructor(canvas, cards, hub) {
    Object.assign(this, { canvas, cards, hub, ctx: canvas.getContext("2d") });
    this.ropes = cards.map((_, i) => ({ look: "idle", mix: { ...LOOK.idle }, color: LOOK.idle.color, right: i % 2, low: i > 1, points: null }));
    this.tight = 0;
    this.goal = 0;
    this.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.visible = true;
    new ResizeObserver(() => this.measure()).observe(canvas.parentElement);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; if (this.visible) this.wake(); }).observe(canvas);
    this.measure();
  }

  set(index, look) {
    const rope = this.ropes[index];
    if (rope.look === look) return;
    rope.look = look;
    if (look === "broken" || look === "refused") rope.kick = 1;
    this.wake();
  }
  tie(done) { this.goal = done ? 1 : 0; this.wake(); }

  measure() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 2);
    if (!box.width) return;
    this.w = box.width; this.h = box.height;
    this.canvas.width = Math.round(box.width * scale); this.canvas.height = Math.round(box.height * scale);
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.center = { x: this.w / 2, y: this.h / 2 };
    const open = this.cards[2].getBoundingClientRect().top - this.cards[0].getBoundingClientRect().bottom;
    this.radius = Math.min(118, this.w * 0.235, open * 0.42);
    this.ropes.forEach((rope, i) => {
      const card = this.cards[i].getBoundingClientRect();
      rope.from = { x: (rope.right ? card.left + card.width * 0.3 : card.left + card.width * 0.7) - box.left, y: (rope.low ? card.top + 3 : card.bottom - 3) - box.top };
      const angle = Math.atan2(rope.from.y - this.center.y, rope.from.x - this.center.x);
      rope.angle = angle;
      if (!rope.points) rope.points = Array.from({ length: POINTS }, (_, k) => { const x = rope.from.x + (rope.right ? -1 : 1) * k * 2; const y = rope.from.y + (rope.low ? -k : k) * 2; return { x, y, px: x, py: y }; });
    });
    this.wake();
  }

  wake() {
    this.awakeUntil = performance.now() + 4_000;
    if (!this.running && this.visible) { this.running = true; requestAnimationFrame((t) => this.frame(t)); }
  }

  frame(now) {
    const steps = this.still ? 60 : 1;
    for (let i = 0; i < steps; i++) this.step(now);
    this.draw();
    const lively = this.ropes.some((r) => ["asking", "sending", "unsure"].includes(r.look));
    if (this.visible && ((lively && !this.still) || now < this.awakeUntil)) requestAnimationFrame((t) => this.frame(t));
    else this.running = false;
  }

  step(now) {
    this.tight += (this.goal - this.tight) * 0.05;
    const ring = this.radius * (1 - this.tight * 0.07);
    this.ropes.forEach((rope, index) => {
      const look = LOOK[rope.look];
      rope.mix.reach += (look.reach - rope.mix.reach) * 0.075;
      rope.mix.slack += (look.slack - rope.mix.slack) * 0.08;
      const ringPoint = { x: this.center.x + Math.cos(rope.angle) * ring, y: this.center.y + Math.sin(rope.angle) * ring };
      const span = Math.hypot(ringPoint.x - rope.from.x, ringPoint.y - rope.from.y);
      const bound = rope.mix.reach > 0.02;
      // A free rope is short and hangs. A reaching one is led by its end towards the ring.
      const length = Math.max(this.w < 560 ? 26 : 58, span * (bound ? rope.mix.slack * Math.max(0.34, rope.mix.reach) : 0.42));
      const gap = length / (POINTS - 1);
      const points = rope.points;
      // The lower ropes rise from behind their cards, so a free one stands up instead of hanging.
      const weight = look.pull ? 0.02 : !rope.low ? 0.34 : look.reach ? 0.1 : -0.12;
      for (const p of points) {
        const vx = (p.x - p.px) * 0.95; const vy = (p.y - p.py) * 0.95;
        p.px = p.x; p.py = p.y;
        p.x += vx; p.y += vy + weight;
      }
      if (rope.kick) { for (const p of points.slice(8)) { p.px -= (rope.right ? 1 : -1) * 9; p.py += 7; } rope.kick = 0; }
      if (look.shake && !this.still) for (const p of points) p.y += Math.sin(now / 38 + index) * 0.5;
      const sway = rope.look === "asking" && !this.still ? Math.sin(now / 260 + index * 1.7) * 0.16 : 0;
      const reach = Math.min(1, rope.mix.reach + sway * (rope.look === "asking" ? 1 : 0));
      const end = { x: rope.from.x + (ringPoint.x - rope.from.x) * reach, y: rope.from.y + (ringPoint.y - rope.from.y) * reach };
      for (let pass = 0; pass < (look.pull ? 60 : 24); pass++) {
        points[0].x = rope.from.x; points[0].y = rope.from.y;
        if (look.reach > 0) { const last = points[POINTS - 1]; last.x = end.x; last.y = end.y; }
        for (let k = 1; k < POINTS; k++) {
          const a = points[k - 1]; const b = points[k];
          const dx = b.x - a.x; const dy = b.y - a.y; const d = Math.hypot(dx, dy) || 0.01;
          const push = (d - gap) / d / 2;
          a.x += dx * push; a.y += dy * push; b.x -= dx * push; b.y -= dy * push;
        }
      }
      points[0].x = rope.from.x; points[0].y = rope.from.y;
      rope.color = blend(rope.color, look.color, 0.09);
    });
  }

  draw() {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.w, this.h);
    const size = this.w < 560 ? 9 : 13;
    for (const rope of this.ropes) this.cord(rope.points, rope.color, size, false);
    const r = this.radius * (1 - this.tight * 0.07);
    const all = this.tight;
    const color = blend("#8d7a58", "#f4c64e", all);
    const circle = Array.from({ length: 73 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return { x: this.center.x + Math.cos(a) * r, y: this.center.y + Math.sin(a) * r }; });
    this.cord(circle, color, size + 2, true);
    // Two turns round the ring where a rope is made fast.
    for (const rope of this.ropes) {
      if (rope.mix.reach < 0.97 || LOOK[rope.look].reach < 1) continue;
      for (const turn of [-0.085, 0.085]) {
        const a = rope.angle + turn; const c = Math.cos(a); const s = Math.sin(a); const half = size * 0.95;
        this.cord([{ x: this.center.x + c * (r - half), y: this.center.y + s * (r - half) }, { x: this.center.x + c * r, y: this.center.y + s * r }, { x: this.center.x + c * (r + half), y: this.center.y + s * (r + half) }], rope.color, size * 0.82, false);
      }
    }
  }

  /** One length of three-strand rope: shadow, body, then the lay of the strands. */
  cord(points, color, size, closed) {
    const { ctx } = this;
    const path = new Path2D();
    path.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++) path.quadraticCurveTo(points[i].x, points[i].y, (points[i].x + points[i + 1].x) / 2, (points[i].y + points[i + 1].y) / 2);
    const last = points.at(-1); path.lineTo(last.x, last.y); if (closed) path.closePath();
    ctx.lineCap = closed ? "butt" : "round"; ctx.lineJoin = "round";
    ctx.save(); ctx.translate(0, 5); ctx.strokeStyle = "#0006"; ctx.lineWidth = size + 2; ctx.stroke(path); ctx.restore();
    ctx.strokeStyle = blend(color, "#1a1408", 0.62); ctx.lineWidth = size; ctx.stroke(path);
    ctx.strokeStyle = color; ctx.lineWidth = size - 2.5; ctx.stroke(path);
    ctx.strokeStyle = blend(color, "#1a1408", 0.5); ctx.lineWidth = 1.5; ctx.beginPath();
    let carry = 0; const lay = size * 0.62; const half = size / 2 - 1.2;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]; const b = points[i]; const d = Math.hypot(b.x - a.x, b.y - a.y); if (!d) continue;
      const ux = (b.x - a.x) / d; const uy = (b.y - a.y) / d;
      for (let at = lay - carry; at <= d; at += lay) {
        const x = a.x + ux * at; const y = a.y + uy * at;
        ctx.moveTo(x - uy * half - ux * half * 0.75, y + ux * half - uy * half * 0.75);
        ctx.quadraticCurveTo(x + ux, y + uy, x + uy * half + ux * half * 0.75, y - ux * half + uy * half * 0.75);
      }
      carry = (carry + d) % lay;
    }
    ctx.stroke();
  }
}

function blend(a, b, t) {
  const rgb = (c) => (c.startsWith("#") ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/[\d.]+/g).map(Number));
  const [p, q] = [rgb(a), rgb(b)];
  return `rgb(${p.map((v, i) => (v + (q[i] - v) * t).toFixed(1)).join(",")})`;
}
