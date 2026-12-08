/* Cerchi in pista — l'interfaccia: la tela con i cerchi che girano, i comandi,
   le misure, il grafico e la classifica. */
(function () {
  "use strict";
  const F = window.Fourier;
  const $ = (id) => document.getElementById(id);

  const COL = {
    pista: "#4A4F58", bordo: "#5E646E", blu: "#5598E7", rosso: "#F0524A",
    arancio: "#EB6834", verde: "#2BC28A", viola: "#8F82F0", gesso: "236,234,228",
    tenue: "#9CA0A8", griglia: "rgba(236,234,228,0.07)",
  };
  const NMAX = 512;
  // tavolozze: lento/curva -> rosso, veloce/dritto -> blu; frenata rossa, spinta verde
  const SCALA_V = ["#F0524A", "#EB6834", "#F2C94C", "#2BC28A", "#5598E7"];
  const SCALA_A = ["#F0524A", "#B4544C", "#5E646E", "#3E9C74", "#2BC28A"];
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const SCALE = { v: SCALA_V.map(hex), a: SCALA_A.map(hex) };
  function colore(scala, u) {
    const st = SCALE[scala];
    u = Math.round(Math.max(0, Math.min(1, u)) * 48) / 48 * (st.length - 1);
    const i = Math.min(Math.floor(u), st.length - 2), f = u - i;
    const c = st[i].map((v, q) => Math.round(v + f * (st[i + 1][q] - v)));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  const gradiente = (scala) => `linear-gradient(90deg, ${(scala === "v" ? SCALA_V : SCALA_A).join(",")})`;
  const NOMI_UNIONE = { segmenti: "", cubica: " (spline cubica)", catmull: " (Catmull-Rom)" };
  const NOMI_UNIONE_BREVI = { segmenti: "", cubica: " + spline", catmull: " + C-R" };
  const GETTONI = [2, 4, 8, 16, 32, 64, 128];
  const N_GRAFICO = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512];

  // ------------------------------------------------------------ stato
  const S = {
    scheda: "circuiti",       // "circuiti" | "disegno"
    circuito: null,           // voce di CIRCUITI, o null per un disegno
    T: null,                  // tracciato preparato (Fourier.prepara)
    n: 16,
    ordine: "grandi",
    mostraCerchi: true,
    mostraPuntini: false,
    tipoPuntini: "smart",
    unione: "segmenti",       // come si uniscono i puntini di confronto
    unioneMia: "segmenti",    // come si uniscono i puntini disegnati
    curva: null, dist: null,  // curva con n cerchi e distanza di ogni punto dalla pista
    puntini: null,
    smartOrdine: null,
    t: 0, play: true, periodo: 14,
    vista: null,              // trasformazione metri -> pixel
    // disegno
    modoDisegno: "mano",
    tratto: [],               // punti in pixel CSS mentre si disegna
    disegnando: false,
    lunghezza: 5000,
    calcoloId: 0,
    // fisica del giro
    fis: null,
    par: Object.assign({}, F.PARAMETRI),
    macchina: false, tele: false, colore: "pista", grandezza: "velocita",
    tf: 0,                    // frazione del tempo sul giro della monoposto
  };

  // ------------------------------------------------------------ tela
  const tela = $("tela"), box = $("tela-box");
  const ctx = tela.getContext("2d");
  let W = 0, H = 0, DPR = 1;
  const fondo = document.createElement("canvas");   // la pista, disegnata una volta

  function ridimensiona() {
    const r = box.getBoundingClientRect();
    DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    W = r.width; H = r.height;
    tela.width = Math.round(W * DPR); tela.height = Math.round(H * DPR);
    fondo.width = tela.width; fondo.height = tela.height;
    calcolaVista();
    disegnaFondo();
    ridisegnaGrafico();
    disegnaStrato();
    disegnaTele();
  }

  function calcolaVista() {
    if (!S.T) { S.vista = null; return; }
    const x = S.T.x, y = S.T.y;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < x.length; i++) {
      x0 = Math.min(x0, x[i]); x1 = Math.max(x1, x[i]);
      y0 = Math.min(y0, y[i]); y1 = Math.max(y1, y[i]);
    }
    const margineAlto = 64, margine = 34;
    const s = Math.min((W - 2 * margine) / (x1 - x0 || 1), (H - margine - margineAlto) / (y1 - y0 || 1));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const ox = W / 2, oy = margineAlto + (H - margine - margineAlto) / 2;
    S.vista = { s, X: (v) => ox + (v - cx) * s, Y: (v) => oy - (v - cy) * s };
    // barra di scala: una lunghezza tonda vicina a 1/5 della tela
    const tonde = [50, 100, 200, 250, 500, 1000, 2000];
    let m = tonde[0];
    for (const v of tonde) if (v * s <= W / 5) m = v;
    $("scala-barra").style.width = m * s + "px";
    $("scala-testo").textContent = m >= 1000 ? m / 1000 + " km" : m + " m";
  }

  function percorso(c, x, y, chiudi, passo) {
    const V = S.vista;
    passo = passo || 1;
    c.beginPath();
    c.moveTo(V.X(x[0]), V.Y(y[0]));
    for (let i = passo; i < x.length; i += passo) c.lineTo(V.X(x[i]), V.Y(y[i]));
    if (chiudi) c.closePath();
  }

  function disegnaFondo() {
    const c = fondo.getContext("2d");
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!S.T || !S.vista) return;
    // la pista a larghezza vera (12 m), ma mai più sottile di 7 px
    const w = Math.max(F.LARGHEZZA * S.vista.s, 7);
    c.lineJoin = "round"; c.lineCap = "round";
    percorso(c, S.T.x, S.T.y, true);
    c.strokeStyle = COL.bordo; c.lineWidth = w + 2.5; c.stroke();
    c.strokeStyle = COL.pista; c.lineWidth = w; c.stroke();
    const V = S.vista;
    // i puntini disegnati a mano, numerati come nel gioco
    if (S.scheda === "disegno" && S.puntiniMiei) {
      const P = S.puntiniMiei;
      c.font = "600 11px Barlow, system-ui, sans-serif";
      c.textAlign = "left"; c.textBaseline = "bottom";
      for (let i = 0; i < P.x.length; i++) {
        c.fillStyle = "rgba(236,234,228,0.9)";
        c.beginPath(); c.arc(V.X(P.x[i]), V.Y(P.y[i]), 3, 0, 2 * Math.PI); c.fill();
        c.fillStyle = "rgba(236,234,228,0.6)";
        c.fillText(i + 1, V.X(P.x[i]) + 5, V.Y(P.y[i]) - 3);
      }
      return;
    }
    // il traguardo: il primo vertice
    c.fillStyle = "rgba(236,234,228,0.85)";
    c.beginPath(); c.arc(V.X(S.T.x[0]), V.Y(S.T.y[0]), Math.max(2.5, w / 3), 0, 2 * Math.PI); c.fill();
  }

  // ------------------------------------------------------------ calcoli
  function caricaCircuito(voce) {
    const n = voce.xy.length / 2;
    const x = new Float64Array(n), y = new Float64Array(n);
    for (let i = 0; i < n; i++) { x[i] = voce.xy[2 * i]; y[i] = voce.xy[2 * i + 1]; }
    S.circuito = voce;
    impostaTracciato(x, y);
    $("cartiglio-nome").textContent = voce.nome;
    $("cartiglio-info").textContent = `${voce.nomeCompleto} · ${(voce.L / 1000).toFixed(2).replace(".", ",")} km`;
    $("scelta").value = voce.id;
    document.querySelectorAll("#classifica tbody tr").forEach((tr) =>
      tr.classList.toggle("scelto", tr.dataset.id === voce.id));
  }

  function impostaTracciato(x, y) {
    S.T = F.prepara(x, y);
    S.smartOrdine = F.smartPointsOrdine(x, y, Math.min(x.length, NMAX));
    S.t = 0;
    calcolaVista();
    disegnaFondo();
    aggiornaCurva();
    calcolaRiassunto();
  }

  function aggiornaCurva() {
    if (!S.T) return;
    const n = S.n;
    S.curva = F.curvaCerchi(S.T, n, S.ordine);
    S.dist = F.distanze(S.curva.x, S.curva.y, S.T.Grif);
    const Gc = F.griglia(S.curva.x, S.curva.y);
    let h = 0;
    for (let i = 0; i < S.dist.length; i++) h = Math.max(h, S.dist[i]);
    // l'altro verso della distanza di Hausdorff: punti della pista lontani dal disegno
    const back = F.distanze(S.T.rif.x, S.T.rif.y, Gc);
    for (let i = 0; i < back.length; i++) h = Math.max(h, back[i]);
    S.haus = h;
    S.quad = F.erroreQuadratico(S.T, n, S.ordine);
    // i puntini
    if (n >= 3) {
      S.puntini = {
        smart: F.smartPoints(S.T.x, S.T.y, n, S.smartOrdine),
        unif: F.puntiniUniformi(S.T.x, S.T.y, n),
      };
      S.erroriPuntini = {
        smart: F.errorePuntini(S.T, S.puntini.smart, S.unione),
        unif: F.errorePuntini(S.T, S.puntini.unif, S.unione),
      };
      // la curva da disegnare: ~2000 punti al massimo
      const passo = Math.max(1, S.T.L / 2000);
      S.curvePuntini = {
        smart: F.unisci(S.puntini.smart.x, S.puntini.smart.y, S.unione, passo),
        unif: F.unisci(S.puntini.unif.x, S.puntini.unif.y, S.unione, passo),
      };
    } else {
      S.puntini = null; S.erroriPuntini = null; S.curvePuntini = null;
    }
    S.fis = F.fisica(S.T, n, S.ordine, S.par);
    aggiornaFisica();
    aggiornaMisure();
    ridisegnaGrafico();
  }

  const fmtM = (v) => (v == null || !isFinite(v)) ? "–" :
    v >= 100 ? `${Math.round(v)} m` : v >= 10 ? `${v.toFixed(0)} m` : `${v.toFixed(1).replace(".", ",")} m`;

  function aggiornaMisure() {
    const h = $("m-haus");
    h.textContent = fmtM(S.haus);
    const dentro = S.haus <= F.TOLL;
    h.className = "valore " + (dentro ? "dentro" : "fuori");
    const e = $("esito");
    e.textContent = dentro ? "in pista" : "fuori pista";
    e.className = "esito " + (dentro ? "dentro" : "fuori");
    $("m-quad").textContent = `${(100 * S.quad).toFixed(S.quad < 0.01 ? 2 : 1).replace(".", ",")}%`;
    const tipo = S.tipoPuntini;
    $("m-punt-nome").textContent =
      `con ${S.n} ${tipo === "smart" ? "smart points" : "puntini equispaziati"}${NOMI_UNIONE[S.unione]}`;
    $("m-punt").textContent = S.erroriPuntini ? fmtM(S.erroriPuntini[tipo]) : "–";
    const idx = S.T.ordini[S.ordine];
    const rmax = S.T.c.r[idx[0]], rmin = S.T.c.r[idx[Math.min(S.n, idx.length) - 1]];
    $("m-raggi").textContent = `${fmtM(rmax)} · ${rmin < 0.1 ? Math.round(rmin * 1000) + " mm" : rmin < 1 ? Math.round(rmin * 100) + " cm" : fmtM(rmin)}`;
    $("n-cerchi").textContent = S.n;
    document.querySelectorAll("#gettoni button").forEach((b) =>
      b.classList.toggle("attivo", +b.dataset.n === S.n));
  }

  /** Cerchi per la pista e per la forma, smart points, e le curve del grafico:
      per i circuiti i primi tre numeri sono già nei dati (gli stessi dell'articolo,
      con i puntini uniti da segmenti); il resto si calcola a pezzi per non bloccare
      la pagina. */
  function calcolaRiassunto() {
    const id = ++S.calcoloId;
    const T = S.T;
    const unione = S.unione;
    S.grafico = { cerchi: [], bassi: [], smart: [], unif: [] };
    S.riass = S.circuito
      ? { nPista: S.circuito.nPista, nForma: S.circuito.nForma,
          pSmart: unione === "segmenti" ? S.circuito.pSmart : undefined }
      : { nPista: undefined, nForma: F.minimoN((k) => F.erroreQuadratico(T, k), 0.01), pSmart: undefined };
    mostraRiassunto();
    const lavori = [];
    for (const n of N_GRAFICO) {
      lavori.push(() => S.grafico.cerchi.push([n, F.erroreCerchi(T, n, "grandi")]));
      lavori.push(() => S.grafico.bassi.push([n, F.erroreCerchi(T, n, "bassi")]));
      if (n >= 3) {
        lavori.push(() => S.grafico.unif.push([n, F.errorePuntini(T, F.puntiniUniformi(T.x, T.y, n), unione)]));
        if (n <= T.x.length)
          lavori.push(() => S.grafico.smart.push([n, F.errorePuntini(T, F.smartPoints(T.x, T.y, n, S.smartOrdine), unione)]));
      }
    }
    if (S.riass.pSmart === undefined) {
      // smart points per restare in pista: si provano tutti in ordine, fino a tutti i vertici
      let p = 3;
      const passoSmart = () => {
        for (let q = 0; q < 4 && S.riass.pSmart === undefined; q++, p++) {
          if (p > T.x.length) { S.riass.pSmart = null; break; }
          if (F.errorePuntini(T, F.smartPoints(T.x, T.y, p, S.smartOrdine), unione) <= F.TOLL) S.riass.pSmart = p;
        }
        mostraRiassunto();
        return S.riass.pSmart !== undefined;
      };
      lavori.push(function ripeti() { if (!passoSmart()) lavori.push(ripeti); });
    }
    if (!S.circuito) {
      // cerchi per restare in pista: si provano tutti in ordine (come nell'articolo)
      let k = 1;
      const passoPista = () => {
        for (let q = 0; q < 6 && S.riass.nPista === undefined; q++, k++) {
          if (k > 1024) { S.riass.nPista = null; break; }
          if (F.erroreCerchi(T, k, "grandi") <= F.TOLL) S.riass.nPista = k;
        }
        mostraRiassunto();
        return S.riass.nPista !== undefined;
      };
      lavori.push(function ripeti() { if (!passoPista()) lavori.push(ripeti); });
    }
    const avanti = () => {
      if (id !== S.calcoloId) return;
      const t0 = performance.now();
      while (lavori.length && performance.now() - t0 < 14) lavori.shift()();
      ridisegnaGrafico();
      if (lavori.length) setTimeout(avanti, 0);
    };
    setTimeout(avanti, 0);
  }

  function mostraRiassunto() {
    const r = S.riass || {};
    const v = (x) => x === undefined ? "…" : x === null ? "più di 1024" : String(x);
    $("m-npista").textContent = v(r.nPista);
    $("m-nforma").textContent = v(r.nForma);
    $("m-psmart").textContent = r.pSmart === null ? "mai" : v(r.pSmart);
    $("m-psmart-nome").textContent = r.pSmart === null
      ? `smart points per restare in pista: nemmeno con tutti i ${S.T ? S.T.x.length : ""} vertici${NOMI_UNIONE[S.unione]}`
      : `smart points per restare in pista${NOMI_UNIONE[S.unione]}`;
    const g = $("gettoni").querySelector(".pista");
    if (g) {
      if (r.nPista) { g.hidden = false; g.dataset.n = r.nPista; g.textContent = `in pista: ${r.nPista}`; }
      else g.hidden = true;
    }
  }

  // ------------------------------------------------------------ animazione
  let ultimo = performance.now();
  function frame(ora) {
    const dt = Math.min((ora - ultimo) / 1000, 0.1);
    ultimo = ora;
    if (S.play && S.T) {
      S.t = (S.t + dt / S.periodo) % 1;
      S.tf = (S.tf + dt / S.periodo) % 1;
    }
    disegna();
    requestAnimationFrame(frame);
  }

  function disegna() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, tela.width, tela.height);
    ctx.drawImage(fondo, 0, 0);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (S.inDisegno) { disegnaTratto(); return; }
    if (!S.T || !S.curva || !S.vista) return;
    const V = S.vista, cx = S.curva.x, cy = S.curva.y, m = cx.length;
    const passo = m > 4096 ? 2 : 1;
    ctx.lineJoin = "round"; ctx.lineCap = "round";

    // i puntini
    if (S.mostraPuntini && S.puntini) {
      const p = S.puntini[S.tipoPuntini], q = S.curvePuntini[S.tipoPuntini];
      percorso(ctx, q.x, q.y, true);
      ctx.strokeStyle = "rgba(43,194,138,0.85)"; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = COL.verde;
      const r = p.x.length > 120 ? 1.6 : 2.6;
      for (let i = 0; i < p.x.length; i++) {
        ctx.beginPath(); ctx.arc(V.X(p.x[i]), V.Y(p.y[i]), r, 0, 2 * Math.PI); ctx.fill();
      }
    }

    const fine = Math.floor(S.t * m);
    if (S.colore !== "pista" && S.fis) {
      // la curva colorata per velocità, curvatura o accelerazione (disegnata una volta)
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(strato, 0, 0);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    } else {
    // la curva intera, tenue
    percorso(ctx, cx, cy, true, passo);
    ctx.strokeStyle = "rgba(85,152,231,0.28)"; ctx.lineWidth = 1.2; ctx.stroke();

    // la parte già disegnata in questo giro: blu dentro la pista, rosso fuori
    const tratti = (dentro) => {
      ctx.beginPath();
      let aperto = false;
      for (let i = 0; i <= fine; i += passo) {
        const ok = (S.dist[i] <= F.TOLL) === dentro;
        if (ok) {
          if (!aperto) {
            const j = Math.max(0, i - passo);
            ctx.moveTo(V.X(cx[j]), V.Y(cy[j])); aperto = true;
          }
          ctx.lineTo(V.X(cx[i]), V.Y(cy[i]));
        } else aperto = false;
      }
      ctx.strokeStyle = dentro ? COL.blu : COL.rosso;
      ctx.lineWidth = 2.2; ctx.stroke();
    };
    tratti(true); tratti(false);
    }

    // i cerchi: dal più grande al più piccolo, ognuno sul bordo del precedente
    const c = S.T.c, idx = S.T.ordini[S.ordine].slice(0, S.n);
    const ord = idx.slice().sort((a, b) => c.r[b] - c.r[a]);
    let px = c.re[0], py = c.im[0];
    const ang = 2 * Math.PI * S.t;
    if (S.mostraCerchi) {
      ctx.lineWidth = 1;
      for (let q = 0; q < ord.length; q++) {
        const i = ord[q];
        const r = c.r[i] * V.s;
        const co = Math.cos(c.k[i] * ang), si = Math.sin(c.k[i] * ang);
        const qx = px + c.re[i] * co - c.im[i] * si, qy = py + c.re[i] * si + c.im[i] * co;
        if (r > 0.8) {
          const alfa = Math.max(0.12, 0.32 - q * 0.004);
          ctx.strokeStyle = `rgba(${COL.gesso},${alfa})`;
          ctx.beginPath(); ctx.arc(V.X(px), V.Y(py), r, 0, 2 * Math.PI); ctx.stroke();
          ctx.strokeStyle = `rgba(${COL.gesso},${Math.min(0.85, alfa * 2.6)})`;
          ctx.beginPath(); ctx.moveTo(V.X(px), V.Y(py)); ctx.lineTo(V.X(qx), V.Y(qy)); ctx.stroke();
        }
        px = qx; py = qy;
      }
    } else {
      px = cx[fine % m]; py = cy[fine % m];
    }
    // la penna
    ctx.fillStyle = COL.arancio;
    ctx.beginPath(); ctx.arc(V.X(px), V.Y(py), 4.5, 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = "rgba(235,104,52,0.35)"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(V.X(px), V.Y(py), 8, 0, 2 * Math.PI); ctx.stroke();

    if (S.macchina && S.fis) disegnaMonoposto(indiceMonoposto());
    if (S.tele && S.fis) aggiornaTele(S.macchina ? indiceMonoposto() : fine % m);
  }

  // ------------------------------------------------------------ fisica del giro
  const strato = document.createElement("canvas");   // la curva colorata

  /** L'indice del punto in cui si trova la monoposto: cerca nel tempo cumulato. */
  function indiceMonoposto() {
    const tm = S.fis.tempo, obiettivo = S.tf * S.fis.giro;
    let lo = 0, hi = tm.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (tm[mid] <= obiettivo) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  /** Il valore (tra 0 e 1) usato per colorare il punto i, e la tavolozza. */
  function scalaColore(i) {
    const f = S.fis, p = f.par;
    if (S.colore === "velocita") return colore("v", (f.v[i] * 3.6) / p.vMax);
    if (S.colore === "curvatura") return colore("v", 1 - Math.sqrt(Math.min(Math.abs(f.kap[i]) / 0.05, 1)));
    // accelerazione longitudinale: da -frenata (rosso) a +spinta (verde), 0 al centro
    const a = f.aLong[i];
    return colore("a", a < 0 ? 0.5 + 0.5 * a / p.aFreno : 0.5 + 0.5 * a / p.aSpinta);
  }

  function disegnaStrato() {
    strato.width = tela.width; strato.height = tela.height;
    const c = strato.getContext("2d");
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    const leg = $("scala-colori");
    if (!S.fis || !S.vista || S.colore === "pista" || S.inDisegno) { leg.hidden = true; return; }
    const V = S.vista, x = S.fis.z.x, y = S.fis.z.y, m = x.length, passo = 2;
    c.lineWidth = 3.2; c.lineCap = "round";
    // segmenti raggruppati per colore: un path per ogni tratto di colore costante
    let col = null;
    c.beginPath();
    for (let i = 0; i <= m; i += passo) {
      const j = i % m, k = (i + passo) % m;
      const cc = scalaColore(j);
      if (cc !== col) {
        if (col) { c.strokeStyle = col; c.stroke(); }
        c.beginPath(); col = cc;
      }
      c.moveTo(V.X(x[j]), V.Y(y[j])); c.lineTo(V.X(x[k]), V.Y(y[k]));
    }
    if (col) { c.strokeStyle = col; c.stroke(); }
    // la legenda
    const p = S.fis.par;
    leg.hidden = false;
    if (S.colore === "velocita") {
      $("sc-nome").textContent = "velocità"; $("sc-min").textContent = "0"; $("sc-max").textContent = `${p.vMax} km/h`;
      $("sc-barra").style.background = gradiente("v");
    } else if (S.colore === "curvatura") {
      $("sc-nome").textContent = "raggio di curva"; $("sc-min").textContent = "≤ 20 m"; $("sc-max").textContent = "dritto";
      $("sc-barra").style.background = gradiente("v");
    } else {
      $("sc-nome").textContent = "accelerazione lungo la pista";
      $("sc-min").textContent = `frenata −${String(p.aFreno).replace(".", ",")} g`;
      $("sc-max").textContent = `+${String(p.aSpinta).replace(".", ",")} g spinta`;
      $("sc-barra").style.background = gradiente("a");
    }
  }

  const tempoGiro = (T) => `${Math.floor(T / 60)}:${(T % 60).toFixed(3).padStart(6, "0").replace(".", ",")}`;
  const kmh = (v) => `${Math.round(v * 3.6)} km/h`;

  function aggiornaFisica() {
    const f = S.fis;
    let vmin = Infinity, kmax = 0;
    for (let i = 0; i < f.v.length; i++) { vmin = Math.min(vmin, f.v[i]); kmax = Math.max(kmax, Math.abs(f.kap[i])); }
    $("f-giro").textContent = tempoGiro(f.giro);
    $("f-media").textContent = kmh(f.L / f.giro);
    $("f-min").textContent = kmh(vmin);
    $("f-rmin").textContent = fmtM(1 / kmax);
    disegnaStrato();
    disegnaTele();
  }

  /** Una monoposto vista dall'alto (disegno generico), lunga 5,6 m ma mai meno di 32 px. */
  function disegnaMonoposto(i) {
    const f = S.fis, V = S.vista;
    const X = V.X(f.z.x[i]), Y = V.Y(f.z.y[i]);
    const ang = Math.atan2(-f.d1.y[i], f.d1.x[i]);
    const Lp = Math.max(5.6 * V.s, 32);
    ctx.save();
    ctx.translate(X, Y); ctx.rotate(ang); ctx.scale(Lp, Lp);
    ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 6;
    const rett = (x0, y0, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x0, y0, w, h); };
    // ruote
    for (const [x0, y0] of [[0.2, -0.2], [0.2, 0.13], [-0.36, -0.21], [-0.36, 0.13]])
      rett(x0, y0, 0.15, 0.08, "#111316");
    ctx.shadowBlur = 0;
    // alettoni
    rett(0.42, -0.19, 0.07, 0.38, "#ECEAE4");
    rett(-0.52, -0.16, 0.08, 0.32, "#ECEAE4");
    // scocca
    ctx.fillStyle = COL.arancio;
    ctx.beginPath();
    ctx.moveTo(0.48, -0.025); ctx.lineTo(0.48, 0.025);
    ctx.lineTo(0.1, 0.06); ctx.lineTo(0.02, 0.13); ctx.lineTo(-0.3, 0.12);
    ctx.lineTo(-0.44, 0.05); ctx.lineTo(-0.44, -0.05);
    ctx.lineTo(-0.3, -0.12); ctx.lineTo(0.02, -0.13); ctx.lineTo(0.1, -0.06);
    ctx.closePath(); ctx.fill();
    // abitacolo e striscia
    rett(-0.36, -0.012, 0.84, 0.024, "rgba(236,234,228,0.85)");
    ctx.fillStyle = "#15171B";
    ctx.beginPath(); ctx.ellipse(-0.04, 0, 0.09, 0.05, 0, 0, 2 * Math.PI); ctx.fill();
    ctx.restore();
    // la velocità accanto alla monoposto
    ctx.font = "600 12px 'Barlow Condensed', system-ui, sans-serif";
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    const testo = kmh(f.v[i]);
    const tw = ctx.measureText(testo).width;
    const lx = X + Lp * 0.55 + 4, ly = Y - Lp * 0.55;
    ctx.fillStyle = "rgba(21,23,27,0.8)";
    ctx.fillRect(lx - 3, ly - 8, tw + 6, 16);
    ctx.fillStyle = COL.gesso ? `rgb(${COL.gesso})` : "#fff";
    ctx.fillText(testo, lx, ly);
  }

  // ---------------- telemetria
  const tele = $("tele"), tctx = tele.getContext("2d");
  const teleFondo = document.createElement("canvas");
  let teleGeo = null, ultimaLettura = 0;

  function disegnaTele() {
    if (!S.tele || !S.fis) return;
    const r = tele.getBoundingClientRect();
    if (!r.width) return;
    const d = Math.min(window.devicePixelRatio || 1, 2.5);
    tele.width = Math.round(r.width * d); tele.height = Math.round(r.height * d);
    teleFondo.width = tele.width; teleFondo.height = tele.height;
    const c = teleFondo.getContext("2d");
    c.setTransform(d, 0, 0, d, 0, 0);
    const w = r.width, h = r.height, ml = 44, mr = 10, mt = 8, mb = 22;
    const f = S.fis, m = f.v.length, Lkm = f.L / 1000;
    let serie, y0, y1, ticks, fmt, unita;
    if (S.grandezza === "velocita") {
      serie = [{ dati: (i) => f.v[i] * 3.6, col: COL.arancio }];
      y0 = 0; y1 = Math.max(100, Math.ceil(f.par.vMax / 50) * 50 + 10);
      ticks = [0, 100, 200, 300].filter((t) => t <= y1); fmt = (t) => t; unita = "km/h";
    } else if (S.grandezza === "curvatura") {
      // curvatura con segno (1/km): positiva a sinistra, negativa a destra; tagliata a 100
      serie = [{ dati: (i) => Math.max(-100, Math.min(100, f.kap[i] * 1000)), col: COL.blu }];
      y0 = -100; y1 = 100; ticks = [-100, -50, 0, 50, 100]; fmt = (t) => t; unita = "1/km";
    } else {
      serie = [
        { dati: (i) => f.aLong[i], col: COL.verde, nome: "lungo la pista (spinta +, frenata −)" },
        { dati: (i) => f.aLat[i], col: COL.viola, nome: "laterale (sinistra +, destra −)" },
      ];
      const amax = Math.ceil(Math.max(f.par.aLat, f.par.aFreno, f.par.aSpinta) + 0.5);
      y0 = -amax; y1 = amax; ticks = []; for (let t = -amax; t <= amax; t += amax > 4 ? 2 : 1) ticks.push(t);
      fmt = (t) => t; unita = "g";
    }
    const X = (s) => ml + (s / Lkm) * (w - ml - mr);
    const Y = (v) => mt + (1 - (v - y0) / (y1 - y0)) * (h - mt - mb);
    teleGeo = { X, Y, serie, ml, mr, mt, mb, w, h, d };
    c.clearRect(0, 0, w, h);
    c.font = "11px Barlow, system-ui, sans-serif";
    c.strokeStyle = COL.griglia; c.fillStyle = COL.tenue; c.lineWidth = 1;
    c.textAlign = "right"; c.textBaseline = "middle";
    for (const t of ticks) {
      c.beginPath(); c.moveTo(ml, Y(t)); c.lineTo(w - mr, Y(t)); c.stroke();
      c.fillText(fmt(t), ml - 6, Y(t));
    }
    c.save(); c.translate(11, mt + (h - mt - mb) / 2); c.rotate(-Math.PI / 2);
    c.textAlign = "center"; c.fillText(unita, 0, 0); c.restore();
    c.textAlign = "center"; c.textBaseline = "top";
    const passoKm = Lkm > 4 ? 1 : 0.5;
    for (let s = 0; s <= Lkm + 1e-9; s += passoKm) {
      c.fillText(s === 0 ? "0" : `${String(+s.toFixed(1)).replace(".", ",")} km`, X(s), h - mb + 5);
    }
    for (const se of serie) {
      c.strokeStyle = se.col; c.lineWidth = 1.4;
      c.beginPath();
      for (let i = 0; i < m; i += 2) {
        const xx = X(f.s[i] / 1000), yy = Y(se.dati(i));
        i ? c.lineTo(xx, yy) : c.moveTo(xx, yy);
      }
      c.stroke();
    }
    $("tele-legenda").innerHTML = serie.filter((se) => se.nome)
      .map((se) => `<span><i style="background:${se.col}"></i>${se.nome}</span>`).join("");
  }

  function aggiornaTele(i) {
    if (!teleGeo) return;
    const g = teleGeo, c = tctx, f = S.fis;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, tele.width, tele.height);
    c.drawImage(teleFondo, 0, 0);
    c.setTransform(g.d, 0, 0, g.d, 0, 0);
    const xx = g.X(f.s[i] / 1000);
    c.strokeStyle = "rgba(236,234,228,0.55)"; c.lineWidth = 1;
    c.beginPath(); c.moveTo(xx, g.mt); c.lineTo(xx, g.h - g.mb); c.stroke();
    for (const se of g.serie) {
      c.fillStyle = se.col;
      c.beginPath(); c.arc(xx, g.Y(Math.max(-1e9, se.dati(i))), 4, 0, 2 * Math.PI); c.fill();
    }
    const ora = performance.now();
    if (ora - ultimaLettura > 120) {
      ultimaLettura = ora;
      $("t-crono").textContent = tempoGiro(f.tempo[i]);
      $("t-v").textContent = kmh(f.v[i]);
      const R = 1 / Math.abs(f.kap[i]);
      $("t-r").textContent = R > 2000 ? "dritto" : fmtM(R);
      const al = f.aLong[i], at = Math.abs(f.aLat[i]);
      $("t-a").textContent = `${al >= 0 ? "+" : "−"}${Math.abs(al).toFixed(1).replace(".", ",")} g · ${at.toFixed(1).replace(".", ",")} g lat.`;
    }
  }

  // ------------------------------------------------------------ grafico
  const graf = $("grafico"), gctx = graf.getContext("2d");
  function ridisegnaGrafico() {
    const r = graf.getBoundingClientRect();
    if (!r.width) return;
    const d = Math.min(window.devicePixelRatio || 1, 2.5);
    if (graf.width !== Math.round(r.width * d)) { graf.width = Math.round(r.width * d); graf.height = Math.round(r.height * d); }
    const w = r.width, h = r.height, c = gctx;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.clearRect(0, 0, w, h);
    if (!S.grafico) return;
    const ml = 38, mr = 8, mt = 8, mb = 24;
    const lx0 = Math.log(1), lx1 = Math.log(NMAX);
    let ymax = 10;
    for (const k in S.grafico) for (const [, e] of S.grafico[k]) if (isFinite(e)) ymax = Math.max(ymax, e);
    const ly0 = Math.log(0.3), ly1 = Math.log(ymax * 1.3);
    const X = (n) => ml + (Math.log(n) - lx0) / (lx1 - lx0) * (w - ml - mr);
    const Y = (e) => mt + (1 - (Math.log(Math.max(e, 0.3)) - ly0) / (ly1 - ly0)) * (h - mt - mb);
    c.font = "11px Barlow, system-ui, sans-serif";
    c.fillStyle = COL.tenue; c.strokeStyle = COL.griglia; c.lineWidth = 1;
    c.textAlign = "right"; c.textBaseline = "middle";
    for (const e of [1, 10, 100, 1000]) {
      if (Math.log(e) > ly1) continue;
      c.beginPath(); c.moveTo(ml, Y(e)); c.lineTo(w - mr, Y(e)); c.stroke();
      c.fillText(e >= 1000 ? "1 km" : e + " m", ml - 5, Y(e));
    }
    c.textAlign = "center"; c.textBaseline = "top";
    for (const n of [1, 4, 16, 64, 256]) {
      c.beginPath(); c.moveTo(X(n), mt); c.lineTo(X(n), h - mb); c.stroke();
      c.fillText(n, X(n), h - mb + 5);
    }
    // 6 m
    c.strokeStyle = "rgba(43,194,138,0.7)"; c.setLineDash([3, 3]);
    c.beginPath(); c.moveTo(ml, Y(F.TOLL)); c.lineTo(w - mr, Y(F.TOLL)); c.stroke();
    c.setLineDash([]);
    c.fillStyle = COL.verde; c.textAlign = "left"; c.textBaseline = "bottom";
    c.fillText("6 m", ml + 3, Y(F.TOLL) - 2);
    const linea = (dati, col, tratt) => {
      const pts = dati.slice().sort((a, b) => a[0] - b[0]).filter((p) => isFinite(p[1]) && p[1] > 0);
      if (pts.length < 2) return;
      c.strokeStyle = col; c.lineWidth = 1.8; c.setLineDash(tratt ? [5, 3] : []);
      c.beginPath();
      pts.forEach(([n, e], i) => (i ? c.lineTo(X(n), Y(e)) : c.moveTo(X(n), Y(e))));
      c.stroke(); c.setLineDash([]);
    };
    linea(S.grafico.unif, COL.verde);
    linea(S.grafico.bassi, COL.viola, true);
    linea(S.grafico.cerchi, COL.blu);
    linea(S.grafico.smart, COL.arancio);
    // dove siamo
    if (S.haus != null) {
      c.strokeStyle = "rgba(236,234,228,0.5)"; c.lineWidth = 1;
      c.beginPath(); c.moveTo(X(S.n), mt); c.lineTo(X(S.n), h - mb); c.stroke();
      c.fillStyle = S.haus <= F.TOLL ? COL.verde : COL.rosso;
      c.beginPath(); c.arc(X(S.n), Y(S.haus), 4, 0, 2 * Math.PI); c.fill();
    }
  }

  // ------------------------------------------------------------ comandi
  const cursore = $("cerchi");
  const daCursore = (v) => Math.max(1, Math.round(Math.exp((v / 1000) * Math.log(NMAX))));
  const aCursore = (n) => Math.round((Math.log(n) / Math.log(NMAX)) * 1000);

  function impostaN(n) {
    S.n = Math.max(1, Math.min(NMAX, Math.round(n)));
    cursore.value = aCursore(S.n);
    aggiornaCurva();
  }

  let attesa = null;
  cursore.addEventListener("input", () => {
    const n = daCursore(+cursore.value);
    $("n-cerchi").textContent = n;
    if (attesa) cancelAnimationFrame(attesa);
    attesa = requestAnimationFrame(() => { S.n = n; aggiornaCurva(); });
  });
  $("meno").addEventListener("click", () => impostaN(S.n - 1));
  $("piu").addEventListener("click", () => impostaN(S.n + 1));

  const gettoni = $("gettoni");
  for (const n of GETTONI) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = n; b.dataset.n = n;
    b.addEventListener("click", () => impostaN(n));
    gettoni.appendChild(b);
  }
  const bp = document.createElement("button");
  bp.type = "button"; bp.className = "pista"; bp.hidden = true;
  bp.title = "Il minimo numero di cerchi per non uscire mai di pista";
  bp.addEventListener("click", () => impostaN(+bp.dataset.n));
  gettoni.appendChild(bp);

  function gruppoRadio(selettore, attr, quando) {
    const bs = document.querySelectorAll(selettore);
    bs.forEach((b) => b.addEventListener("click", () => {
      bs.forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      quando(b.dataset[attr]);
    }));
  }
  gruppoRadio("[data-ordine]", "ordine", (v) => { S.ordine = v; aggiornaCurva(); });

  $("mostra-cerchi").addEventListener("change", (e) => { S.mostraCerchi = e.target.checked; });
  $("mostra-puntini").addEventListener("change", (e) => {
    S.mostraPuntini = e.target.checked;
    document.querySelector(".l-p").style.opacity = e.target.checked ? 1 : 0.4;
  });
  document.querySelector(".l-p").style.opacity = 0.4;
  const accendiPuntini = () => {
    if (!S.mostraPuntini) {
      S.mostraPuntini = true; $("mostra-puntini").checked = true;
      document.querySelector(".l-p").style.opacity = 1;
    }
  };
  gruppoRadio("[data-tipo-puntini]", "tipoPuntini", (v) => { S.tipoPuntini = v; accendiPuntini(); aggiornaMisure(); });
  const NOTE_UNIONE = {
    segmenti: "Come nel gioco: ogni puntino è unito al successivo da un segmento.",
    cubica: "Una cubica tra ogni coppia di puntini, raccordate con velocità e curvatura continue.",
    catmull: "Catmull-Rom centripeta: morbida, senza riccioli, resta vicina ai puntini.",
  };
  gruppoRadio("[data-unione]", "unione", (v) => {
    S.unione = v;
    $("nota-unione").textContent = NOTE_UNIONE[v];
    $("leg-smart").textContent = "smart points" + NOMI_UNIONE_BREVI[v];
    $("leg-unif").textContent = "puntini equispaziati" + NOMI_UNIONE_BREVI[v];
    accendiPuntini();
    if (S.T) { aggiornaCurva(); calcolaRiassunto(); }
  });
  gruppoRadio("[data-unione-mia]", "unioneMia", (v) => {
    S.unioneMia = v;
    if (S.mioDisegno && S.mioDisegno.modo === "puntini") usaMioDisegno();
  });

  // fisica del giro
  $("mostra-macchina").addEventListener("change", (e) => { S.macchina = e.target.checked; });
  $("mostra-tele").addEventListener("change", (e) => {
    S.tele = e.target.checked;
    $("telemetria").hidden = !S.tele;
    if (S.tele) disegnaTele();
  });
  gruppoRadio("[data-colore]", "colore", (v) => {
    S.colore = v;
    document.querySelector(".legenda").style.opacity = v === "pista" ? 1 : 0.4;
    disegnaStrato();
  });
  gruppoRadio("[data-grandezza]", "grandezza", (v) => { S.grandezza = v; disegnaTele(); });
  const PAR = { aLat: (v) => `${v.toFixed(1).replace(".", ",")} g`, aFreno: (v) => `${v.toFixed(1).replace(".", ",")} g`,
    aSpinta: (v) => `${v.toFixed(1).replace(".", ",")} g`, vMax: (v) => `${v} km/h` };
  let attesaPar = null;
  for (const k of Object.keys(PAR)) {
    $("p-" + k).addEventListener("input", (e) => {
      S.par[k] = +e.target.value;
      $("o-" + k).textContent = PAR[k](S.par[k]);
      if (attesaPar) cancelAnimationFrame(attesaPar);
      attesaPar = requestAnimationFrame(() => {
        if (!S.T) return;
        S.fis = F.fisica(S.T, S.n, S.ordine, S.par);
        aggiornaFisica();
      });
    });
  }
  $("p-reset").addEventListener("click", () => {
    S.par = Object.assign({}, F.PARAMETRI);
    for (const k of Object.keys(PAR)) { $("p-" + k).value = S.par[k]; $("o-" + k).textContent = PAR[k](S.par[k]); }
    if (S.T) { S.fis = F.fisica(S.T, S.n, S.ordine, S.par); aggiornaFisica(); }
  });

  $("play").addEventListener("click", () => {
    S.play = !S.play;
    $("play").textContent = S.play ? "❚❚" : "▶";
    $("play").setAttribute("aria-label", S.play ? "Pausa" : "Avvia");
  });
  const velocita = $("velocita");
  const daVelocita = () => { S.periodo = 40 * Math.pow(0.06, +velocita.value / 100); };
  velocita.addEventListener("input", daVelocita);
  daVelocita();

  // scelta del circuito
  const ordinati = CIRCUITI.slice().sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  const scelta = $("scelta");
  for (const v of ordinati) {
    const o = document.createElement("option");
    o.value = v.id; o.textContent = `${v.nome} · ${v.nomeCompleto}`;
    scelta.appendChild(o);
  }
  scelta.addEventListener("change", () => caricaCircuito(CIRCUITI.find((v) => v.id === scelta.value)));
  const sposta = (d) => {
    const i = ordinati.findIndex((v) => v.id === scelta.value);
    caricaCircuito(ordinati[(i + d + ordinati.length) % ordinati.length]);
  };
  $("prec").addEventListener("click", () => sposta(-1));
  $("succ").addEventListener("click", () => sposta(+1));

  // ------------------------------------------------------------ schede
  function vaiA(scheda) {
    S.scheda = scheda;
    const disegno = scheda === "disegno";
    $("scheda-circuiti").setAttribute("aria-selected", String(!disegno));
    $("scheda-disegno").setAttribute("aria-selected", String(disegno));
    $("pannello-circuiti").hidden = disegno;
    $("pannello-disegno").hidden = !disegno;
    box.classList.toggle("disegno", disegno);
    if (disegno) {
      if (!S.mioDisegno) iniziaDisegno();
      else usaMioDisegno();
    } else {
      S.inDisegno = false;
      $("invito").hidden = true;
      $("scala").hidden = false;
      caricaCircuito(S.ultimoCircuito || CIRCUITI.find((v) => v.id === "it-1922"));
    }
  }
  $("scheda-circuiti").addEventListener("click", () => { if (S.scheda !== "circuiti") vaiA("circuiti"); });
  $("scheda-disegno").addEventListener("click", () => {
    if (S.scheda !== "disegno") { S.ultimoCircuito = S.circuito; vaiA("disegno"); }
  });

  // ------------------------------------------------------------ disegno a mano
  function iniziaDisegno() {
    S.inDisegno = true;
    S.tratto = [];
    S.T = null; S.curva = null; S.circuito = null; S.calcoloId++; S.puntiniMiei = null;
    S.fis = null; disegnaStrato();
    if (S.tele) { tctx.setTransform(1, 0, 0, 1, 0, 0); tctx.clearRect(0, 0, tele.width, tele.height); teleGeo = null; }
    S.grafico = null; S.haus = null;
    $("invito").hidden = false;
    $("invito-testo").innerHTML = S.modoDisegno === "mano"
      ? "Disegna un circuito con il dito o con il mouse.<br>Quando lo lasci, si chiude da solo."
      : "Tocca la tela per mettere i puntini, in ordine.<br>Poi premi «chiudi il circuito».";
    $("cartiglio-nome").textContent = "Il tuo circuito";
    $("cartiglio-info").textContent = "";
    $("esito").className = "esito"; $("esito").textContent = "";
    $("scala").hidden = true;
    ["m-haus", "m-quad", "m-punt", "m-npista", "m-nforma", "m-psmart", "m-raggi"].forEach((id) => { $(id).textContent = "–"; $(id).className = "valore"; });
    aggiornaBottoniDisegno();
    const c = fondo.getContext("2d");
    c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, W, H);
    // una griglia leggera, come un foglio a quadretti
    c.strokeStyle = COL.griglia; c.lineWidth = 1;
    for (let x = 20; x < W; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    for (let y = 20; y < H; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    ridisegnaGrafico();
  }

  function aggiornaBottoniDisegno() {
    const pu = S.modoDisegno === "puntini";
    $("annulla").hidden = !pu || !S.inDisegno;
    $("chiudi").hidden = !pu || !S.inDisegno;
    $("chiudi").disabled = S.tratto.length < 3;
    $("annulla").disabled = S.tratto.length < 1;
    $("box-unione-mia").hidden = !pu;
    $("nota-disegno").textContent = pu
      ? "Ogni tocco è un puntino numerato, come nel gioco. Ne servono almeno 3."
      : "Traccia la pista tenendo premuto; quando la lasci si chiude da sola.";
  }

  gruppoRadio("[data-modo-disegno]", "modoDisegno", (v) => {
    S.modoDisegno = v; iniziaDisegno();
  });
  $("ridisegna").addEventListener("click", () => { S.mioDisegno = null; iniziaDisegno(); });
  $("annulla").addEventListener("click", () => { S.tratto.pop(); aggiornaBottoniDisegno(); });
  $("chiudi").addEventListener("click", () => finisciDisegno());
  $("lunghezza").addEventListener("change", (e) => {
    S.lunghezza = +e.target.value;
    if (S.mioDisegno) usaMioDisegno();
  });

  function puntoEvento(e) {
    const r = tela.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  tela.addEventListener("pointerdown", (e) => {
    if (S.scheda !== "disegno") return;
    if (!S.inDisegno) iniziaDisegno();
    e.preventDefault();
    const p = puntoEvento(e);
    if (S.modoDisegno === "puntini") {
      S.tratto.push(p);
      $("invito").hidden = true;
      aggiornaBottoniDisegno();
      return;
    }
    tela.setPointerCapture(e.pointerId);
    S.disegnando = true;
    S.tratto = [p];
    $("invito").hidden = true;
  });
  tela.addEventListener("pointermove", (e) => {
    if (!S.disegnando) return;
    const p = puntoEvento(e), q = S.tratto[S.tratto.length - 1];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 3) S.tratto.push(p);
  });
  const finePuntatore = () => {
    if (!S.disegnando) return;
    S.disegnando = false;
    let L = 0;
    for (let i = 1; i < S.tratto.length; i++)
      L += Math.hypot(S.tratto[i][0] - S.tratto[i - 1][0], S.tratto[i][1] - S.tratto[i - 1][1]);
    if (S.tratto.length < 8 || L < 80) {
      S.tratto = [];
      $("invito").hidden = false;
      return;
    }
    finisciDisegno();
  };
  tela.addEventListener("pointerup", finePuntatore);
  tela.addEventListener("pointercancel", finePuntatore);

  function disegnaTratto() {
    const t = S.tratto;
    if (!t.length) return;
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    if (S.modoDisegno === "puntini") {
      ctx.strokeStyle = "rgba(236,234,228,0.55)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); t.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      if (t.length >= 3) {
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(...t[t.length - 1]); ctx.lineTo(...t[0]); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.font = "600 12px Barlow, system-ui, sans-serif";
      ctx.textAlign = "left"; ctx.textBaseline = "bottom";
      t.forEach(([x, y], i) => {
        ctx.fillStyle = COL.arancio;
        ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 2 * Math.PI); ctx.fill();
        ctx.fillStyle = "rgba(236,234,228,0.9)";
        ctx.fillText(i + 1, x + 5, y - 3);
      });
    } else {
      ctx.strokeStyle = COL.arancio; ctx.lineWidth = 3;
      ctx.beginPath(); t.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    }
  }

  function finisciDisegno() {
    if (S.tratto.length < 3) return;
    S.mioDisegno = { punti: S.tratto.slice(), modo: S.modoDisegno };
    usaMioDisegno();
  }

  function usaMioDisegno() {
    const d = S.mioDisegno;
    // pixel -> metri: y verso l'alto, poi scala per avere la lunghezza scelta
    let x = Float64Array.from(d.punti, (p) => p[0]);
    let y = Float64Array.from(d.punti, (p) => -p[1]);
    // via i punti doppi (incluso l'ultimo uguale al primo)
    const tx = [], ty = [];
    for (let i = 0; i < x.length; i++) {
      const j = (i + 1) % x.length;
      if (Math.hypot(x[j] - x[i], y[j] - y[i]) > 1e-6) { tx.push(x[i]); ty.push(y[i]); }
    }
    if (tx.length < 3) { iniziaDisegno(); return; }
    x = Float64Array.from(tx); y = Float64Array.from(ty);
    // i puntini disegnati, uniti da segmenti o da una spline (~600 vertici)
    const puntiniMiei = d.modo === "puntini" ? { x: Float64Array.from(x), y: Float64Array.from(y) } : null;
    if (puntiniMiei && S.unioneMia !== "segmenti") {
      const c = F.unisci(x, y, S.unioneMia, F.lunghezza(x, y) / 600);
      x = c.x; y = c.y;
    }
    const k = S.lunghezza / F.lunghezza(x, y);
    let mx = 0, my = 0;
    for (let i = 0; i < x.length; i++) { mx += x[i]; my += y[i]; }
    mx /= x.length; my /= y.length;
    for (let i = 0; i < x.length; i++) { x[i] = (x[i] - mx) * k; y[i] = (y[i] - my) * k; }
    if (puntiniMiei) {
      for (let i = 0; i < puntiniMiei.x.length; i++) {
        puntiniMiei.x[i] = (puntiniMiei.x[i] - mx) * k; puntiniMiei.y[i] = (puntiniMiei.y[i] - my) * k;
      }
    }
    S.puntiniMiei = puntiniMiei;
    S.inDisegno = false;
    S.circuito = null;
    $("invito").hidden = true;
    $("scala").hidden = false;
    aggiornaBottoniDisegno();
    $("cartiglio-nome").textContent = "Il tuo circuito";
    $("cartiglio-info").textContent =
      `${(S.lunghezza / 1000).toFixed(1).replace(".", ",")} km · ` + (d.modo === "puntini"
        ? `${puntiniMiei.x.length} puntini uniti da ${{ segmenti: "segmenti", cubica: "una spline cubica", catmull: "una Catmull-Rom" }[S.unioneMia]}`
        : `${x.length} punti del tratto`);
    impostaTracciato(x, y);
  }

  // ------------------------------------------------------------ classifica
  const corpo = document.querySelector("#classifica tbody");
  const maxP = Math.max(...CIRCUITI.map((v) => v.nPista));
  const maxF = Math.max(...CIRCUITI.map((v) => v.nForma));
  let ordineTab = { col: "nPista", su: true };
  function riempiTabella() {
    const { col, su } = ordineTab;
    const righe = CIRCUITI.slice().sort((a, b) => {
      const va = a[col], vb = b[col];
      const r = typeof va === "string" ? va.localeCompare(vb, "it") : va - vb;
      return su ? r : -r;
    });
    corpo.innerHTML = "";
    for (const v of righe) {
      const tr = document.createElement("tr");
      tr.dataset.id = v.id;
      if (S.circuito && S.circuito.id === v.id) tr.classList.add("scelto");
      tr.innerHTML =
        `<td>${v.nome}</td><td class="nasc tenue">${v.luogo}</td>` +
        `<td class="num">${(v.L / 1000).toFixed(2).replace(".", ",")}</td>` +
        `<td class="num nasc">${v.theta}°</td>` +
        `<td class="num forma"><span class="barra" style="width:${(36 * v.nForma) / maxF}px"></span>${v.nForma}</td>` +
        `<td class="num"><span class="barra" style="width:${(36 * v.nPista) / maxP}px"></span>${v.nPista}</td>` +
        `<td class="num">${v.pSmart}</td><td class="num nasc">${v.pUnif}</td>`;
      tr.addEventListener("click", () => {
        if (S.scheda !== "circuiti") vaiA("circuiti");
        caricaCircuito(v);
        box.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      corpo.appendChild(tr);
    }
    document.querySelectorAll("#classifica th").forEach((th) => {
      if (th.dataset.col === col) th.setAttribute("aria-sort", su ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    });
  }
  document.querySelectorAll("#classifica th").forEach((th) => th.addEventListener("click", () => {
    const col = th.dataset.col;
    ordineTab = { col, su: ordineTab.col === col ? !ordineTab.su : true };
    riempiTabella();
  }));

  // ------------------------------------------------------------ avvio
  window.addEventListener("resize", () => { ridimensiona(); if (S.inDisegno) iniziaDisegnoFondo(); });
  function iniziaDisegnoFondo() { if (S.inDisegno) { const t = S.tratto; iniziaDisegno(); S.tratto = t; $("invito").hidden = t.length > 0; aggiornaBottoniDisegno(); } }
  riempiTabella();
  const iniziale = new URLSearchParams(location.search).get("circuito");
  ridimensiona();
  cursore.value = aCursore(S.n);
  caricaCircuito(CIRCUITI.find((v) => v.id === iniziale || v.nome === iniziale) || CIRCUITI.find((v) => v.id === "it-1922"));
  requestAnimationFrame(frame);
})();
