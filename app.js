// app.js — la página: cargar foto, ajustes, vistas y descargas.
(function () {
  "use strict";
  const { makePattern, drawSymbol, EMPTY } = globalThis.PuntoCruz;
  const { buildPDF, center } = globalThis.PuntoCruzPDF;
  const $ = (id) => document.getElementById(id);
  const DEFAULTS = { foto: { colors: 30, longCm: 20 }, dibujo: { colors: 12, longCm: 15 } };
  const MIN_PTS = 10, MAX_PTS = 300;
  const FABRIC_RGB = [243, 239, 230];
  const state = { img: null, mode: "foto", tab: "stitched", pattern: null, wcm: 18, hl: null, work: null };
  // wcm: ancho terminado en cm · hl: hilo resaltado (índice) · work: el bordado guardado { title, pattern, done }
  const bordando = () => !!state.work && state.pattern === state.work.pattern;

  // ---------- cargar la foto ----------
  async function loadFile(file) {
    $("err").hidden = true;
    if (!file) return;
    let src;
    try {
      src = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (_) {
      try {
        src = await new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = URL.createObjectURL(file); });
      } catch (_) {
        $("err").textContent = "No pude abrir esa imagen. Si es una foto de iPhone en formato HEIC, compártela o guárdala como JPG y vuelve a intentar.";
        $("err").hidden = false;
        return;
      }
    }
    const w0 = src.width, h0 = src.height, s = Math.min(1, 1200 / Math.max(w0, h0)); // fotos grandes: se achican primero
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w0 * s)); c.height = Math.max(1, Math.round(h0 * s));
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, c.width, c.height);
    state.img = ctx.getImageData(0, 0, c.width, c.height);

    setMode(looksLikeDrawing(state.img) ? "dibujo" : "foto");
    // Un dibujo sobre fondo blanco o casi blanco: el fondo no se borda (es la tela).
    $("nobg").checked = state.mode === "dibujo" && whiteBorder(state.img);
    $("title").value = niceTitle(file.name);
    state.hl = null;
    showDesign();
    update();
  }

  // Un dibujo o logo tiene pocos colores que cubren casi todo; una foto, miles. Se agrupa grueso
  // (16 niveles por canal) para que un dibujo comprimido por WhatsApp siga contando como dibujo.
  function looksLikeDrawing(img) {
    const m = new Map(), d = img.data;
    let n = 0;
    const step = Math.max(1, Math.floor(d.length / 4 / 40000)) * 4;
    for (let i = 0; i < d.length; i += step) {
      if (d[i + 3] < 128) continue;
      const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
      m.set(k, (m.get(k) || 0) + 1); n++;
    }
    const top = [...m.values()].sort((a, b) => b - a).slice(0, 24).reduce((a, b) => a + b, 0);
    return n > 0 && top / n > 0.8;
  }

  // ¿El borde de la imagen es casi todo blanco? (Lo transparente no cuenta: ya queda sin bordar, y si
  // se contara, en un PNG recortado se borraría la figura que toca el borde.)
  function whiteBorder(img) {
    const { width: w, height: h, data: d } = img;
    let n = 0, white = 0;
    const look = (x, y) => {
      const i = (y * w + x) * 4;
      n++;
      if (d[i + 3] >= 128 && d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) white++;
    };
    for (let x = 0; x < w; x += 2) { look(x, 0); look(x, h - 1); }
    for (let y = 0; y < h; y += 2) { look(0, y); look(w - 1, y); }
    return white / n > 0.9;
  }

  function niceTitle(name) {
    const base = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
    if (!base || /^(img|dsc|pxl|photo|image|whatsapp|screenshot|captura|foto)\b/i.test(base) || /^\d[\d ]*$/.test(base)) return "Mi diseño";
    return base.charAt(0).toUpperCase() + base.slice(1);
  }

  // ---------- ajustes ----------
  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    $("colors").value = DEFAULTS[mode].colors;
    setLongSide(DEFAULTS[mode].longCm);
  }

  // ---------- tamaño en cm ----------
  // El ancho en cm manda; el alto sale de la proporción de la foto y los puntos, de la tela.
  const ratio = () => state.img.height / state.img.width;
  function setLongSide(cmLong) { state.wcm = ratio() > 1 ? cmLong / ratio() : cmLong; }
  function stitchesWide() {
    const fab = +$("fabric").value;
    const maxW = Math.min(MAX_PTS, MAX_PTS / ratio()), minW = Math.max(MIN_PTS, MIN_PTS / ratio());
    return Math.round(Math.min(maxW, Math.max(minW, (state.wcm / 2.54) * fab)));
  }

  let timer = 0;
  function update(from) {
    clearTimeout(timer);
    const fab = +$("fabric").value, W = stitchesWide(), H = Math.round(W * ratio());
    const wcm = (W / fab) * 2.54, hcm = (H / fab) * 2.54;
    // No se reescribe la casilla que ella está escribiendo.
    if (from !== "wcm") $("wcm").value = round1(wcm);
    if (from !== "hcm") $("hcm").value = round1(hcm);
    const longCm = Math.max(wcm, hcm);
    document.querySelectorAll("[data-cm]").forEach((b) => b.setAttribute("aria-pressed", String(Math.abs(+b.dataset.cm - longCm) < 0.3)));
    $("widthOut").textContent = `${W} × ${H} puntos`;
    $("colorsOut").textContent = $("colors").value;
    const big = W * H > 40000 ? " Es un diseño grande: muchas horas de bordado." : "";
    $("sizeHint").textContent = `Son ${W} × ${H} puntos en Aida ${fab}.${big}`;
    timer = setTimeout(compute, 120);
  }
  const round1 = (x) => Math.round(x * 2) / 2; // de a medio centímetro

  function compute() {
    state.pattern = makePattern(state.img, {
      width: stitchesWide(), colors: +$("colors").value, mode: state.mode,
      fabric: +$("fabric").value, noBackground: $("nobg").checked,
    });
    render();
  }

  const cm = (x) => x.toLocaleString("es-CO", { maximumFractionDigits: 1 });

  // ---------- dibujo ----------
  function canvasAdapter(ctx) {
    return {
      circle(cx, cy, r, fill) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); fill ? ctx.fill() : ctx.stroke(); },
      poly(pts, fill) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); fill ? ctx.fill() : ctx.stroke(); },
      line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); },
      text(ch, cx, cy, s) { ctx.font = `bold ${s * 0.78}px Helvetica, Arial, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(ch, cx, cy + s * 0.04); },
    };
  }

  const fade = (rgb, t) => rgb.map((v) => Math.round(v + (255 - v) * t));
  function symbolCell(ctx, c, x, y, s, faded) {
    ctx.fillStyle = `rgb(${faded ? fade(c.rgb, 0.82) : c.rgb})`; ctx.fillRect(x, y, s, s);
    const ink = faded ? "rgba(0,0,0,.16)" : c.dark ? "#fff" : "#000";
    ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, s * 0.09);
    drawSymbol(canvasAdapter(ctx), c.symbol, x + s / 2, y + s / 2, s);
  }

  // Cómo se verá bordado: cruces de hilo sobre la tela.
  function drawStitched(canvas, p, px) {
    canvas.width = p.w * px; canvas.height = p.h * px;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = `rgb(${FABRIC_RGB})`; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (px >= 5) { // agujeros de la tela Aida
      ctx.fillStyle = "rgba(120,105,85,.22)";
      for (let y = 0; y <= p.h; y++) for (let x = 0; x <= p.w; x++) ctx.fillRect(x * px - 0.6, y * px - 0.6, 1.2, 1.2);
    }
    ctx.lineCap = "round";
    const lw = px * 0.42, m = px * 0.12;
    for (let y = 0; y < p.h; y++)
      for (let x = 0; x < p.w; x++) {
        const k = p.cells[y * p.w + x];
        if (k === EMPTY) continue;
        const [r, g, b] = p.colors[k].rgb, X = x * px, Y = y * px;
        ctx.lineWidth = lw;
        ctx.strokeStyle = `rgb(${r * 0.8 | 0},${g * 0.8 | 0},${b * 0.8 | 0})`; // hilo de abajo, en sombra
        ctx.beginPath(); ctx.moveTo(X + m, Y + m); ctx.lineTo(X + px - m, Y + px - m); ctx.stroke();
        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.beginPath(); ctx.moveTo(X + px - m, Y + m); ctx.lineTo(X + m, Y + px - m); ctx.stroke();
      }
  }

  // Un cuadro ya bordado se ve como en la tela: la cruz del hilo sobre el fondo crudo.
  function stitchCell(ctx, c, X, Y, s, faded) {
    ctx.fillStyle = `rgb(${FABRIC_RGB})`; ctx.fillRect(X, Y, s, s);
    const [r, g, b] = faded ? fade(c.rgb, 0.7) : c.rgb, m = s * 0.17;
    ctx.lineCap = "round"; ctx.lineWidth = s * 0.3;
    ctx.strokeStyle = `rgb(${r * 0.7 | 0},${g * 0.7 | 0},${b * 0.7 | 0})`; // hilo de abajo, en sombra (se ve aun con hilo blanco)
    ctx.beginPath(); ctx.moveTo(X + m, Y + m); ctx.lineTo(X + s - m, Y + s - m); ctx.stroke();
    ctx.strokeStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath(); ctx.moveTo(X + s - m, Y + m); ctx.lineTo(X + m, Y + s - m); ctx.stroke();
    ctx.lineCap = "butt";
  }

  // El iPhone no dibuja lienzos de más de ~16,7 millones de píxeles (salen en blanco): en patrones grandes
  // se baja primero la nitidez y, si no alcanza, el tamaño del cuadro.
  const MAX_AREA = 16e6;
  let chart = null; // { ctx, p, s, dpr } del patrón en pantalla, para repintar un cuadro suelto
  function drawChart(canvas, p, px) {
    let dpr = Math.min(2, window.devicePixelRatio || 1);
    const fit = Math.sqrt(MAX_AREA / (p.w * p.h)); // píxeles reales por cuadro que caben
    if (px * dpr > fit) dpr = Math.max(1, fit / px);
    if (px * dpr > fit) px = Math.floor(fit);
    const s = px * dpr;
    canvas.width = Math.floor(p.w * s); canvas.height = Math.floor(p.h * s);
    canvas.style.width = p.w * px + "px";
    chart = { ctx: canvas.getContext("2d"), p, s, dpr };
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) paintCell(x, y);
    chartLines();
  }
  function paintCell(x, y) {
    const { ctx, p, s } = chart, i = y * p.w + x, k = p.cells[i], X = x * s, Y = y * s;
    ctx.fillStyle = "#fff"; ctx.fillRect(X, Y, s, s);
    if (k === EMPTY) return;
    const faded = state.hl !== null && k !== state.hl;
    if (bordando() && state.work.done[i]) stitchCell(ctx, p.colors[k], X, Y, s, faded);
    else symbolCell(ctx, p.colors[k], X, Y, s, faded);
  }
  function chartLines() {
    const { ctx, p, s, dpr } = chart, W = p.w * s, H = p.h * s;
    for (let i = 0; i <= p.w; i++) line(ctx, i * s, 0, i * s, H, i % 10 === 0 ? 2 * dpr : dpr * 0.5, i % 10 === 0 ? "#222" : "rgba(0,0,0,.25)");
    for (let i = 0; i <= p.h; i++) line(ctx, 0, i * s, W, i * s, i % 10 === 0 ? 2 * dpr : dpr * 0.5, i % 10 === 0 ? "#222" : "rgba(0,0,0,.25)");
    // Líneas de centro, como en el PDF
    const cx = center(p.w) * s, cy = center(p.h) * s;
    for (const [w, c, dash] of [[4.5, "#fff", []], [2.5, CENTER, [5 * dpr, 3 * dpr]]]) { // borde blanco: se ve sobre hilos oscuros
      ctx.setLineDash(dash);
      line(ctx, cx, 0, cx, H, w * dpr, c);
      line(ctx, 0, cy, W, cy, w * dpr, c);
    }
    ctx.setLineDash([]);
  }
  // Repinta un solo cuadro (al marcarlo) sin redibujar todo el patrón.
  function repaint(x, y) {
    const { ctx, s } = chart;
    ctx.save(); ctx.beginPath(); ctx.rect(x * s, y * s, s, s); ctx.clip();
    paintCell(x, y); chartLines();
    ctx.restore();
  }
  function line(ctx, x1, y1, x2, y2, w, c) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

  // Reglas del patrón: números cada 10 y flechas del centro que se quedan quietas arriba y a la izquierda
  // mientras se recorre el patrón con el dedo, para saber siempre en qué fila y columna se va.
  const CENTER = "rgb(37,99,186)";
  function drawRulers() {
    const top = $("rulerTop"), left = $("rulerLeft"), p = state.pattern;
    const on = !!p && state.tab === "chart";
    top.hidden = left.hidden = !on;
    if (!on) return;
    const view = $("view"), canvas = $("canvas");
    const vr = view.getBoundingClientRect(), cr = canvas.getBoundingClientRect();
    const cell = cr.width / p.w, ox = cr.left - vr.left, oy = cr.top - vr.top; // dónde empieza la cuadrícula dentro del recuadro
    const dpr = Math.min(3, window.devicePixelRatio || 1), T = 22, L = 28;
    const setup = (cv, w, h) => {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + "px"; cv.style.height = h + "px";
      const g = cv.getContext("2d");
      g.scale(dpr, dpr);
      g.fillStyle = "#fbf9f5"; g.fillRect(0, 0, w, h);
      g.font = "600 11px Helvetica, Arial, sans-serif"; g.fillStyle = "#4a433d";
      return g;
    };
    const arrow = (g, pts) => { g.fillStyle = CENTER; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill(); g.fillStyle = "#4a433d"; };

    const W = view.clientWidth, H = view.clientHeight;
    const gt = setup(top, W, T);
    gt.textAlign = "center"; gt.textBaseline = "middle";
    const mx = ox + center(p.w) * cell;
    if (mx > L && mx < W) arrow(gt, [[mx - 6, 2], [mx + 6, 2], [mx, 12]]);
    for (let c = 10; c <= p.w; c += 10) { const x = ox + c * cell; if (x > L + 8 && x < W - 8) gt.fillText(String(c), x, 15); }

    const gl = setup(left, L, H);
    gl.textAlign = "right"; gl.textBaseline = "middle";
    const my = oy + center(p.h) * cell;
    if (my > T && my < H) arrow(gl, [[2, my - 6], [2, my + 6], [12, my]]);
    for (let r = 10; r <= p.h; r += 10) { const y = oy + r * cell; if (y > T + 6 && y < H - 6) gl.fillText(String(r), L - 3, y); }
    gl.clearRect(0, 0, L, T); // la esquina la pone la regla de arriba
  }
  let rq = 0;
  $("view").addEventListener("scroll", () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; drawRulers(); }); }, { passive: true });

  function render() {
    const p = state.pattern, view = $("view"), canvas = $("canvas");
    if (state.tab === "stitched") {
      view.classList.remove("zoom");
      chart = null;
      // Se dibuja a la resolución real de la pantalla: si se achica después, la textura hace moiré.
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const boxW = view.clientWidth || 600, boxH = Math.max(320, window.innerHeight * 0.7);
      const css = Math.min(boxW / p.w, boxH / p.h);
      const px = Math.max(2, Math.floor(css * dpr));
      drawStitched(canvas, p, px);
      canvas.style.width = (p.w * px) / dpr + "px";
    } else {
      view.classList.add("zoom");
      // Bordando, cuadros grandes para tocarlos con el dedo.
      drawChart(canvas, p, bordando() ? 26 : Math.max(10, Math.min(18, Math.floor(3000 / Math.max(p.w, p.h)))));
    }
    drawRulers();
    info();
  }

  // Cuántos puntos van bordados, en total y por hilo.
  function tally() {
    const p = state.pattern, d = state.work.done, per = new Array(p.colors.length).fill(0);
    let n = 0;
    for (let i = 0; i < d.length; i++) if (d[i] && p.cells[i] !== EMPTY) { per[p.cells[i]]++; n++; }
    return { n, per };
  }
  const fmt = (n) => n.toLocaleString("es-CO");
  const pct = (a, b) => (b ? Math.floor((a / b) * 100) : 0);

  // Resumen, hilos y avance: lo que cambia al marcar un punto o resaltar un hilo.
  function info() {
    const p = state.pattern, on = bordando(), t = on ? tally() : null;
    $("summary").innerHTML = [
      [`${p.w} × ${p.h}`, "puntos"], [`${cm(p.cm[0])} × ${cm(p.cm[1])} cm`, `en Aida ${p.fabric}`],
      [p.colors.length, "colores"], on ? [`${pct(t.n, p.stitches)} %`, `bordado (${fmt(t.n)} de ${fmt(p.stitches)})`] : [p.skeins, "madejas aprox."],
    ].map(([b, s]) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`).join("");
    if (on) {
      $("workTitle").textContent = state.work.title;
      $("workBar").style.width = (t.n / p.stitches) * 100 + "%";
      $("workPct").textContent = t.n >= p.stitches ? "¡Terminado!" : `${pct(t.n, p.stitches)} % bordado · faltan ${fmt(p.stitches - t.n)} puntos`;
    }
    const left = (k) => p.colors[k].count - t.per[k];

    // Fila de hilos junto al patrón: tocar uno lo resalta.
    const sw = $("swatches");
    sw.hidden = state.tab !== "chart";
    sw.innerHTML = "";
    p.colors.forEach((c, k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-pressed", String(state.hl === k));
      b.title = `${c.code} ${c.name}`;
      const cv = document.createElement("canvas");
      cv.width = cv.height = 44;
      symbolCell(cv.getContext("2d"), c, 0, 0, 44);
      b.appendChild(cv);
      b.insertAdjacentHTML("beforeend", `<span>${c.code}${on ? `<small>${left(k) ? fmt(left(k)) : "✓"}</small>` : ""}</span>`);
      b.addEventListener("click", () => highlight(k));
      sw.appendChild(b);
    });
    $("hlHint").hidden = state.tab !== "chart";
    $("hlHint").textContent = state.hl === null ? "Toca un hilo para ver solo dónde va ese color."
      : `Resaltado: ${p.colors[state.hl].code} ${p.colors[state.hl].name}${on ? ` · faltan ${fmt(left(state.hl))} puntos` : ""}. Tócalo otra vez para ver todos.`;

    $("keyHead").textContent = on ? "Faltan" : "Puntos";
    const body = $("keyBody");
    body.innerHTML = "";
    p.colors.forEach((c, k) => {
      const tr = document.createElement("tr");
      if (state.hl === k) tr.className = "hl";
      const cv = document.createElement("canvas");
      cv.width = cv.height = 52;
      symbolCell(cv.getContext("2d"), c, 0, 0, 52);
      const td0 = document.createElement("td"); td0.appendChild(cv); tr.appendChild(td0);
      const pts = on ? (left(k) ? fmt(left(k)) : "✓") : fmt(c.count);
      tr.insertAdjacentHTML("beforeend", `<td><b>${c.code}</b></td><td class="name">${c.name}</td><td class="num">${pts}</td><td class="num"><b>${c.skeins}</b></td>`);
      tr.addEventListener("click", () => highlight(k, true));
      body.appendChild(tr);
    });
  }

  function highlight(k, fromKey) {
    state.hl = state.hl === k ? null : k;
    if (fromKey && state.hl !== null && state.tab !== "chart") setTab("chart");
    render();
    if (fromKey && state.hl !== null) $("view").scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll("[data-tab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
  }

  // ---------- modo bordar ----------
  // El patrón congelado y los puntos marcados se guardan en el aparato (no la foto: si la conversión
  // cambia en una versión nueva, el avance seguiría cayendo en los mismos cuadros).
  const KEY = "puntoCruz.bordado.v1";
  const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  function save() {
    clearTimeout(saveT);
    if (!state.work) return;
    const { title, pattern: p, done } = state.work;
    const cells = Uint8Array.from(p.cells, (k) => (k === EMPTY ? 255 : k));
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, title, saved: Date.now(), p: { ...p, cells: b64(cells) }, done: b64(done) }));
      $("saveErr").hidden = true;
    } catch (_) { $("saveErr").hidden = false; }
  }
  let saveT = 0;
  const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(save, 300); };
  function loadSaved() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!o || o.v !== 1) return null;
      const cells = Int16Array.from(unb64(o.p.cells), (k) => (k === 255 ? EMPTY : k));
      return { title: o.title, pattern: { ...o.p, cells }, done: unb64(o.done) };
    } catch (_) { return null; }
  }
  function doneCount(w) { let n = 0; for (let i = 0; i < w.done.length; i++) if (w.done[i] && w.pattern.cells[i] !== EMPTY) n++; return n; }

  function startWork() {
    const old = state.work, n = old ? doneCount(old) : 0;
    if (n > 0 && !confirm(`Ya tienes «${old.title}» con ${pct(n, old.pattern.stitches)} % bordado. Si empiezas este, ese avance se borra. ¿Empezar este?`)) return;
    const p = state.pattern;
    state.work = { title: $("title").value.trim() || "Mi diseño", pattern: p, done: new Uint8Array(p.w * p.h) };
    save();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // que el navegador no lo borre para hacer espacio
    showWork();
  }
  function showWork() {
    state.pattern = state.work.pattern;
    state.hl = null;
    $("title").value = state.work.title;
    $("pick").hidden = $("resume").hidden = true;
    $("work").hidden = false;
    $("settings").hidden = $("startBlock").hidden = true;
    $("workCard").hidden = false;
    setTab("chart");
    render();
  }
  function showDesign() {
    $("pick").hidden = $("resume").hidden = true;
    $("work").hidden = false;
    $("settings").hidden = $("startBlock").hidden = false;
    $("workCard").hidden = true;
    $("backWork").hidden = !state.work;
  }
  function showPick() {
    save();
    state.pattern = null; state.img = null; state.hl = null;
    $("work").hidden = true;
    $("pick").hidden = false;
    $("file").value = $("file2").value = "";
    const w = state.work;
    $("resume").hidden = !w;
    if (w) $("resumeInfo").textContent = `«${w.title}» · ${pct(doneCount(w), w.pattern.stitches)} % bordado`;
    window.scrollTo(0, 0);
  }

  // ---------- PDF ----------
  async function download(color) {
    const p = state.pattern;
    if (!p) return;
    const busy = $("busy");
    busy.hidden = false;
    document.querySelectorAll(".downloads .btn").forEach((b) => (b.disabled = true));
    await new Promise((r) => setTimeout(r, 30)); // deja pintar el aviso
    try {
      const prev = document.createElement("canvas");
      drawStitched(prev, p, Math.max(4, Math.min(16, Math.floor(1800 / Math.max(p.w, p.h)))));
      const title = $("title").value.trim() || "Mi diseño";
      const doc = buildPDF(p, { title, preview: prev.toDataURL("image/jpeg", 0.9), color });
      const slug = title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "patron";
      const name = `${slug}-punto-de-cruz${color ? "" : "-bn"}.pdf`;
      if (onPhone()) offer(doc.output("blob"), name, title);
      else doc.save(name);
    } finally {
      busy.hidden = true;
      document.querySelectorAll(".downloads .btn").forEach((b) => (b.disabled = false));
    }
  }

  // En el celular (sobre todo iPhone con Chrome) la descarga automática se pierde o queda en una vista
  // que no deja guardar ni imprimir. Ahí el PDF se entrega con un botón que ella misma toca: abre el menú
  // de compartir del teléfono (Archivos, Imprimir, WhatsApp) o, si no hay, abre el PDF en una pestaña.
  const UA = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1); // el iPad se presenta como Mac
  const onPhone = () => isIOS || /Android|Mobile/i.test(UA);
  let offered = null; // { file, url }: el último PDF; su enlace se libera cuando se arma otro
  function offer(blob, name, title) {
    if (offered) URL.revokeObjectURL(offered.url);
    const file = new File([blob], name, { type: "application/pdf" });
    offered = { file, title, url: URL.createObjectURL(file) };
    const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    $("sheetShare").hidden = !canShare;
    $("sheetOpen").href = offered.url;
    // En iPhone, «download» lo manda otra vez a la vista de descargas; sin él se abre el visor con su botón de compartir.
    if (isIOS) $("sheetOpen").removeAttribute("download"); else $("sheetOpen").download = name;
    $("sheetOpen").className = canShare ? "btn secondary" : "btn";
    $("sheet").hidden = false;
  }
  $("sheetShare").addEventListener("click", async () => {
    try { await navigator.share({ files: [offered.file], title: offered.title }); $("sheet").hidden = true; }
    catch (e) { if (e.name !== "AbortError") $("sheetShare").hidden = true; } // si falla, queda «Abrir el PDF»
  });
  $("sheetClose").addEventListener("click", () => ($("sheet").hidden = true));
  $("sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") $("sheet").hidden = true; });

  // ---------- eventos ----------
  $("file").addEventListener("change", (e) => loadFile(e.target.files[0]));
  $("file2").addEventListener("change", (e) => loadFile(e.target.files[0]));
  const pick = $("pick");
  pick.addEventListener("dragover", (e) => { e.preventDefault(); pick.classList.add("drag"); });
  pick.addEventListener("dragleave", () => pick.classList.remove("drag"));
  pick.addEventListener("drop", (e) => { e.preventDefault(); pick.classList.remove("drag"); loadFile(e.dataTransfer.files[0]); });
  ["colors", "fabric", "nobg"].forEach((id) => $(id).addEventListener("input", () => update()));
  $("wcm").addEventListener("input", () => { const v = parseFloat($("wcm").value); if (v > 0) { state.wcm = v; update("wcm"); } });
  $("hcm").addEventListener("input", () => { const v = parseFloat($("hcm").value); if (v > 0) { state.wcm = v / ratio(); update("hcm"); } });
  ["wcm", "hcm"].forEach((id) => $(id).addEventListener("change", () => update())); // al salir, muestra lo que de verdad quedó
  document.querySelectorAll("[data-cm]").forEach((b) => b.addEventListener("click", () => { setLongSide(+b.dataset.cm); update(); }));
  document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { setMode(b.dataset.mode); update(); }));
  document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
    setTab(b.dataset.tab);
    if (state.pattern) render();
  }));
  // Bordando: tocar un cuadro lo marca; tocarlo otra vez lo desmarca. («click» no salta al arrastrar para moverse.)
  $("canvas").addEventListener("click", (e) => {
    if (!bordando() || state.tab !== "chart" || !chart) return;
    const r = e.currentTarget.getBoundingClientRect(), p = chart.p;
    const x = Math.floor(((e.clientX - r.left) / r.width) * p.w), y = Math.floor(((e.clientY - r.top) / r.height) * p.h);
    if (x < 0 || y < 0 || x >= p.w || y >= p.h || p.cells[y * p.w + x] === EMPTY) return;
    state.work.done[y * p.w + x] ^= 1;
    repaint(x, y);
    info();
    saveSoon();
  });
  $("startWork").addEventListener("click", startWork);
  $("resumeBtn").addEventListener("click", showWork);
  $("backWork").addEventListener("click", showWork);
  $("workNew").addEventListener("click", showPick);
  $("workDelete").addEventListener("click", () => {
    if (!confirm(`¿Borrar «${state.work.title}» y todo lo marcado? No se puede deshacer.`)) return;
    localStorage.removeItem(KEY);
    state.work = null;
    showPick();
  });
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => { if (document.hidden) save(); });
  state.work = loadSaved();
  if (state.work) showPick();
  $("pdfColor").addEventListener("click", () => download(true));
  $("pdfBW").addEventListener("click", () => download(false));
  let rz = 0; // al girar el celular o cambiar la ventana, se vuelve a dibujar la vista
  window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => state.pattern && render(), 200); });
  // Para las pruebas automáticas
  globalThis.PuntoCruzApp = { loadFile, state, download, render };
})();
