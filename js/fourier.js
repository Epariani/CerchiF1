/* Cerchi in pista — il motore.
   Curve chiuse, serie di Fourier (epicicli), distanza di Hausdorff e puntini.
   Stesse scelte del codice Python dell'articolo (codice/circuiti.py):
   4096 punti a passo costante, gli N cerchi più grandi, Hausdorff tra la pista
   campionata ogni metro e la curva ricostruita in 8192 punti.
   Funziona anche in Node: const F = require("./js/fourier.js"). */
(function (radice) {
  "use strict";

  const M = 4096;          // punti a passo costante lungo la curva
  const M_RIC = 8192;      // punti della curva ricostruita
  const LARGHEZZA = 12;    // larghezza minima di una pista di F1 (m)
  const TOLL = LARGHEZZA / 2;

  // ------------------------------------------------------------ geometria
  /** Lunghezza della spezzata chiusa (x[i], y[i]). */
  function lunghezza(x, y) {
    let L = 0;
    const n = x.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      L += Math.hypot(x[j] - x[i], y[j] - y[i]);
    }
    return L;
  }

  /** m punti a distanza costante lungo la spezzata chiusa (come numpy.interp). */
  function ricampiona(x, y, m) {
    const n = x.length;
    const s = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      s[i + 1] = s[i] + Math.hypot(x[j] - x[i], y[j] - y[i]);
    }
    const tot = s[n];
    const ox = new Float64Array(m), oy = new Float64Array(m);
    let seg = 0;
    for (let q = 0; q < m; q++) {
      const t = (q * tot) / m;
      while (seg < n - 1 && s[seg + 1] <= t) seg++;
      const a = seg, b = (seg + 1) % n;
      const ds = s[seg + 1] - s[seg];
      const u = ds > 0 ? (t - s[seg]) / ds : 0;
      ox[q] = x[a] + u * (x[b] - x[a]);
      oy[q] = y[a] + u * (y[b] - y[a]);
    }
    return { x: ox, y: oy };
  }

  /** Punti ogni ~passo metri (per misurare le distanze). */
  function fitta(x, y, passo) {
    return ricampiona(x, y, Math.ceil(lunghezza(x, y) / (passo || 1)));
  }

  // ------------------------------------------------------------ FFT
  /** FFT radix-2 sul posto. segno = -1 diretta, +1 inversa (senza normalizzare). */
  function fft(re, im, segno) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (segno * 2 * Math.PI) / len;
      const wr = Math.cos(ang), wi = Math.sin(ang);
      const meta = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < meta; k++) {
          const a = i + k, b = a + meta;
          const tr = re[b] * cr - im[b] * ci;
          const ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = nr;
        }
      }
    }
  }

  /** Coefficienti c_k (k = -M/2 .. M/2-1, nell'ordine della FFT) della curva
      campionata w = x + iy: w(t) = sum_k c_k e^{2 pi i k t}. */
  function coefficienti(w) {
    const m = w.x.length;
    const re = Float64Array.from(w.x), im = Float64Array.from(w.y);
    fft(re, im, -1);
    const k = new Int32Array(m), r = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      re[i] /= m; im[i] /= m;
      k[i] = i < m / 2 ? i : i - m;
      r[i] = Math.hypot(re[i], im[i]);
    }
    return { re, im, k, r, m };
  }

  /** Indici dei termini da tenere con n cerchi (il centro k = 0 è gratis).
      "grandi": gli n più grandi; "bassi": frequenze +1, -1, +2, -2, ... */
  function ordine(c, modo) {
    const idx = [];
    for (let i = 1; i < c.m; i++) idx.push(i);
    if (modo === "bassi") {
      const chiave = (i) => Math.abs(c.k[i]) * 2 + (c.k[i] < 0 ? 1 : 0);
      idx.sort((a, b) => chiave(a) - chiave(b));
    } else {
      idx.sort((a, b) => c.r[b] - c.r[a] || a - b);
    }
    return idx;
  }

  /** Curva con i termini idx (più il centro), in mm punti (mm multiplo di c.m). */
  function ricostruisci(c, idx, mm) {
    mm = mm || M_RIC;
    const re = new Float64Array(mm), im = new Float64Array(mm);
    const metti = (i) => {
      const j = ((c.k[i] % mm) + mm) % mm;
      re[j] = c.re[i]; im[j] = c.im[i];
    };
    metti(0);
    for (const i of idx) metti(i);
    fft(re, im, +1);
    return { x: re, y: im };
  }

  // ------------------------------------------------------------ distanze
  /** Griglia per cercare il punto più vicino. */
  function griglia(x, y) {
    const n = x.length;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      if (x[i] < x0) x0 = x[i]; if (x[i] > x1) x1 = x[i];
      if (y[i] < y0) y0 = y[i]; if (y[i] > y1) y1 = y[i];
    }
    const span = Math.max(x1 - x0, y1 - y0, 1e-9);
    const h = Math.max(span / Math.sqrt(n) * 1.5, 1e-9);
    const nx = Math.floor((x1 - x0) / h) + 1, ny = Math.floor((y1 - y0) / h) + 1;
    const conta = new Int32Array(nx * ny + 1);
    const cella = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const c = Math.floor((x[i] - x0) / h) + nx * Math.floor((y[i] - y0) / h);
      cella[i] = c; conta[c + 1]++;
    }
    for (let i = 0; i < nx * ny; i++) conta[i + 1] += conta[i];
    const pos = conta.slice(0, nx * ny), ord = new Int32Array(n);
    for (let i = 0; i < n; i++) ord[pos[cella[i]]++] = i;
    return { x, y, x0, y0, h, nx, ny, inizio: conta, ord };
  }

  /** max_a min_b |a - b|, con uscita anticipata: un punto che ha già un vicino più
      vicino del massimo attuale non può alzarlo. */
  function semiHausdorff(ax, ay, G) {
    let cmax = 0;
    for (let p = 0; p < ax.length; p++) {
      const px = ax[p], py = ay[p];
      const cx = Math.floor((px - G.x0) / G.h), cy = Math.floor((py - G.y0) / G.h);
      let best = Infinity;
      for (let r = 0; ; r++) {
        // distanza minima possibile dalle celle dell'anello r
        if (r > 0) {
          const dmin = (r - 1) * G.h;
          if (dmin * dmin >= best) break;
        }
        const i0 = cx - r, i1 = cx + r, j0 = cy - r, j1 = cy + r;
        if (i1 < 0 && j1 < 0 && i0 >= G.nx && j0 >= G.ny) break;
        if (r > G.nx + G.ny + 2) break;
        for (let j = j0; j <= j1; j++) {
          if (j < 0 || j >= G.ny) continue;
          const bordo = j === j0 || j === j1;
          for (let i = i0; i <= i1; i += bordo ? 1 : i1 - i0 || 1) {
            if (i < 0 || i >= G.nx) continue;
            const c = i + G.nx * j;
            for (let q = G.inizio[c]; q < G.inizio[c + 1]; q++) {
              const b = G.ord[q];
              const dx = G.x[b] - px, dy = G.y[b] - py;
              const d = dx * dx + dy * dy;
              if (d < best) best = d;
            }
          }
        }
        if (best <= cmax) break;
      }
      if (best > cmax) cmax = best;
    }
    return Math.sqrt(cmax);
  }

  /** Distanza di ogni punto di a dal punto più vicino di G (per colorare la curva). */
  function distanze(ax, ay, G) {
    const out = new Float64Array(ax.length);
    for (let p = 0; p < ax.length; p++) {
      const px = ax[p], py = ay[p];
      const cx = Math.floor((px - G.x0) / G.h), cy = Math.floor((py - G.y0) / G.h);
      let best = Infinity;
      for (let r = 0; r <= G.nx + G.ny + 2; r++) {
        if (r > 0 && ((r - 1) * G.h) ** 2 >= best) break;
        for (let j = cy - r; j <= cy + r; j++) {
          if (j < 0 || j >= G.ny) continue;
          const bordo = j === cy - r || j === cy + r;
          for (let i = cx - r; i <= cx + r; i += bordo ? 1 : 2 * r || 1) {
            if (i < 0 || i >= G.nx) continue;
            const c = i + G.nx * j;
            for (let q = G.inizio[c]; q < G.inizio[c + 1]; q++) {
              const b = G.ord[q];
              const d = (G.x[b] - px) ** 2 + (G.y[b] - py) ** 2;
              if (d < best) best = d;
            }
          }
        }
      }
      out[p] = Math.sqrt(best);
    }
    return out;
  }

  /** Distanza di Hausdorff tra due curve date da punti fitti. */
  function hausdorff(a, b, Ga, Gb) {
    Ga = Ga || griglia(a.x, a.y);
    Gb = Gb || griglia(b.x, b.y);
    return Math.max(semiHausdorff(a.x, a.y, Gb), semiHausdorff(b.x, b.y, Ga));
  }

  // ------------------------------------------------------------ puntini
  function puntiniUniformi(x, y, n) {
    return ricampiona(x, y, n);
  }

  /** Smart points: si parte da 3 vertici e si aggiunge ogni volta il vertice più
      lontano dalla spezzata attuale. Restituisce i vertici nell'ordine in cui sono
      scelti (i primi n sono gli smart points con n puntini). */
  function smartPointsOrdine(x, y, n) {
    const m = x.length;
    n = Math.min(n, m);
    const scelti = [0, Math.floor(m / 3), Math.floor((2 * m) / 3)];
    const distSeg = (i, a, b) => {
      const abx = x[b] - x[a], aby = y[b] - y[a];
      const l2 = abx * abx + aby * aby;
      if (l2 === 0) return Math.hypot(x[i] - x[a], y[i] - y[a]);
      let t = ((x[i] - x[a]) * abx + (y[i] - y[a]) * aby) / l2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(x[i] - (x[a] + t * abx), y[i] - (y[a] + t * aby));
    };
    while (scelti.length < n) {
      const s = scelti.slice().sort((p, q) => p - q);
      let best = -1, bi = -1;
      for (let q = 0; q < s.length; q++) {
        const a = s[q], b = s[(q + 1) % s.length];
        const fine = b > a ? b : b + m;
        for (let u = a + 1; u < fine; u++) {
          const i = u % m;
          const d = distSeg(i, a, b);
          if (d > best) { best = d; bi = i; }
        }
      }
      if (bi < 0) break;
      scelti.push(bi);
    }
    return scelti;
  }

  function smartPointsIndici(x, y, n, ordine) {
    if (n >= x.length) return Array.from({ length: x.length }, (_, i) => i);
    const o = ordine && ordine.length >= n ? ordine : smartPointsOrdine(x, y, n);
    return o.slice(0, n).sort((p, q) => p - q);
  }

  function smartPoints(x, y, n, ordine) {
    const idx = smartPointsIndici(x, y, n, ordine);
    return { x: Float64Array.from(idx, (i) => x[i]), y: Float64Array.from(idx, (i) => y[i]) };
  }

  // ------------------------------------------------------------ spline chiuse
  /** Risolve il sistema tridiagonale ciclico  a[i] x[i-1] + b[i] x[i] + c[i] x[i+1] = d[i]
      (indici modulo n) con la formula di Sherman-Morrison. */
  function tridiagonaleCiclico(a, b, c, d) {
    const n = b.length;
    const thomas = (bb, dd) => {
      const cp = new Float64Array(n), dp = new Float64Array(n), x = new Float64Array(n);
      cp[0] = c[0] / bb[0]; dp[0] = dd[0] / bb[0];
      for (let i = 1; i < n; i++) {
        const m = bb[i] - a[i] * cp[i - 1];
        cp[i] = c[i] / m; dp[i] = (dd[i] - a[i] * dp[i - 1]) / m;
      }
      x[n - 1] = dp[n - 1];
      for (let i = n - 2; i >= 0; i--) x[i] = dp[i] - cp[i] * x[i + 1];
      return x;
    };
    const gamma = -b[0];
    const bb = Float64Array.from(b);
    bb[0] = b[0] - gamma;
    bb[n - 1] = b[n - 1] - (c[n - 1] * a[0]) / gamma;
    const y = thomas(bb, d);
    const u = new Float64Array(n);
    u[0] = gamma; u[n - 1] = c[n - 1];
    const z = thomas(bb, u);
    const f = (y[0] + (a[0] * y[n - 1]) / gamma) / (1 + z[0] + (a[0] * z[n - 1]) / gamma);
    for (let i = 0; i < n; i++) y[i] -= f * z[i];
    return y;
  }

  /** Spline cubica chiusa (C2, periodica) che passa per i puntini, parametrizzata
      con la lunghezza delle corde. Campiona ogni segmento ogni ~passo metri. */
  function splineCubica(px, py, passo) {
    const n = px.length;
    const h = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      h[i] = Math.max(Math.hypot(px[j] - px[i], py[j] - py[i]), 1e-9);
    }
    const a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const hp = h[(i - 1 + n) % n];
      a[i] = hp; b[i] = 2 * (hp + h[i]); c[i] = h[i];
    }
    const momenti = (v) => {
      const d = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const ip = (i - 1 + n) % n, is = (i + 1) % n;
        d[i] = 6 * ((v[is] - v[i]) / h[i] - (v[i] - v[ip]) / h[ip]);
      }
      return tridiagonaleCiclico(a, b, c, d);
    };
    const Mx = momenti(px), My = momenti(py);
    const ox = [], oy = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, hi = h[i];
      const k = Math.max(2, Math.ceil(hi / passo));
      for (let q = 0; q < k; q++) {
        const u = (q / k) * hi, v = hi - u;
        const val = (P, M) => (M[i] * v * v * v + M[j] * u * u * u) / (6 * hi) +
          (P[i] / hi - (M[i] * hi) / 6) * v + (P[j] / hi - (M[j] * hi) / 6) * u;
        ox.push(val(px, Mx)); oy.push(val(py, My));
      }
    }
    return { x: Float64Array.from(ox), y: Float64Array.from(oy) };
  }

  /** Spline di Catmull-Rom centripeta chiusa (C1): non fa riccioli e non esce
      molto dai puntini. Campiona ogni segmento ogni ~passo metri. */
  function splineCatmullRom(px, py, passo) {
    const n = px.length;
    const ox = [], oy = [];
    for (let i = 0; i < n; i++) {
      const i0 = (i - 1 + n) % n, i2 = (i + 1) % n, i3 = (i + 2) % n;
      const P = [[px[i0], py[i0]], [px[i], py[i]], [px[i2], py[i2]], [px[i3], py[i3]]];
      const t = [0];
      for (let q = 1; q < 4; q++)
        t.push(t[q - 1] + Math.max(Math.sqrt(Math.hypot(P[q][0] - P[q - 1][0], P[q][1] - P[q - 1][1])), 1e-6));
      const lin = (A, B, ta, tb, s) => {
        const w = (s - ta) / (tb - ta);
        return [A[0] + w * (B[0] - A[0]), A[1] + w * (B[1] - A[1])];
      };
      const k = Math.max(2, Math.ceil(Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]) / passo));
      for (let q = 0; q < k; q++) {
        const s = t[1] + (q / k) * (t[2] - t[1]);
        const A1 = lin(P[0], P[1], t[0], t[1], s), A2 = lin(P[1], P[2], t[1], t[2], s), A3 = lin(P[2], P[3], t[2], t[3], s);
        const B1 = lin(A1, A2, t[0], t[2], s), B2 = lin(A2, A3, t[1], t[3], s);
        const C = lin(B1, B2, t[1], t[2], s);
        ox.push(C[0]); oy.push(C[1]);
      }
    }
    return { x: Float64Array.from(ox), y: Float64Array.from(oy) };
  }

  /** La curva chiusa che unisce i puntini: "segmenti", "cubica" o "catmull". */
  function unisci(px, py, modo, passo) {
    passo = passo || 1;
    if (px.length < 3 || !modo || modo === "segmenti") return fitta(px, py, passo);
    return modo === "cubica" ? splineCubica(px, py, passo) : splineCatmullRom(px, py, passo);
  }

  // ------------------------------------------------------------ il tracciato
  /** Prepara una curva chiusa (vertici in metri): coefficienti, riferimento fitto,
      ordini dei cerchi. */
  function prepara(x, y) {
    const c = coefficienti(ricampiona(x, y, M));
    const rif = fitta(x, y, 1);
    let energia = 0;
    for (let i = 1; i < c.m; i++) energia += c.r[i] * c.r[i];
    return {
      x, y, c, rif, Grif: griglia(rif.x, rif.y), L: lunghezza(x, y), energia,
      ordini: { grandi: ordine(c, "grandi"), bassi: ordine(c, "bassi") },
    };
  }

  function curvaCerchi(T, n, modo) {
    return ricostruisci(T.c, T.ordini[modo || "grandi"].slice(0, n), M_RIC);
  }

  function erroreCerchi(T, n, modo) {
    return hausdorff(T.rif, curvaCerchi(T, n, modo), T.Grif);
  }

  function erroreQuadratico(T, n, modo) {
    const idx = T.ordini[modo || "grandi"];
    let tenuta = 0;
    for (let q = 0; q < Math.min(n, idx.length); q++) tenuta += T.c.r[idx[q]] ** 2;
    return Math.sqrt(Math.max(T.energia - tenuta, 0) / T.energia);
  }

  /** Distanza dalla pista dei puntini p uniti da segmenti o da una spline. */
  function errorePuntini(T, p, modo) {
    if (p.x.length < 3) return Infinity;
    return hausdorff(T.rif, unisci(p.x, p.y, modo, 1), T.Grif);
  }

  // ------------------------------------------------------------ fisica del giro
  /** Curva con i termini idx e le sue derivate rispetto a t (FFT inversa: ogni c_k
      moltiplicato per 2 pi i k a ogni derivata). */
  function derivate(T, idx, mm) {
    mm = mm || M_RIC;
    const c = T.c, out = [];
    for (let p = 0; p < 3; p++) {
      const re = new Float64Array(mm), im = new Float64Array(mm);
      for (const i of [0, ...idx]) {
        const j = ((c.k[i] % mm) + mm) % mm;
        // (2 pi i k)^p
        const w = 2 * Math.PI * c.k[i];
        let fr = 1, fi = 0;
        for (let q = 0; q < p; q++) { const t = -fi * w; fi = fr * w; fr = t; }
        re[j] = c.re[i] * fr - c.im[i] * fi;
        im[j] = c.re[i] * fi + c.im[i] * fr;
      }
      fft(re, im, +1);
      out.push({ x: re, y: im });
    }
    return { z: out[0], d1: out[1], d2: out[2] };
  }

  const G = 9.81;
  const PARAMETRI = { aLat: 4, aFreno: 4.5, aSpinta: 1.2, vMax: 350 };   // g, g, g, km/h

  /** Il giro ideale di un punto materiale sulla curva con n cerchi: velocità massima
      in curva sqrt(aLat / |kappa|), poi passate in avanti (spinta) e all'indietro
      (frenata). Come codice/exp4_liscio.py. */
  function fisica(T, n, modo, par) {
    par = Object.assign({}, PARAMETRI, par || {});
    const idx = T.ordini[modo || "grandi"].slice(0, n);
    const mm = M_RIC, D = derivate(T, idx, mm);
    const kap = new Float64Array(mm), ds = new Float64Array(mm), v = new Float64Array(mm);
    const aLat = par.aLat * G, aFr = par.aFreno * G, aSp = par.aSpinta * G, vMax = par.vMax / 3.6;
    for (let i = 0; i < mm; i++) {
      const x1 = D.d1.x[i], y1 = D.d1.y[i], x2 = D.d2.x[i], y2 = D.d2.y[i];
      const sp = Math.hypot(x1, y1);
      kap[i] = (x1 * y2 - y1 * x2) / (sp * sp * sp);
      ds[i] = sp / mm;
      v[i] = Math.min(vMax, Math.sqrt(aLat / Math.max(Math.abs(kap[i]), 1e-12)));
    }
    for (let giro = 0; giro < 2; giro++) {
      for (let q = 1; q < 2 * mm; q++) {
        const j = q % mm, p = (q - 1) % mm;
        v[j] = Math.min(v[j], Math.sqrt(v[p] * v[p] + 2 * aSp * ds[p]));
      }
      for (let q = 2 * mm - 2; q >= 0; q--) {
        const j = q % mm, s = (q + 1) % mm;
        v[j] = Math.min(v[j], Math.sqrt(v[s] * v[s] + 2 * aFr * ds[j]));
      }
    }
    const s = new Float64Array(mm), tempo = new Float64Array(mm + 1);
    const aLong = new Float64Array(mm), aLatEff = new Float64Array(mm);
    for (let i = 0; i < mm; i++) {
      const j = (i + 1) % mm;
      if (i > 0) s[i] = s[i - 1] + ds[i - 1];
      tempo[i + 1] = tempo[i] + ds[i] / v[i];
      aLong[i] = (v[j] * v[j] - v[i] * v[i]) / (2 * ds[i]) / G;
      aLatEff[i] = (v[i] * v[i] * kap[i]) / G;
    }
    return { z: D.z, d1: D.d1, kap, ds, v, s, tempo, aLong, aLat: aLatEff,
      giro: tempo[mm], L: s[mm - 1] + ds[mm - 1], par };
  }

  /** Il più piccolo n >= n0 con f(n) <= soglia, provandoli tutti in ordine
      (gli errori non sono sempre monotoni in n). */
  function minimoN(f, soglia, nmax, n0) {
    nmax = nmax || 1024;
    for (let n = n0 || 1; n <= nmax; n++) if (f(n) <= soglia) return n;
    return null;
  }

  const F = {
    M, M_RIC, LARGHEZZA, TOLL, lunghezza, ricampiona, fitta, fft, coefficienti, ordine,
    ricostruisci, griglia, distanze, hausdorff, puntiniUniformi, smartPoints, splineCubica,
    splineCatmullRom, unisci, derivate, fisica, PARAMETRI,
    smartPointsIndici, smartPointsOrdine,
    prepara, curvaCerchi, erroreCerchi, erroreQuadratico, errorePuntini, minimoN,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = F;
  else radice.Fourier = F;
})(this);
