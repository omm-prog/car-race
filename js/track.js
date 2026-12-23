/* Track generation, lookup helpers and static world rendering */
(function () {
  'use strict';
  const U = window.Racer.U;

  const WORLD_W = 3600;
  const WORLD_H = 2500;
  const ROAD_HALF = 78;
  const CURB_W = 8;
  const RUNOFF = 30;
  const BARRIER_OFF = ROAD_HALF + CURB_W + RUNOFF; // 116
  const N = 640;
  const MAP_SCALE = (navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 800) ? 1 : 1.25;

  // Control points for "Sunset Circuit" (world coordinates, clockwise loop)
  const CONTROLS = [
    [1000, 1780], [1410, 1820], [1860, 1820], [2310, 1760], [2660, 1590],
    [2740, 1310], [2560, 1080], [2210, 1040], [2010, 1260], [1760, 1390],
    [1510, 1260], [1380, 1020], [1120, 880], [800, 940], [660, 1160],
    [740, 1430], [880, 1610],
  ];

  function catmull(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return [
      0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
      0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    ];
  }

  const Track = {
    WORLD_W, WORLD_H, ROAD_HALF, CURB_W, RUNOFF, BARRIER_OFF, N, MAP_SCALE,
    samples: [], length: 0, spacing: 0, startIdx: 0, gridSlots: [], bounds: null, mapCanvas: null,
    controls: CONTROLS,
  };

  function generateCenterline() {
    const n = CONTROLS.length;
    let fine = [];
    const SUB = 30;
    for (let i = 0; i < n; i++) {
      const p0 = CONTROLS[(i - 1 + n) % n], p1 = CONTROLS[i], p2 = CONTROLS[(i + 1) % n], p3 = CONTROLS[(i + 2) % n];
      for (let j = 0; j < SUB; j++) fine.push(catmull(p0, p1, p2, p3, j / SUB));
    }
    // Gaussian smoothing: opens up corners into a flowing circuit (>140px radius)
    const sigma = 4, rad = 12, passes = 3;
    const weights = [];
    for (let d = -rad; d <= rad; d++) weights.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
    for (let pass = 0; pass < passes; pass++) {
      const next = [];
      for (let i = 0; i < fine.length; i++) {
        let x = 0, y = 0, ws = 0;
        for (let d = -rad; d <= rad; d++) {
          const k = (i + d + fine.length) % fine.length, wt = weights[d + rad];
          x += fine[k][0] * wt; y += fine[k][1] * wt; ws += wt;
        }
        next.push([x / ws, y / ws]);
      }
      fine = next;
    }
    // Arc-length resample to N equally spaced samples
    const cum = [0];
    for (let i = 0; i < fine.length; i++) {
      const a = fine[i], b = fine[(i + 1) % fine.length];
      cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const L = cum[cum.length - 1];
    const spacing = L / N;
    let samples = [];
    let k = 0;
    for (let i = 0; i < N; i++) {
      const target = i * spacing;
      while (k < cum.length - 2 && cum[k + 1] < target) k++;
      const seg = cum[k + 1] - cum[k] || 1;
      const f = (target - cum[k]) / seg;
      const a = fine[k], b = fine[(k + 1) % fine.length];
      samples.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, s: target });
    }
    // Start line: on the bottom straight, heading right (+x). Rotate the loop so
    // index 0 / s = 0 IS the start-finish line; negative s then sits on the grid behind it.
    let best = 0, bestD = 1e9;
    for (let i = 0; i < N; i++) {
      const d = U.dist2(samples[i].x, samples[i].y, 1580, 1820);
      if (d < bestD) { bestD = d; best = i; }
    }
    samples = samples.slice(best).concat(samples.slice(0, best));
    for (let i = 0; i < N; i++) samples[i].s = i * spacing;

    // Tangents / normals / angles
    for (let i = 0; i < N; i++) {
      const prev = samples[(i - 1 + N) % N], next = samples[(i + 1) % N];
      let tx = next.x - prev.x, ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len; ty /= len;
      const sm = samples[i];
      sm.tx = tx; sm.ty = ty;
      sm.nx = -ty; sm.ny = tx; // right-hand normal (positive lateral = inside on right turns)
      sm.angle = Math.atan2(ty, tx);
      sm.i = i;
    }
    // Signed curvature (positive = right-hand turn)
    for (let i = 0; i < N; i++) {
      const a = samples[(i - 2 + N) % N], b = samples[(i + 2) % N];
      sm_of(samples[i], a, b, spacing);
    }
    function sm_of(sm, a, b, sp) {
      sm.curvature = U.angleDiff(a.angle, b.angle) / (4 * sp);
    }
    // Racing line offset from curvature (smoothed)
    let offs = samples.map(sm => U.clamp(sm.curvature * 4300, -27, 27));
    for (let pass = 0; pass < 3; pass++) {
      offs = offs.map((_, i) => (offs[(i - 1 + N) % N] + offs[i] * 2 + offs[(i + 1) % N]) / 4);
    }
    for (let i = 0; i < N; i++) samples[i].raceOffset = offs[i];

    Track.samples = samples;
    Track.length = L;
    Track.spacing = spacing;
    Track.startIdx = 0;

    // Grid slots: three rows of two, behind the start line
    const rows = [-78, -152, -226];
    Track.gridSlots = [];
    rows.forEach((off, r) => {
      [-27, 27].forEach((lat, c) => {
        Track.gridSlots.push({ s: off, lateral: lat, row: r, col: c });
      });
    });

    // Bounds
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const sm of samples) {
      minX = Math.min(minX, sm.x); maxX = Math.max(maxX, sm.x);
      minY = Math.min(minY, sm.y); maxY = Math.max(maxY, sm.y);
    }
    const pad = BARRIER_OFF + 12;
    Track.bounds = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }

  function sampleIndexAtS(s) {
    const L = Track.length, sp = Track.spacing;
    const ss = U.mod(s, L);
    const fi = ss / sp;
    const i0 = Math.floor(fi) % N, i1 = (i0 + 1) % N;
    return { i0, i1, f: fi - Math.floor(fi), ss };
  }

  // Point on track at arc distance s (wraps) with lateral offset (+ = right)
  Track.posAt = function (s, lateral) {
    lateral = lateral || 0;
    const { i0, i1, f } = sampleIndexAtS(s);
    const a = Track.samples[i0], b = Track.samples[i1];
    const tx = U.lerp(a.tx, b.tx, f), ty = U.lerp(a.ty, b.ty, f);
    const tl = Math.hypot(tx, ty) || 1;
    const nx = -ty / tl, ny = tx / tl;
    const cx = U.lerp(a.x, b.x, f), cy = U.lerp(a.y, b.y, f);
    return {
      x: cx + nx * lateral, y: cy + ny * lateral,
      tx: tx / tl, ty: ty / tl, nx, ny,
      angle: Math.atan2(ty, tx),
      raceOffset: U.lerp(a.raceOffset, b.raceOffset, f),
      curvature: U.lerp(a.curvature, b.curvature, f),
    };
  };

  // Nearest point on centerline. hint = previous sample index for fast local search.
  Track.nearest = function (x, y, hint) {
    const samples = Track.samples, sp = Track.spacing, L = Track.length;
    let bi = 0, bd = Infinity;
    if (hint !== undefined && hint !== null && hint >= 0) {
      for (let d = -22; d <= 22; d++) {
        const i = (hint + d + N * 2) % N;
        const sm = samples[i];
        const dd = (x - sm.x) * (x - sm.x) + (y - sm.y) * (y - sm.y);
        if (dd < bd) { bd = dd; bi = i; }
      }
    } else {
      for (let i = 0; i < N; i++) {
        const sm = samples[i];
        const dd = (x - sm.x) * (x - sm.x) + (y - sm.y) * (y - sm.y);
        if (dd < bd) { bd = dd; bi = i; }
      }
    }
    const sm = samples[bi];
    const dx = x - sm.x, dy = y - sm.y;
    const along = dx * sm.tx + dy * sm.ty;
    const lateral = dx * sm.nx + dy * sm.ny;
    const cs = U.clamp(along, -sp * 2, sp * 2);
    return {
      i: bi, lateral, along, dist: Math.hypot(lateral, along),
      s: U.mod(sm.s + cs, L), sample: sm,
    };
  };

  Track.offsetPoint = function (i, lateral) {
    const sm = Track.samples[((i % N) + N) % N];
    return { x: sm.x + sm.nx * lateral, y: sm.y + sm.ny * lateral };
  };

  // Distance from a world point to the centerline (used for decor placement)
  Track.distToCenter = function (x, y) {
    let bd = Infinity;
    for (let i = 0; i < N; i += 2) {
      const sm = Track.samples[i];
      const dd = (x - sm.x) * (x - sm.x) + (y - sm.y) * (y - sm.y);
      if (dd < bd) bd = dd;
    }
    return Math.sqrt(bd);
  };

  /* ======================================================================
     STATIC MAP RENDERING
     ====================================================================== */
  function createPath(points) {
    const p = new Path2D();
    for (let i = 0; i < points.length; i++) {
      const q = points[i];
      if (i === 0) p.moveTo(q.x, q.y); else p.lineTo(q.x, q.y);
    }
    p.closePath();
    return p;
  }

  function roadPolygon(halfWidth) {
    const pts = [];
    // right side forward
    for (let i = 0; i < N; i++) {
      const sm = Track.samples[i];
      pts.push({ x: sm.x + sm.nx * halfWidth, y: sm.y + sm.ny * halfWidth });
    }
    // left side backward
    for (let i = N - 1; i >= 0; i--) {
      const sm = Track.samples[i];
      pts.push({ x: sm.x - sm.nx * halfWidth, y: sm.y - sm.ny * halfWidth });
    }
    return createPath(pts);
  }

  function quadFromSamples(ctx, i, j, latA, latB, color) {
    const a = Track.samples[((i % N) + N) % N], b = Track.samples[((j % N) + N) % N];
    ctx.beginPath();
    ctx.moveTo(a.x + a.nx * latA, a.y + a.ny * latA);
    ctx.lineTo(b.x + b.nx * latA, b.y + b.ny * latA);
    ctx.lineTo(b.x + b.nx * latB, b.y + b.ny * latB);
    ctx.lineTo(a.x + a.nx * latB, a.y + a.ny * latB);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  Track.build = function () {
    generateCenterline();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(WORLD_W * MAP_SCALE);
    canvas.height = Math.round(WORLD_H * MAP_SCALE);
    const ctx = canvas.getContext('2d');
    ctx.scale(MAP_SCALE, MAP_SCALE);
    drawStaticMap(ctx);
    Track.mapCanvas = canvas;
    return Track;
  };

  /* ---------- Environment drawing helpers ---------- */
  function circlePath(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, U.TAU);
  }

  function drawGrass(ctx, rng) {
    // Base meadow
    ctx.fillStyle = '#336853';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Warm sunlight pools + cool shade drifts
    const warm = ctx.createRadialGradient(700, 500, 80, 700, 500, 1900);
    warm.addColorStop(0, 'rgba(255, 196, 110, 0.24)');
    warm.addColorStop(0.55, 'rgba(255, 170, 95, 0.06)');
    warm.addColorStop(1, 'rgba(255, 170, 95, 0)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    const cool = ctx.createRadialGradient(3100, 2350, 100, 3100, 2350, 1800);
    cool.addColorStop(0, 'rgba(12, 34, 58, 0.32)');
    cool.addColorStop(1, 'rgba(12, 34, 58, 0)');
    ctx.fillStyle = cool;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Diagonal mowing stripes
    ctx.save();
    ctx.translate(WORLD_W / 2, WORLD_H / 2);
    ctx.rotate(-0.34);
    for (let x = -3400; x < 3400; x += 260) {
      ctx.fillStyle = (Math.floor((x + 3400) / 260) % 2 === 0) ? 'rgba(255, 250, 220, 0.045)' : 'rgba(4, 24, 20, 0.05)';
      ctx.fillRect(x, -3200, 130, 6400);
    }
    ctx.restore();

    // Grass texture speckles
    for (let i = 0; i < 5200; i++) {
      const x = rng() * WORLD_W, y = rng() * WORLD_H;
      const light = rng() > 0.5;
      ctx.fillStyle = light ? 'rgba(190, 220, 150, 0.10)' : 'rgba(8, 30, 24, 0.14)';
      const len = 1.5 + rng() * 4;
      ctx.fillRect(x, y, 1.2 + rng() * 1.2, len);
    }

    // Soft earth patches
    for (let i = 0; i < 16; i++) {
      const x = 150 + rng() * (WORLD_W - 300), y = 150 + rng() * (WORLD_H - 300);
      const r = 60 + rng() * 130;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const tone = rng() > 0.5 ? '66, 92, 52' : '30, 70, 56';
      g.addColorStop(0, `rgba(${tone}, 0.26)`);
      g.addColorStop(1, `rgba(${tone}, 0)`);
      ctx.fillStyle = g;
      circlePath(ctx, x, y, r);
      ctx.fill();
    }
  }

  function blobPath(ctx, cx, cy, rx, ry, rot, path) {
    const n = 22, pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * U.TAU;
      const wob = 1 + 0.055 * Math.sin(a * 3 + 1.3) + 0.04 * Math.sin(a * 5 + 0.4);
      const px = Math.cos(a) * rx * wob, py = Math.sin(a) * ry * wob;
      pts.push({ x: cx + px * Math.cos(rot) - py * Math.sin(rot), y: cy + px * Math.sin(rot) + py * Math.cos(rot) });
    }
    // Smooth closed curve through midpoints
    function trace(c) {
      c.moveTo((pts[0].x + pts[n - 1].x) / 2, (pts[0].y + pts[n - 1].y) / 2);
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n];
        c.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
      }
      c.closePath();
    }
    if (path) { trace(path); return; }
    ctx.beginPath(); trace(ctx);
  }

  function drawPond(ctx, def, rng) {
    const { x, y, rx, ry, rot } = def;
    // Long golden-hour shadow
    ctx.save();
    ctx.translate(16, 18);
    blobPath(ctx, x, y, rx + 16, ry + 14, rot);
    ctx.fillStyle = 'rgba(8, 22, 24, 0.28)';
    ctx.fill();
    ctx.restore();

    // Sandy shore
    blobPath(ctx, x, y, rx + 15, ry + 13, rot);
    ctx.fillStyle = '#c9ac77';
    ctx.fill();
    blobPath(ctx, x, y, rx + 8, ry + 7, rot);
    ctx.fillStyle = '#b8975f';
    ctx.fill();

    // Water body
    blobPath(ctx, x, y, rx, ry, rot);
    const g = ctx.createLinearGradient(x - rx, y - ry, x + rx, y + ry);
    g.addColorStop(0, '#4bb7b5');
    g.addColorStop(0.45, '#237f88');
    g.addColorStop(1, '#145562');
    ctx.fillStyle = g;
    ctx.fill();

    // Clip to water for ripples, reflections and lily pads
    ctx.save();
    blobPath(ctx, x, y, rx, ry, rot);
    ctx.clip();
    // Warm sky reflection streaks
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < 6; i++) {
      const rx0 = x - rx * 0.65 + rng() * rx * 1.25;
      const ry0 = y - ry * 0.7 + rng() * ry * 1.3;
      const len = rx * (0.12 + rng() * 0.2);
      ctx.strokeStyle = i % 2 ? 'rgba(255, 222, 170, 0.55)' : 'rgba(180, 245, 235, 0.4)';
      ctx.lineWidth = 2 + rng() * 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx0 - len, ry0);
      ctx.quadraticCurveTo(rx0, ry0 - 5, rx0 + len, ry0 + 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Lily pads
    const pads = Math.round(rx / 12);
    for (let i = 0; i < pads; i++) {
      const a = rng() * U.TAU, rr = 0.45 + rng() * 0.45;
      const px = x + Math.cos(a) * rx * rr, py = y + Math.sin(a) * ry * rr;
      const pr = 4 + rng() * 5;
      ctx.fillStyle = rng() > 0.35 ? '#3f8a5f' : '#5ca36c';
      circlePath(ctx, px, py, pr);
      ctx.fill();
      ctx.fillStyle = 'rgba(20, 60, 45, 0.55)';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, pr, a, a + 0.7);
      ctx.closePath();
      ctx.fill();
      if (rng() > 0.7) {
        ctx.fillStyle = '#ffd2c2';
        circlePath(ctx, px + 1, py - 1, 1.8);
        ctx.fill();
      }
    }
    ctx.restore();

    // Shoreline highlight + reeds
    blobPath(ctx, x, y, rx + 1.5, ry + 1.5, rot);
    ctx.strokeStyle = 'rgba(240, 228, 195, 0.35)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    for (let i = 0; i < 26; i++) {
      const a = rng() * U.TAU;
      const px = x + Math.cos(a) * (rx + 5 + rng() * 9), py = y + Math.sin(a) * (ry + 5 + rng() * 8);
      ctx.strokeStyle = rng() > 0.4 ? 'rgba(24, 72, 52, 0.85)' : 'rgba(84, 126, 70, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (rng() - 0.5) * 8, py - 7 - rng() * 7);
      ctx.stroke();
    }
  }

  function drawRoundTree(ctx, x, y, r, rng) {
    const hue = rng();
    const pal = hue < 0.45
      ? ['#123c33', '#1d5744', '#2c7054', '#4c9166', '#86b66b']
      : hue < 0.8
        ? ['#173e2d', '#245b40', '#37774e', '#5a9560', '#9dbd70']
        : ['#143f3a', '#1b5c55', '#2e7a6c', '#4f9b85', '#8dc2a0'];
    // Shadow cast toward lower-right
    ctx.fillStyle = 'rgba(7, 20, 24, 0.34)';
    ctx.beginPath();
    ctx.ellipse(x + 24 + r * 0.25, y + 22 + r * 0.15, r * 1.08, r * 0.88, 0.5, 0, U.TAU);
    ctx.fill();
    // Base canopy
    ctx.fillStyle = pal[0];
    circlePath(ctx, x + 2, y + 2, r);
    ctx.fill();
    // Leaf clumps
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * U.TAU + rng() * 0.5;
      const d = r * (0.34 + rng() * 0.2);
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      const pr = r * (0.52 + rng() * 0.14);
      ctx.fillStyle = pal[1 + (i % 2)];
      circlePath(ctx, px, py, pr);
      ctx.fill();
    }
    // Sunlit clumps toward upper-left
    for (let i = 0; i < 4; i++) {
      const a = -2.3 + (i - 1.5) * 0.62 + rng() * 0.25;
      const d = r * (0.22 + rng() * 0.35);
      const px = x + Math.cos(a) * d - r * 0.08, py = y + Math.sin(a) * d - r * 0.08;
      ctx.fillStyle = pal[3];
      circlePath(ctx, px, py, r * (0.28 + rng() * 0.12));
      ctx.fill();
      ctx.fillStyle = U.rgba(pal[4], 0.65);
      circlePath(ctx, px - r * 0.1, py - r * 0.1, r * 0.13);
      ctx.fill();
    }
    // Deep core
    ctx.fillStyle = U.rgba(pal[0], 0.55);
    circlePath(ctx, x + r * 0.18, y + r * 0.2, r * 0.18);
    ctx.fill();
  }

  function drawPalm(ctx, x, y, r, rng) {
    // Long feathered shadow
    ctx.save();
    ctx.translate(x + 24, y + 22);
    ctx.fillStyle = 'rgba(7, 20, 24, 0.30)';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * U.TAU + 0.3 + rng() * 0.2;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(r * 0.6, -r * 0.28, r * 1.15, 0);
      ctx.quadraticCurveTo(r * 0.6, r * 0.28, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Ground rosette
    ctx.fillStyle = 'rgba(12, 42, 32, 0.65)';
    circlePath(ctx, x + 3, y + 3, r * 0.28);
    ctx.fill();

    const fronds = 9;
    const baseRot = rng() * U.TAU;
    const cols = ['#154638', '#1f5c45', '#2d7451', '#4a9060'];
    for (let layer = 0; layer < 2; layer++) {
      const count = layer === 0 ? fronds : Math.floor(fronds * 0.7);
      for (let i = 0; i < count; i++) {
        const a = baseRot + (i / count) * U.TAU + (layer ? 0.35 : 0) + (rng() - 0.5) * 0.15;
        const len = r * (layer === 0 ? 1.02 : 0.82) * (0.85 + rng() * 0.25);
        const bend = (rng() - 0.5) * 0.5;
        const dx = Math.cos(a), dy = Math.sin(a);
        const px = -dy, py = dx;
        const tipX = x + dx * len + px * bend * len * 0.4;
        const tipY = y + dy * len + py * bend * len * 0.4;
        const w = len * 0.24;
        const c1x = x + dx * len * 0.5 + px * (w + bend * len * 0.2);
        const c1y = y + dy * len * 0.5 + py * (w + bend * len * 0.2);
        const c2x = x + dx * len * 0.5 - px * (w - bend * len * 0.2);
        const c2y = y + dy * len * 0.5 - py * (w - bend * len * 0.2);
        const c = layer === 0 ? cols[1 + (i % 2)] : cols[2 + (i % 2)];
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(c1x, c1y, tipX, tipY);
        ctx.quadraticCurveTo(c2x, c2y, x, y);
        ctx.fill();
        // Leaf spine highlight
        ctx.strokeStyle = layer === 0 ? 'rgba(10, 36, 28, 0.5)' : 'rgba(150, 190, 120, 0.4)';
        ctx.lineWidth = layer === 0 ? 2.2 : 1.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo((x + c1x) * 0.5, (y + c1y) * 0.5, tipX, tipY);
        ctx.stroke();
      }
    }
    // Crown
    ctx.fillStyle = '#2e6b48';
    circlePath(ctx, x, y, r * 0.17);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 214, 140, 0.5)';
    circlePath(ctx, x - r * 0.04, y - r * 0.04, r * 0.06);
    ctx.fill();
  }

  function drawBush(ctx, x, y, r, rng) {
    ctx.fillStyle = 'rgba(7, 20, 24, 0.26)';
    ctx.beginPath();
    ctx.ellipse(x + 9, y + 8, r * 1.1, r * 0.85, 0.3, 0, U.TAU);
    ctx.fill();
    const cols = ['#1d5542', '#2a6c50', '#3e855c', '#71a364'];
    for (let i = 0; i < 4; i++) {
      const a = rng() * U.TAU, d = r * (0.15 + rng() * 0.5);
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      ctx.fillStyle = cols[Math.min(2, i % 3)];
      circlePath(ctx, px, py, r * (0.45 + rng() * 0.2));
      ctx.fill();
    }
    ctx.fillStyle = rng() > 0.55 ? '#ffd166' : '#ff8a65';
    for (let i = 0; i < 3; i++) {
      circlePath(ctx, x + (rng() - 0.5) * r, y + (rng() - 0.5) * r, 1.6);
      ctx.fill();
    }
  }

  function drawRock(ctx, x, y, r, rng) {
    const pts = [];
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * U.TAU + rng() * 0.4;
      const rr = r * (0.75 + rng() * 0.35);
      pts.push({ x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr * 0.8 });
    }
    ctx.fillStyle = 'rgba(8, 20, 24, 0.25)';
    ctx.beginPath(); ctx.ellipse(x + 5, y + 5, r * 1.05, r * 0.65, 0.2, 0, U.TAU); ctx.fill();
    ctx.fillStyle = '#7c8584';
    createPath(pts);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < n; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255, 235, 200, 0.35)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.2, y - r * 0.2, r * 0.38, r * 0.22, -0.4, 0, U.TAU); ctx.fill();
  }

  function drawGrandstand(ctx, x, y, w, h, rng) {
    // Shadow
    ctx.fillStyle = 'rgba(6, 16, 22, 0.34)';
    U.roundRect(ctx, x + 24, y + 24, w, h, 8); ctx.fill();
    // Base structure
    ctx.fillStyle = '#1d2536';
    U.roundRect(ctx, x, y, w, h, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(247, 237, 217, 0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const bannerH = 17;
    const rows = 5;
    const rowH = (h - bannerH - 12) / rows;
    const crowdCols = ['#ff5c3b', '#ffc857', '#f7edd9', '#2a9d8f', '#e6d3b3', '#5c8ee6', '#f2926b', '#a7d4b4'];
    for (let r = 0; r < rows; r++) {
      const ry = y + bannerH + 5 + r * rowH;
      ctx.fillStyle = r % 2 === 0 ? '#343d51' : '#2b3346';
      U.roundRect(ctx, x + 6, ry, w - 12, rowH - 3, 3); ctx.fill();
      // Crowd dots
      for (let cx = x + 12; cx < x + w - 10; cx += 7.2 + rng() * 2.4) {
        if (rng() < 0.09) continue;
        const cy = ry + rowH * 0.45 + (rng() - 0.5) * (rowH - 11);
        ctx.fillStyle = crowdCols[Math.floor(rng() * crowdCols.length)];
        circlePath(ctx, cx, cy, 2 + rng() * 1.1);
        ctx.fill();
      }
      // Aisles
      for (let a = 1; a < 7; a++) {
        const ax = x + (w / 7) * a - 4;
        ctx.fillStyle = 'rgba(15, 21, 34, 0.82)';
        ctx.fillRect(ax, ry, 8, rowH - 2);
      }
    }
    // Front banner (faces the track)
    ctx.fillStyle = '#e8573b';
    ctx.fillRect(x + 2, y + 1, w - 4, bannerH - 1);
    ctx.save();
    ctx.beginPath(); ctx.rect(x + 2, y + 1, w - 4, bannerH - 1); ctx.clip();
    ctx.fillStyle = 'rgba(247, 237, 217, 0.92)';
    for (let sx = x - 20; sx < x + w + 20; sx += 58) {
      ctx.beginPath();
      ctx.moveTo(sx, y); ctx.lineTo(sx + 16, y); ctx.lineTo(sx + 2, y + bannerH); ctx.lineTo(sx - 14, y + bannerH);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#162033';
    U.roundRect(ctx, x + w / 2 - 126, y + 2, 252, bannerH - 3, 3); ctx.fill();
    ctx.fillStyle = '#f7edd9';
    ctx.font = '800 10.5px Bahnschrift, Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '2.5px';
    ctx.fillText('SUNSET GRAND PRIX', x + w / 2, y + bannerH / 2 + 0.5);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    // Back walkway
    ctx.fillStyle = 'rgba(247, 237, 217, 0.10)';
    ctx.fillRect(x + 3, y + h - 7, w - 6, 4);
  }

  function drawRV(ctx, x, y, w, h, body, accent, rng) {
    // x,y = center. Horizontal vehicle facing right.
    ctx.save();
    ctx.translate(x, y);
    // Shadow
    ctx.fillStyle = 'rgba(6, 16, 22, 0.32)';
    U.roundRect(ctx, -w / 2 + 10, -h / 2 + 10, w, h, 10); ctx.fill();
    // Wheels
    ctx.fillStyle = '#141a24';
    for (const wx of [-w * 0.28, w * 0.26]) {
      U.roundRect(ctx, wx - 11, -h / 2 - 3, 22, 7, 3); ctx.fill();
      U.roundRect(ctx, wx - 11, h / 2 - 4, 22, 7, 3); ctx.fill();
    }
    // Body
    ctx.fillStyle = body;
    U.roundRect(ctx, -w / 2, -h / 2, w, h, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(13, 21, 35, 0.35)'; ctx.lineWidth = 2; ctx.stroke();
    // Roof
    ctx.fillStyle = U.shade(body, 0.12);
    U.roundRect(ctx, -w / 2 + 10, -h / 2 + 8, w - 44, h - 16, 6); ctx.fill();
    // Accent stripe
    ctx.fillStyle = accent;
    ctx.fillRect(-w / 2 + 14, -5, w - 52, 10);
    // Windshield + cab
    ctx.fillStyle = '#1c2c42';
    U.roundRect(ctx, w / 2 - 30, -h / 2 + 8, 20, h - 16, 5); ctx.fill();
    ctx.fillStyle = 'rgba(160, 215, 235, 0.35)';
    U.roundRect(ctx, w / 2 - 27, -h / 2 + 11, 5, h - 22, 2); ctx.fill();
    // Roof vents
    ctx.fillStyle = 'rgba(13, 21, 35, 0.25)';
    circlePath(ctx, -w * 0.12, -h * 0.12, 5); ctx.fill();
    circlePath(ctx, -w * 0.02, h * 0.1, 4); ctx.fill();
    // Awning hanging toward the track (top side)
    const awnH = 20;
    for (let i = 0; i < Math.floor((w - 24) / 14); i++) {
      ctx.fillStyle = i % 2 === 0 ? accent : '#f2e7d3';
      ctx.fillRect(-w / 2 + 8 + i * 14, -h / 2 - awnH + (i % 2), 14.4, awnH);
    }
    ctx.fillStyle = 'rgba(6, 16, 22, 0.25)';
    ctx.fillRect(-w / 2 + 8, -h / 2 - 1, Math.floor((w - 24) / 14) * 14, 3);
    ctx.restore();
  }

  function drawTent(ctx, x, y, w, h, c1, c2) {
    ctx.save();
    ctx.translate(x, y);
    // Shadow
    ctx.fillStyle = 'rgba(6, 16, 22, 0.3)';
    U.roundRect(ctx, -w / 2 + 8, -h / 2 + 9, w, h, 4); ctx.fill();
    // Canopy base
    ctx.fillStyle = c1;
    U.roundRect(ctx, -w / 2, -h / 2, w, h, 4); ctx.fill();
    // Stripes + pitched roof shading, clipped to canopy
    ctx.save();
    U.roundRect(ctx, -w / 2, -h / 2, w, h, 4); ctx.clip();
    const n = 6, sw = w / n;
    for (let i = 1; i < n; i += 2) {
      ctx.fillStyle = c2;
      ctx.fillRect(-w / 2 + i * sw, -h / 2, sw, h);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(-w / 2, -h / 2, w, h * 0.42);
    ctx.fillStyle = 'rgba(6, 16, 22, 0.2)';
    ctx.fillRect(-w / 2, h * 0.12, w, h * 0.14);
    ctx.fillStyle = 'rgba(6, 16, 22, 0.34)';
    ctx.beginPath();
    ctx.moveTo(-w / 2, h / 2); ctx.lineTo(w / 2, h / 2);
    ctx.lineTo(w / 2 - 9, h / 2 - 11); ctx.lineTo(-w / 2 + 9, h / 2 - 11);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // Frame and center pole
    ctx.strokeStyle = 'rgba(13, 21, 35, 0.4)'; ctx.lineWidth = 2;
    U.roundRect(ctx, -w / 2, -h / 2, w, h, 4); ctx.stroke();
    ctx.fillStyle = 'rgba(13, 21, 35, 0.45)';
    circlePath(ctx, 0, 0, 3); ctx.fill();
    ctx.restore();
  }

  function drawPaddock(ctx, rng) {
    const px = 706, py = 2028, pw = 512, ph = 186;
    // Paved paddock pad
    ctx.fillStyle = 'rgba(7, 16, 22, 0.22)';
    U.roundRect(ctx, px + 8, py + 10, pw, ph, 16); ctx.fill();
    ctx.fillStyle = '#454c5a';
    U.roundRect(ctx, px, py, pw, ph, 16); ctx.fill();
    ctx.fillStyle = 'rgba(255, 214, 150, 0.08)';
    U.roundRect(ctx, px + 4, py + 4, pw - 8, ph - 8, 13); ctx.fill();
    // Parking bay lines
    ctx.strokeStyle = 'rgba(247, 237, 217, 0.28)'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const bx = px + 18 + i * 160;
      ctx.beginPath(); ctx.moveTo(bx, py + 14); ctx.lineTo(bx, py + 86); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(px + 18, py + 14); ctx.lineTo(px + 494, py + 14); ctx.stroke();

    // Two team trucks with awnings
    drawRV(ctx, px + 100, py + 56, 156, 52, '#f2e7d3', '#e8573b', rng);
    drawRV(ctx, px + 266, py + 56, 152, 52, '#f4e9d8', '#2a9d8f', rng);
    // Paddock tents lower row
    drawTent(ctx, px + 84, py + 144, 72, 42, '#ffc857', '#f7edd9');
    drawTent(ctx, px + 178, py + 144, 72, 42, '#e8573b', '#f7edd9');
    drawTent(ctx, px + 336, py + 146, 62, 38, '#2a9d8f', '#f7edd9');
    // Tiny tables + people dots
    for (let i = 0; i < 14; i++) {
      const cx = px + 280 + rng() * 200, cy = py + 104 + rng() * 64;
      ctx.fillStyle = 'rgba(247, 237, 217, 0.55)';
      circlePath(ctx, cx, cy, 3.4); ctx.fill();
      ctx.fillStyle = ['#ff5c3b', '#2a9d8f', '#ffc857', '#d6e2f0'][Math.floor(rng() * 4)];
      circlePath(ctx, cx + 1, cy - 1, 1.8); ctx.fill();
    }
    // String of warm festoon lights along the top edge
    ctx.strokeStyle = 'rgba(13, 21, 35, 0.55)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px + 10, py + 4); ctx.quadraticCurveTo(px + pw / 2, py - 12, px + pw - 10, py + 4); ctx.stroke();
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const lx = U.lerp(px + 10, px + pw - 10, t);
      const ly = py + 4 - Math.sin(t * Math.PI) * 11;
      const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, 14);
      glow.addColorStop(0, 'rgba(255, 214, 130, 0.55)'); glow.addColorStop(1, 'rgba(255, 214, 130, 0)');
      ctx.fillStyle = glow; circlePath(ctx, lx, ly, 14); ctx.fill();
      ctx.fillStyle = '#ffe3a3'; circlePath(ctx, lx, ly, 2.2); ctx.fill();
    }
  }

  function drawFlag(ctx, x, y, color, stripe, phase) {
    // Pole dot + streaming pennant toward lower-right
    ctx.save();
    ctx.translate(x, y);
    // Shadow
    ctx.fillStyle = 'rgba(7, 20, 24, 0.3)';
    ctx.beginPath(); ctx.ellipse(16, 19, 4, 3, 0.7, 0, U.TAU); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(6, 5); ctx.lineTo(44, 22); ctx.quadraticCurveTo(30, 26, 8, 22); ctx.closePath(); ctx.fill();
    // Pole
    ctx.fillStyle = '#e9e0cd'; circlePath(ctx, 0, 0, 4.2); ctx.fill();
    ctx.fillStyle = '#aeb6c2'; circlePath(ctx, 0, 0, 2); ctx.fill();
    // Flag
    const wave = Math.sin(phase) * 2.5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(2, 2);
    ctx.quadraticCurveTo(22, -6 + wave, 42, 4 + wave);
    ctx.quadraticCurveTo(30, 12 + wave, 38, 20 + wave);
    ctx.quadraticCurveTo(18, 14 - wave * 0.4, 2, 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = stripe;
    ctx.beginPath();
    ctx.moveTo(12, -1 + wave * 0.5);
    ctx.quadraticCurveTo(24, -3 + wave, 34, 3 + wave);
    ctx.lineTo(31, 9 + wave);
    ctx.quadraticCurveTo(20, 5 + wave, 11, 3);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function segmentBand(ctx, latInner, latOuter, color) {
    ctx.fillStyle = color;
    for (let i = 0; i < N; i++) {
      const a = Track.samples[i], b = Track.samples[(i + 1) % N];
      ctx.beginPath();
      ctx.moveTo(a.x + a.nx * latInner, a.y + a.ny * latInner);
      ctx.lineTo(b.x + b.nx * latInner, b.y + b.ny * latInner);
      ctx.lineTo(b.x + b.nx * latOuter, b.y + b.ny * latOuter);
      ctx.lineTo(a.x + a.nx * latOuter, a.y + a.ny * latOuter);
      ctx.closePath();
      ctx.fill();
    }
  }

  function blockBand(ctx, latIn, latOut, blockSize, c1, c2, phase) {
    for (let side = 1; side >= -1; side -= 2) {
      const a = side > 0 ? latIn : -latOut;
      const b = side > 0 ? latOut : -latIn;
      for (let bStart = 0; bStart < N; bStart += blockSize) {
        const blk = Math.floor(bStart / blockSize) + (phase || 0);
        ctx.fillStyle = (blk % 2 === 0) ? c1 : c2;
        for (let i = bStart; i < Math.min(bStart + blockSize, N); i++) {
          const p = Track.samples[i], q = Track.samples[(i + 1) % N];
          ctx.beginPath();
          ctx.moveTo(p.x + p.nx * a, p.y + p.ny * a);
          ctx.lineTo(q.x + q.nx * a, q.y + q.ny * a);
          ctx.lineTo(q.x + q.nx * b, q.y + q.ny * b);
          ctx.lineTo(p.x + p.nx * b, p.y + p.ny * b);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }

  function offsetLinePath(lat) {
    const p = new Path2D();
    for (let i = 0; i < N; i++) {
      const sm = Track.samples[i];
      const x = sm.x + sm.nx * lat, y = sm.y + sm.ny * lat;
      if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
    }
    p.closePath();
    return p;
  }

  function drawStartCheckers(ctx) {
    const sm = Track.samples[Track.startIdx];
    const cols = 14, rows = 2;
    const span = ROAD_HALF - 7;
    const cw = (span * 2) / cols;
    const cd = cw;
    const u0 = -rows * cd / 2;
    const v0 = -span;
    // subtle backing plate
    ctx.save();
    ctx.translate(sm.x, sm.y);
    ctx.rotate(sm.angle);
    ctx.fillStyle = 'rgba(10, 14, 22, 0.35)';
    ctx.fillRect(u0 - 3, v0 - 3, rows * cd + 6, span * 2 + 6);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = ((r + c) % 2 === 0) ? '#f4ead7' : '#141a26';
        ctx.fillRect(u0 + r * cd, v0 + c * cw, cd + 0.4, cw + 0.4);
      }
    }
    // crisp leading line
    ctx.fillStyle = '#f4ead7';
    ctx.fillRect(u0 - 4, v0 - 2, 2.5, span * 2 + 4);
    ctx.restore();
  }

  function drawTrackSurface(ctx, rng) {
    const BO = BARRIER_OFF;

    // 1. Soft shadow rings under the barriers
    segmentBand(ctx, BO + 2, BO + 12, 'rgba(6, 16, 20, 0.22)');
    segmentBand(ctx, -BO - 2, -BO - 12, 'rgba(6, 16, 20, 0.22)');

    // 2. Barriers — dark rail with alternating coral/cream blocks
    segmentBand(ctx, BO - 6, BO + 6, '#16202f');
    segmentBand(ctx, -BO - 6, -BO + 6, '#16202f');
    blockBand(ctx, BO - 4, BO + 4, 5, '#e85a3c', '#f2e6d0', 0);
    // outer edge shadow lines
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10, 14, 22, 0.55)'; ctx.lineWidth = 2;
    ctx.stroke(offsetLinePath(BO + 6.5));
    ctx.stroke(offsetLinePath(-BO - 6.5));

    // 3. Road shadow + asphalt base
    const roadEdge = ROAD_HALF + CURB_W + 2;
    segmentBand(ctx, roadEdge, roadEdge + 10, 'rgba(5, 12, 14, 0.22)');
    segmentBand(ctx, -roadEdge, -roadEdge - 10, 'rgba(5, 12, 14, 0.22)');
    ctx.fillStyle = '#282e3f';
    ctx.fill(roadPolygon(roadEdge));

    // 4. Road surface details clipped to the tarmac
    ctx.save();
    const roadClip = roadPolygon(ROAD_HALF);
    ctx.clip(roadClip);
    ctx.fillStyle = '#343a4d';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    const sheen = ctx.createLinearGradient(600, 800, 2900, 1900);
    sheen.addColorStop(0, 'rgba(255, 202, 140, 0.10)');
    sheen.addColorStop(0.4, 'rgba(255, 255, 255, 0.015)');
    sheen.addColorStop(1, 'rgba(8, 14, 36, 0.22)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Rubbered-in racing groove
    const centerPath = new Path2D();
    for (let i = 0; i < N; i++) {
      const sm = Track.samples[i];
      if (i === 0) centerPath.moveTo(sm.x, sm.y); else centerPath.lineTo(sm.x, sm.y);
    }
    centerPath.closePath();
    ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(12, 16, 28, 0.16)'; ctx.lineWidth = 98; ctx.stroke(centerPath);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.022)'; ctx.lineWidth = 30; ctx.stroke(centerPath);
    ctx.strokeStyle = 'rgba(8, 12, 22, 0.16)'; ctx.lineWidth = 7;
    ctx.stroke(offsetLinePath(21));
    ctx.stroke(offsetLinePath(-21));

    // Asphalt grain
    for (let k = 0; k < 6200; k++) {
      const i = Math.floor(rng() * N);
      const sm = Track.samples[i];
      const lat = (rng() * 2 - 1) * (ROAD_HALF - 3);
      const along = (rng() * 2 - 1) * Track.spacing * 0.5;
      const x = sm.x + sm.nx * lat + sm.tx * along;
      const y = sm.y + sm.ny * lat + sm.ty * along;
      const s = 0.9 + rng() * 1.6;
      ctx.fillStyle = rng() > 0.48 ? 'rgba(255, 244, 225, 0.075)' : 'rgba(5, 8, 16, 0.20)';
      ctx.fillRect(x, y, s, s);
    }

    // Sealed cracks / patch seams
    for (let k = 0; k < 22; k++) {
      const sIdx = Math.floor(rng() * N);
      const sm = Track.samples[sIdx];
      let la = -ROAD_HALF + 8 + rng() * 60;
      const len = 18 + rng() * 48;
      const lb = Math.min(ROAD_HALF - 6, la + len);
      const wobble = (rng() - 0.5) * 12;
      const ax = sm.x + sm.nx * la, ay = sm.y + sm.ny * la;
      const bx = sm.x + sm.nx * lb + sm.tx * wobble, by = sm.y + sm.ny * lb + sm.ty * wobble;
      ctx.strokeStyle = 'rgba(8, 11, 20, 0.32)'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 244, 225, 0.06)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(ax + 1.5, ay + 1.5); ctx.lineTo(bx + 1.5, by + 1.5); ctx.stroke();
    }
    ctx.restore();

    // 5. Curbs
    const curbOut = ROAD_HALF + CURB_W;
    segmentBand(ctx, ROAD_HALF - 2, curbOut, '#bfae93');
    segmentBand(ctx, -ROAD_HALF + 2, -curbOut, '#bfae93');
    blockBand(ctx, ROAD_HALF - 2, curbOut, 4, '#e9593c', '#f5ead6', 0);
    // Curb edge shading
    ctx.strokeStyle = 'rgba(8, 12, 20, 0.6)'; ctx.lineWidth = 2.4;
    ctx.stroke(offsetLinePath(curbOut + 0.5));
    ctx.stroke(offsetLinePath(-curbOut - 0.5));
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)'; ctx.lineWidth = 1.6;
    ctx.stroke(offsetLinePath(ROAD_HALF - 2));
    ctx.stroke(offsetLinePath(-ROAD_HALF + 2));

    // 6. Track edge lines
    ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(247, 237, 217, 0.88)'; ctx.lineWidth = 3.4;
    ctx.stroke(offsetLinePath(ROAD_HALF - 6.5));
    ctx.stroke(offsetLinePath(-ROAD_HALF + 6.5));

    // 7. Painted circuit name on the start straight
    const paint = Track.posAt(350, 0);
    ctx.save();
    ctx.translate(paint.x, paint.y);
    ctx.rotate(paint.angle);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(247, 237, 217, 0.155)';
    ctx.font = 'italic 900 44px Bahnschrift, "Arial Black", sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '5px';
    ctx.fillText('SUNSET CIRCUIT', 0, 0);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
    ctx.font = '700 14px Bahnschrift, Arial, sans-serif';
    ctx.fillStyle = 'rgba(247, 237, 217, 0.13)';
    ctx.fillText('APEX MOTOR CLUB  ·  EST. 1987', 0, 34);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.restore();

    // 8. Start/finish checker band
    drawStartCheckers(ctx);

    // 9. Starting grid brackets + numbers
    Track.gridSlots.forEach((slot, idx) => {
      const p = Track.posAt(slot.s, slot.lateral);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.strokeStyle = 'rgba(247, 237, 217, 0.52)';
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-30, -19); ctx.lineTo(29, -19); ctx.lineTo(29, 19); ctx.lineTo(-30, 19);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(247, 237, 217, 0.8)';
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(29, -19); ctx.lineTo(29, 19); ctx.stroke();
      ctx.fillStyle = 'rgba(247, 237, 217, 0.65)';
      ctx.font = 'italic 800 17px Bahnschrift, Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), -43, 0);
      ctx.restore();
    });

    // 10. Subtle grid box shading (warm dusk tint on start straight)
    const straightTint = ctx.createLinearGradient(1080, 1700, 2250, 1780);
    straightTint.addColorStop(0, 'rgba(255, 180, 100, 0)');
    straightTint.addColorStop(0.5, 'rgba(255, 180, 100, 0.045)');
    straightTint.addColorStop(1, 'rgba(255, 180, 100, 0)');
    ctx.save();
    ctx.clip(roadClip);
    ctx.fillStyle = straightTint;
    ctx.fillRect(1000, 1660, 1350, 240);
    ctx.restore();
  }

  function drawTireWalls(ctx) {
    const samples = Track.samples;
    // Pick local curvature peaks, spaced apart, for tire stacks on the outside of corners
    const peaks = [];
    for (let i = 0; i < N; i += 3) {
      const a = Math.abs(samples[i].curvature);
      if (a < 0.0042) continue;
      const prev = Math.abs(samples[(i - 4 + N) % N].curvature);
      const next = Math.abs(samples[(i + 4) % N].curvature);
      if (a >= prev && a >= next) peaks.push({ i, c: a, s: samples[i].s });
    }
    peaks.sort((a, b) => b.c - a.c);
    const chosen = [];
    for (const p of peaks) {
      if (chosen.every(q => Math.abs(q.i - p.i) > 26 && Math.abs(q.i - p.i) < N - 26)) chosen.push(p);
      if (chosen.length >= 9) break;
    }
    const tires = [];
    for (const p of chosen) {
      const curv = samples[p.i].curvature;
      const side = curv > 0 ? -1 : 1; // outside of the turn
      for (let k = -3; k <= 3; k++) {
        const ss = p.s + k * Track.spacing * 2.15;
        const lat = side * (BARRIER_OFF + 14 + (Math.abs(k) % 2) * 4);
        const q = Track.posAt(ss, lat);
        tires.push({ x: q.x, y: q.y, r: 9 });
        if (k % 2 === 0) {
          const q2 = Track.posAt(ss + 3, lat + side * 12);
          tires.push({ x: q2.x, y: q2.y, r: 9 });
        }
      }
    }
    for (const t of tires) {
      ctx.fillStyle = 'rgba(6, 14, 18, 0.34)';
      circlePath(ctx, t.x + 4, t.y + 4, t.r + 1); ctx.fill();
      ctx.fillStyle = '#171c26';
      circlePath(ctx, t.x, t.y, t.r); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 240, 220, 0.22)'; ctx.lineWidth = 2.2;
      circlePath(ctx, t.x, t.y, t.r - 2); ctx.stroke();
      ctx.fillStyle = '#0b0e14';
      circlePath(ctx, t.x, t.y, t.r * 0.42); ctx.fill();
      ctx.fillStyle = 'rgba(255, 240, 220, 0.14)';
      circlePath(ctx, t.x - 1.4, t.y - 1.4, t.r * 0.18); ctx.fill();
    }
  }

  function drawStaticMap(ctx) {
    const rng = U.rng(0x5E7C1C);
    drawGrass(ctx, rng);

    // ---- Ponds (validated against the ribbon) ----
    const pondDefs = [
      { x: 2400, y: 1432, rx: 118, ry: 67, rot: -0.32, name: 'infield' },
      { x: 1880, y: 640, rx: 166, ry: 58, rot: 0.08, name: 'north' },
    ];
    const ponds = [];
    for (const d of pondDefs) {
      if (Track.distToCenter(d.x, d.y) > BARRIER_OFF + Math.max(d.rx, d.ry) + 40) {
        drawPond(ctx, d, rng);
        ponds.push(d);
      }
    }

    // ---- Structures ----
    const keepOut = [
      { x: 1240, y: 1970, w: 760, h: 180 }, // grandstand + margin
      { x: 680, y: 2010, w: 580, h: 250 },  // paddock
    ];
    drawPaddock(ctx, rng);
    drawGrandstand(ctx, 1270, 2006, 680, 112, rng);

    // ---- Scatter trees, bushes, rocks, flowers ----
    const trees = [], bushes = [], rocks = [];
    const placed = [];
    function blocked(x, y, rad) {
      if (x < 46 + rad || x > WORLD_W - 46 - rad || y < 46 + rad || y > WORLD_H - 46 - rad) return true;
      if (Track.distToCenter(x, y) < BARRIER_OFF + 56 + rad * 0.6) return true;
      for (const k of keepOut) {
        if (x > k.x - rad && x < k.x + k.w + rad && y > k.y - rad && y < k.y + k.h + rad) return true;
      }
      for (const p of ponds) {
        const dx = x - p.x, dy = y - p.y;
        const a = (p.rx + 22 + rad) * 1.12, b = (p.ry + 22 + rad) * 1.12;
        if ((dx * dx) / (a * a) + (dy * dy) / (b * b) < 1) return true;
      }
      return false;
    }
    function treeFits(x, y, rad) {
      if (blocked(x, y, rad)) return false;
      for (const t of placed) {
        const min = (t.r + rad) * 0.78 + 8;
        if (U.dist2(x, y, t.x, t.y) < min * min) return false;
      }
      return true;
    }
    function addTree(x, y, type, rad) {
      if (!treeFits(x, y, rad)) return false;
      placed.push({ x, y, type, r: rad });
      return true;
    }

    // Palms fringing the ponds
    for (const p of ponds) {
      const count = p.name === 'infield' ? 10 : 8;
      let placedCount = 0, tries = 0;
      while (placedCount < count && tries < 80) {
        tries++;
        const a = rng() * U.TAU;
        const rr = 1.12 + rng() * 0.22;
        const px = p.x + Math.cos(a) * (p.rx + 26) * rr;
        const py = p.y + Math.sin(a) * (p.ry + 26) * rr;
        // eslint-disable-next-line no-unused-expressions
        if (treeFits(px, py, 30)) { addTree(px, py, 'palm', 28 + rng() * 8); placedCount++; }
      }
    }
    // Hand-picked hero trees around the start/finish + grandstand edges
    const heroTrees = [
      [715, 1690, 'palm', 34], [620, 1810, 'round', 28], [640, 1970, 'round', 31], [760, 2020, 'round', 26],
      [2005, 1960, 'palm', 33], [2110, 2050, 'round', 28], [2020, 2130, 'round', 25], [2430, 1860, 'round', 32],
      [2560, 1900, 'palm', 35], [2670, 1970, 'round', 30], [2250, 2020, 'round', 28], [1080, 1990, 'round', 29],
      [960, 1960, 'palm', 31], [2860, 1720, 'round', 33], [2890, 1840, 'palm', 30], [520, 1520, 'round', 30],
    ];
    for (const [x, y, type, rad] of heroTrees) addTree(x, y, type, rad);

    // Random forest fill
    let target = 190, tries = 0;
    while (placed.length < target && tries < 12000) {
      tries++;
      const x = 60 + rng() * (WORLD_W - 120), y = 60 + rng() * (WORLD_H - 120);
      const isPalm = rng() < 0.2;
      const rad = isPalm ? 26 + rng() * 9 : 20 + rng() * 15;
      addTree(x, y, isPalm ? 'palm' : 'round', rad);
    }
    placed.sort((a, b) => b.r - a.r);
    for (const t of placed) {
      if (t.type === 'palm') drawPalm(ctx, t.x, t.y, t.r, rng);
      else drawRoundTree(ctx, t.x, t.y, t.r, rng);
    }

    // Bushes, rocks and wildflowers
    tries = 0;
    while (bushes.length < 95 && tries < 3000) {
      tries++;
      const x = 60 + rng() * (WORLD_W - 120), y = 60 + rng() * (WORLD_H - 120);
      const rad = 11 + rng() * 11;
      if (blocked(x, y, rad * 0.5)) continue;
      if (placed.some(t => U.dist2(x, y, t.x, t.y) < (t.r * 0.7 + rad) ** 2)) continue;
      if (bushes.some(b => U.dist2(x, y, b.x, b.y) < (b.r + rad + 6) ** 2)) continue;
      bushes.push({ x, y, r: rad });
      drawBush(ctx, x, y, rad, rng);
    }
    tries = 0;
    while (rocks.length < 34 && tries < 1500) {
      tries++;
      const p = ponds.length ? ponds[Math.floor(rng() * ponds.length)] : null;
      let x, y;
      if (p && rng() < 0.65) {
        const a = rng() * U.TAU;
        x = p.x + Math.cos(a) * (p.rx + 18 + rng() * 22);
        y = p.y + Math.sin(a) * (p.ry + 18 + rng() * 20);
      } else {
        x = 80 + rng() * (WORLD_W - 160); y = 80 + rng() * (WORLD_H - 160);
      }
      const rad = 5 + rng() * 6;
      if (blocked(x, y, rad)) continue;
      rocks.push({ x, y, r: rad });
      drawRock(ctx, x, y, rad, rng);
    }
    for (let i = 0; i < 620; i++) {
      const x = 40 + rng() * (WORLD_W - 80), y = 40 + rng() * (WORLD_H - 80);
      if (Track.distToCenter(x, y) < BARRIER_OFF + 18) continue;
      if (keepOut.some(k => x > k.x && x < k.x + k.w && y > k.y && y < k.y + k.h)) continue;
      const pal = ['#ffe08a', '#ff9f80', '#f7edd9', '#f2b8c6'];
      ctx.fillStyle = pal[Math.floor(rng() * pal.length)];
      circlePath(ctx, x, y, 1.4 + rng() * 1.3); ctx.fill();
      ctx.fillStyle = 'rgba(30, 80, 55, 0.7)';
      ctx.fillRect(x - 0.7, y + 1.2, 1.4, 3);
    }

    // ---- Track surface, curbs, markings ----
    drawTrackSurface(ctx, rng);

    // ---- Trackside details ----
    drawTireWalls(ctx);
    // Start/finish flags + grandstand flags
    const startA = Track.posAt(0, -(BARRIER_OFF + 26));
    const startB = Track.posAt(0, BARRIER_OFF + 26);
    drawFlag(ctx, startA.x, startA.y, '#ff5c3b', '#f7edd9', 0.5);
    drawFlag(ctx, startB.x, startB.y, '#ffc857', '#162033', 2.1);
    drawFlag(ctx, 1258, 2020, '#2a9d8f', '#f7edd9', 1.1);
    drawFlag(ctx, 1962, 2020, '#ff5c3b', '#f7edd9', 2.7);
    drawFlag(ctx, 730, 2050, '#ffc857', '#162033', 0.2);
    drawFlag(ctx, 1196, 2050, '#e8573b', '#f7edd9', 1.8);

    // ---- Golden-hour colour grade ----
    const grade = ctx.createLinearGradient(0, 0, WORLD_W, WORLD_H);
    grade.addColorStop(0, 'rgba(255, 186, 110, 0.14)');
    grade.addColorStop(0.42, 'rgba(255, 150, 90, 0.025)');
    grade.addColorStop(1, 'rgba(10, 18, 56, 0.20)');
    ctx.fillStyle = grade;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  }

  window.Racer.Track = Track;
})();
