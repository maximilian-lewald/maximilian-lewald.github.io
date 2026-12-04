(() => {
'use strict';
const LY = 9.4607e15, C = 299792458;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s) => document.querySelector(s);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const FONT = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", "Segoe UI", Roboto, Arial, sans-serif';
const TILE = '#17171a', INK = '#f5f5f7';
const nfS = (x) => (x >= 100 ? nf0.format(x) : x >= 10 ? nf0.format(Math.round(x)) : nf1.format(x));
// Fenstergröße, mit der gerechnet wird. Auf Telefonen klappt beim Scrollen die Adressleiste ein und aus und ändert dabei
// nur die Höhe; würde jedes Mal neu gemessen, spränge der Inhalt mitten im Scrollen. Dort gilt die Größe vom Laden deshalb
// weiter, bis sich die Breite ändert (Drehen) oder die Höhe deutlich.
const touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
let viewW = innerWidth, viewH = innerHeight;
function syncView() {
  if (!touch || innerWidth !== viewW || Math.abs(innerHeight - viewH) > 0.3 * viewH) { viewW = innerWidth; viewH = innerHeight; }
}

/* =========================================================
   Das Bild: mein Foto in fünf Stapelstufen, beim Scrollen weich überblendet
   ========================================================= */
const FR = [1, 4, 64, 256, 1024];
const COLS = 32, ROWS = 24;         // Sensorpixel im gezeichneten Sensor
// Stufen 0–4: Stapel aus 1 bis 1.024 Bildern, dunkel dargestellt (wir tun so, als wäre das der ungestreckte Zustand); 5–6: Zwischenstufen des Stretchings; 7: fertig gestreckt
const frames = [...FR.map((n) => `n${n}`), 's1', 's2', 'fin'].map((name) => { const im = new Image(); im.src = `frames/lo_${name}.png`; return im; });
const fullImg = new Image(); fullImg.src = 'frames/n1024.webp';      // das fertige Foto in voller Auflösung
// Stretching: fertig gestapeltes Bild (bisher aufgehellt gezeigt) -> ungestreckte Rohdaten -> schrittweise aufgehellt -> fertiges Bild
const STRETCH = [4, 5, 6, 7];
const TARGET = [0.32, 0.71];           // hier, links in der Scheibe der Galaxie, startet unser Photon; dieselbe Stelle trifft es auf dem Sensor
let ready = false;
const cv = $('#cv'), cx2 = cv.getContext('2d'), tagEl = $('#tag');
const steps = [...document.querySelectorAll('.step')];
let lastKey = '';

function hm(min) { const h = Math.floor(min / 60), m = min % 60; return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`; }
// a, b: Bildstufen, f: Anteil von b, t: Belichtungsanteil im ersten Bild, ghost: Versatz vor dem Registrieren
// lead: Fortschritt des Kachelwechsels zum nächsten Schritt (0 bis 1); pinned: die Kacheln bleiben unter dem Bild stehen
const EXK = 11;                // wie stark sich die Belichtung beschleunigt
let expP0 = 0.04;               // Fortschritt des ersten Schritts, ab dem die Belichtung beginnt (siehe measure)
const EXP1 = 0.62;              // Fortschritt, bei dem die Belichtung fertig ist; erst danach erscheint die Kachel zum ersten Bild
function stateFor(id, p, lead, pinned) {
  const S = { a: 0, b: 0, f: 0, t: 1, ghost: 0, gf: 0, hist: false, full: 0, tag: '1 Bild · 1 min' };
  switch (id) {
    case 'single':
      // Fortschritt der Belichtung: allein vom Scrollen gesteuert. Sie beginnt, sobald der Sensor ausgeblendet ist.
      // Das Licht trifft erst spärlich ein und dann immer schneller: exponentiell wachsender Anteil.
      const e = hitState ? clamp((p - expP0) / (EXP1 - expP0), 0, 1) : 0;
      S.t = e >= 1 ? 1 : (Math.exp(EXK * e) - 1) / (Math.exp(EXK) - 1);
      if (e < 1) S.tag = `Belichtung 0:${String(Math.floor(e * 60)).padStart(2, '0')} / 1:00`;
      break;
    case 'act3':
      // während diese Kachel wegscrollt und „Registrieren“ hereinkommt, blenden die vier versetzten Einzelbilder über dem einen Bild ein
      if (lead > 0) { S.gf = smooth(0.1, 0.9, lead); S.ghost = 1; if (S.gf >= 0.5) S.tag = '4 Bilder · nicht ausgerichtet'; }
      break;
    case 'reg': {
      // die vier versetzten Einzelbilder schieben sich übereinander und gehen in Stufe 4 über
      const apart = pinned ? 1 : smooth(0.02, 0.22, p), join = pinned ? smooth(0.22, 0.8, p) : smooth(0.42, 0.84, p);
      S.gf = apart; S.ghost = 1 - join; S.b = 1; S.f = join;
      S.tag = apart < 0.5 ? '1 Bild · 1 min' : join < 0.5 ? '4 Bilder · nicht ausgerichtet' : '4 Bilder · ausgerichtet';
      break;
    }
    case 'stack': {
      const u = 1 + 3 * clamp((p - 0.04) / 0.84, 0, 1);
      S.a = Math.min(3, Math.floor(u)); S.b = S.a + 1; S.f = u - S.a;
      // die Mischung aus zwei Stufen rauscht so stark wie ein Stapel aus N Bildern
      const N = Math.round(1 / (1 / FR[S.b] + (1 - S.f) * (1 - S.f) * (1 / FR[S.a] - 1 / FR[S.b])));
      S.tag = `${nf0.format(N)} Bilder · ${hm(N)} · SNR ×${nf1.format(Math.sqrt(N))}`;
      // während diese Kachel wegscrollt und „Stretching“ hereinkommt, erscheint das Histogramm; das Bild bleibt, wie es ist
      if (lead > 0) { S.hist = lead > 0.3; if (lead >= 0.5) S.tag = '1.024 Bilder · noch ungestreckt'; }
      break;
    }
    case 'stretch': {
      // der dunkle Stapel wird in drei Schritten zum fertigen Bild aufgehellt
      const u = 3 * (pinned ? smooth(0.1, 0.86, p) : smooth(0.12, 0.9, p)), k = Math.min(2, Math.floor(u));
      S.a = STRETCH[k]; S.b = STRETCH[k + 1]; S.f = u - k; S.hist = true;
      S.tag = u < 0.2 ? '1.024 Bilder · noch ungestreckt' : u < 2.75 ? 'Stretching' : 'gestreckt';
      break;
    }
    case 'result':
      // Erst wenn die Kachel „Finale Anpassungen“ steht, blendet beim Weiterscrollen das fertige Bild in voller Auflösung und Farbe ein.
      S.a = S.b = 7; S.full = smooth(0.03, 0.2, p); S.hist = S.full < 0.3; S.tag = S.full < 0.5 ? 'gestreckt' : '1.024 Bilder · 17 h 04 min';
      break;
  }
  return S;
}
function sizeViewer() { if (fit(cv)) lastKey = ''; }
const SHIFT = [[0, 0], [2, -1], [-2, 1], [3, 1]];     // Versatz der vier Einzelbilder, in 48steln der Bildbreite
const ghostCv = document.createElement('canvas'), ghostCtx = ghostCv.getContext('2d');
function drawViewer(S) {
  const g = cx2, w = cv.width, h = cv.height;
  g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  g.imageSmoothingEnabled = false;                    // harte Kanten: jeder Bildpunkt ist ein Sensorpixel
  if (S.t > 0 && S.t < 1 && S.a === 0) needExposure();      // vorher ist das Bild ohnehin schwarz
  if (S.t < 1 && S.a === 0 && expSrc) drawExposure(g, w, h, S.t);
  else { g.globalAlpha = S.t; g.drawImage(frames[S.a], 0, 0, w, h); }
  if (S.gf > 0) {
    // vier Einzelbilder gemittelt, gegeneinander verschoben; als Ganzes über das Einzelbild geblendet
    if (ghostCv.width !== w || ghostCv.height !== h) { ghostCv.width = w; ghostCv.height = h; }
    const k = w / 48 * S.ghost;
    ghostCtx.imageSmoothingEnabled = false;
    SHIFT.forEach(([dx, dy], i) => { ghostCtx.globalAlpha = 1 / (i + 1); ghostCtx.drawImage(frames[0], dx * k, dy * k, w, h); });
    g.globalAlpha = S.gf; g.drawImage(ghostCv, 0, 0);
  }
  if (S.f > 0 && S.b !== S.a) { g.globalAlpha = S.f; g.drawImage(frames[S.b], 0, 0, w, h); }
  // Der Bildpunkt, auf den unser Photon gefallen ist, bleibt im 1-Minuten-Bild grün: Er ist Teil des Farbrauschens.
  // Mit vier Bildern steckt er nur noch zu einem Viertel im Mittelwert, im großen Stapel ist er weggemittelt.
  const G = S.a === 0 ? lerp(lerp(1, 0.25, S.gf), 0.25, S.b === 1 ? S.f : 0) : S.a === 1 ? 0.25 * (1 - S.f) * (1 - S.f) : 0;
  if (G > 0.004 && target) {
    const x0 = Math.round(target.px * w / IMG_W), y0 = Math.round(target.py * h / IMG_H);
    g.globalAlpha = 0.4 * G; g.fillStyle = 'rgb(166,247,187)';      // gedämpft: so hell wie kräftiges Farbrauschen, nicht heller
    g.fillRect(x0, y0, Math.max(1, Math.round((target.px + 1) * w / IMG_W) - x0), Math.max(1, Math.round((target.py + 1) * h / IMG_H) - y0));
  }
  if (S.full > 0) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.globalAlpha = S.full; g.drawImage(fullImg, 0, 0, w, h); }   // das fertige Foto
  g.globalAlpha = 1;
}
// Histogramm beim Stretching: wie viele Bildpunkte welche Helligkeit haben (links dunkel, rechts hell; die Achse ist zu den dunklen Werten hin gespreizt)
const histCv = $('#hist'), histCtx = histCv.getContext('2d'), HB = 44, histBins = new Float32Array(HB);
const IMG_W = 384, IMG_H = 288;       // Bildpunkte des entstehenden Bildes
const mixCv = document.createElement('canvas'); mixCv.width = IMG_W; mixCv.height = IMG_H;
const mixCtx = mixCv.getContext('2d', { willReadFrequently: true });
let histOK = true;
// Belichtung des ersten Bildes: Die Bildpunkte erscheinen nach und nach, jeder gleich mit dem Wert, den er im fertigen 1-Minuten-Bild hat.
// Wann ein Bildpunkt erscheint, ist Zufall; helle Bildpunkte bekommen mehr Licht und sind deshalb im Schnitt früher dran.
const expCv = document.createElement('canvas'); expCv.width = IMG_W; expCv.height = IMG_H;
const expCtx = expCv.getContext('2d', { willReadFrequently: true });
const EXQ = 8;                         // je so viel Helligkeit (von 255) zählt als eine weitere Chance, früh getroffen zu werden
let expSrc = null, expImg = null, expOut = null, expFirst = null;
function prepExposure() {
  try {
    expCtx.drawImage(frames[0], 0, 0);
    const d = expCtx.getImageData(0, 0, IMG_W, IMG_H).data, N = IMG_W * IMG_H;
    expSrc = new Uint32Array(d.slice().buffer); expImg = expCtx.createImageData(IMG_W, IMG_H); expOut = new Uint32Array(expImg.data.buffer);
    expFirst = new Float32Array(N);
    // frühester von n zufälligen Zeitpunkten, n = Helligkeit / EXQ
    for (let k = 0, o = 0; k < N; k++, o += 4) expFirst[k] = 1 - Math.pow(Math.random(), 1 / Math.max(1, Math.round(Math.max(d[o], d[o + 1], d[o + 2]) / EXQ)));
  } catch (e) { expSrc = null; }
}
let expTried = false;
function needExposure() { if (!expTried) { expTried = true; prepExposure(); } }
function drawExposure(g, w, h, F) {
  const BLACK = new Uint32Array(new Uint8Array([0, 0, 0, 255]).buffer)[0];
  for (let k = 0, N = IMG_W * IMG_H; k < N; k++) expOut[k] = expFirst[k] < F ? expSrc[k] : BLACK;
  expCtx.putImageData(expImg, 0, 0);
  g.globalAlpha = 1; g.drawImage(expCv, 0, 0, w, h);
}
function drawHist(S) {
  if (!histOK) return;
  try {
    mixCtx.globalAlpha = 1; mixCtx.drawImage(frames[S.a], 0, 0);
    if (S.f > 0 && S.b !== S.a) { mixCtx.globalAlpha = S.f; mixCtx.drawImage(frames[S.b], 0, 0); }
    const d = mixCtx.getImageData(0, 0, IMG_W, IMG_H).data;
    histBins.fill(0);
    for (let i = 0; i < d.length; i += 4) { const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; histBins[Math.min(HB - 1, (Math.sqrt(l) * HB) | 0)]++; }
  } catch (e) { histOK = false; return; }
  const g = histCtx, w = histCv.width, h = histCv.height, pad = 12, top = 34, bw = (w - 2 * pad) / HB;
  let mx = 1; for (const v of histBins) mx = Math.max(mx, v);
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(245,245,247,0.85)';
  for (let i = 0; i < HB; i++) { const bh = Math.sqrt(histBins[i] / mx) * (h - top - pad); if (bh > 0.5) g.fillRect(pad + i * bw, h - pad - bh, Math.max(1, bw - 1), bh); }
  g.fillStyle = INK; g.font = '600 20px ' + FONT; g.fillText('Histogramm', pad, 24);
}
// Das fertige Bild groß zeigen: z = 0 im Bildfenster, z = 1 groß in der Mitte des Bildschirms
const lb = $('#lb'), lbDim = $('#lb-dim'), lbFig = $('#lb-fig'), lbImg = $('#lb-img'), lbLo = $('#lb-lo'), lbCap = $('#lb-cap'), viewerEl = $('#viewer');
let lbOn = false;
function updateLightbox(z, lo) {
  if (z <= 0.001) {
    if (lbOn) { lb.classList.remove('on'); viewerEl.style.visibility = ''; lbOn = false; }
    return;
  }
  const side = vw < 720 ? 8 : 40, capH = 0;        // der Urhebervermerk steht im Bild, darunter braucht es keinen Platz mehr
  const wh = innerHeight;                          // sichtbare Höhe, auf dem Telefon je nach Adressleiste
  const W = Math.max(120, Math.min(vw - 2 * side, (wh - 48 - capH) * 4 / 3, 1280)), H = W * 0.75;
  const r = viewerEl.getBoundingClientRect();
  const k = lerp(r.width / W, 1, z), x = lerp(r.left, (vw - W) / 2, z), y = lerp(r.top, Math.max(12, (wh - H - capH) / 2), z);
  lbFig.style.width = W + 'px';
  lbFig.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${k.toFixed(5)})`;
  lbImg.style.borderRadius = lbLo.style.borderRadius = (parseFloat(getComputedStyle(viewerEl).borderTopLeftRadius) / k).toFixed(1) + 'px';
  lbLo.style.opacity = lo.toFixed(3);          // grobe Sensorauflösung, blendet beim Vergrößern aus
  lbDim.style.opacity = (0.9 * z).toFixed(3);
  lbCap.style.opacity = smooth(0.6, 1, z).toFixed(3);
  if (!lbOn) { lb.classList.add('on'); viewerEl.style.visibility = 'hidden'; lbOn = true; }
}
let activeStep = 'single', lastClean = false, lastHist = false, lastTileOp = '', lastFirstOp = null;
const firstStepTile = steps[0].firstElementChild, lastStepTile = steps[steps.length - 1].firstElementChild;
let pinTop = 0, stepInfo = [];
function updateViewer(s) {
  // Ein Schritt beginnt, wenn seine Kachel unter dem Bild einrastet, und ist fertig, wenn sie weiterläuft.
  let id = 'single', p = 0, lead = 0, pinned = false, low = false;
  stepInfo.forEach((st, i) => {
    // Lage des Schritts im Fenster, aus der in measure() gemerkten Lage im Dokument
    const r = { top: st.top - s, bottom: st.top - s + st.height, height: st.height }, trig = st.pin ? st.pinY - st.pad : vh * 0.72;
    if (r.top >= trig) return;
    id = st.id; pinned = st.pin; low = st.low;
    p = clamp((trig - r.top) / Math.max(1, st.pin ? r.height - st.pad - st.h : r.height), 0, 1);
    // Kachelwechsel: von dem Moment, in dem diese Kachel weiterläuft, bis die nächste eingerastet ist
    const nx = stepInfo[i + 1];
    // (rastet nur die nächste Kachel ein, läuft die Übergabe auf dem letzten Stück dieses Schritts)
    const D = st.pin ? st.h + (nx ? nx.pad : 0) : Math.max(60, 0.1 * r.height);
    lead = nx && nx.pin ? clamp((pinTop - nx.pad + D - r.bottom) / D, 0, 1) : 0;
  });
  // Die Kachel zum ersten Bild steht von Anfang an unter dem Bild, bleibt aber unsichtbar, bis die Belichtung durchgescrollt ist.
  // Dann steigt sie beim Weiterscrollen ein Stück auf und blendet ein. Passt sie nicht unter das Bild, läuft sie wie bisher mit.
  const firstOp = !stepInfo.length || !stepInfo[0].pin ? '' : id !== 'single' ? '1' : smooth(EXP1, EXP1 + 0.06, p).toFixed(3);
  if (firstOp !== lastFirstOp) {
    firstStepTile.style.opacity = firstOp;
    firstStepTile.style.transform = firstOp && firstOp < 1 ? `translateY(${((1 - firstOp) * 24).toFixed(1)}px)` : '';
    lastFirstOp = firstOp;
  }
  if (!ready) return;
  activeStep = id;
  const S = stateFor(id, p, lead, pinned);
  const key = `${S.a}|${S.b}|${S.f.toFixed(3)}|${S.t.toFixed(5)}|${S.ghost.toFixed(3)}|${S.gf.toFixed(3)}|${S.full.toFixed(3)}`;
  if (key !== lastKey) { lastKey = key; drawViewer(S); if (S.hist) drawHist(S); }
  const tagText = hitState ? S.tag : 'Sensor · wartet auf Licht';
  if (tagEl.textContent !== tagText) tagEl.textContent = tagText;
  const clean = id === 'result' && p >= 0.2;           // die Beschriftung weicht, bevor das Bild wächst
  if (clean !== lastClean) { viewerEl.classList.toggle('clean', clean); lastClean = clean; }
  const z = id === 'result' ? smooth(0.27, 0.5, p) * (1 - smooth(0.85, 0.97, p)) : 0;
  updateLightbox(z, 0);
  // die letzte Kachel ist sicher verschwunden, bevor das Bild wieder klein wird (auf niedrigen Bildschirmen wäre sie sonst noch nicht ganz oben hinaus)
  // (steht sie tief, weil sie nicht ganz unter das Bild passt, blendet sie schon aus, während das Bild wächst: sonst ragte sie über dem großen Bild hervor)
  const tileOp = id === 'result' && pinned ? (1 - (low ? smooth(0.36, 0.5, p) : smooth(0.66, 0.8, p))).toFixed(2) : '';
  if (tileOp !== lastTileOp) { lastStepTile.style.opacity = tileOp; lastTileOp = tileOp; }
  if (S.hist !== lastHist) { histCv.classList.toggle('on', S.hist); lastHist = S.hist; }
}

/* =========================================================
   Hero, sensor and rotation demo
   ========================================================= */
const sensorCv = $('#sensor-cv'), sctx = sensorCv.getContext('2d');
let target = { col: 0, row: 0 };
function pickTarget() {
  let col = Math.floor(TARGET[0] * COLS), row = Math.floor(TARGET[1] * ROWS);
  if ((col + row) % 2 === 0) col += 1; // grüner Pixel im RGGB-Muster
  const k = IMG_W / COLS;                // Bildpunkte je Sensorpixel
  target = { col, row, px: col * k + ((k - 1) >> 1), py: row * k + ((k - 1) >> 1) };
}
let revealRAF = 0;
function sizeSensor() {
  const r = sensorCv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  sensorCv.width = Math.max(1, Math.round(r.width * dpr)); sensorCv.height = Math.max(1, Math.round(r.height * dpr));
}
// Sensor mit Bayer-Muster; nach dem Treffer blendet er aus und gibt das erste Bild frei
function drawSensor(t, q = sensQ) {
  const w = sensorCv.width, h = sensorCv.height, cw = w / COLS, ch = h / ROWS;
  sctx.globalAlpha = 1; sctx.fillStyle = '#05070c'; sctx.fillRect(0, 0, w, h);
  const gap = Math.max(1, cw * 0.08);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const e = x % 2, o = y % 2;
    sctx.fillStyle = !e && !o ? 'rgba(255,96,90,0.36)' : e && o ? 'rgba(96,140,255,0.42)' : 'rgba(110,240,150,0.3)';
    sctx.fillRect(x * cw + gap / 2, y * ch + gap / 2, cw - gap, ch - gap);
  }
  if (t >= 0) {
    const tx = (target.col + 0.5) * cw, ty = (target.row + 0.5) * ch;
    const flash = Math.exp(-t * 2.2);
    // beim Weiterscrollen (q) zieht sich der Pixel auf einen einzelnen Bildpunkt des entstehenden Bildes zusammen
    const k = smooth(0.05, 0.85, q), pw = w / IMG_W, ph = h / IMG_H;
    sctx.fillStyle = `rgba(166,247,187,${lerp(0.6 + 0.4 * flash, 1, k).toFixed(3)})`;
    sctx.fillRect(lerp(target.col * cw + gap / 2, target.px * pw, k), lerp(target.row * ch + gap / 2, target.py * ph, k), lerp(cw - gap, pw, k), lerp(ch - gap, ph, k));
    if (t < 1.6) {
      sctx.strokeStyle = `rgba(166,247,187,${0.7 * (1 - t / 1.6)})`; sctx.lineWidth = 1.5;
      sctx.beginPath(); sctx.arc(tx, ty, w / 32 * (0.5 + t * 3.2), 0, 6.2832); sctx.stroke();
    }
    if (t < 0.9) {
      sctx.strokeStyle = `rgba(166,247,187,${(0.9 * (1 - smooth(0.3, 0.9, t))).toFixed(3)})`; sctx.lineWidth = Math.max(1, cw * 0.06);
      sctx.strokeRect(target.col * cw + 0.5, target.row * ch + 0.5, cw - 1, ch - 1);
    }
  }
}
let hitStart = 0;
let sensQ = 0;                 // wie weit seit dem Treffer weitergescrollt wurde (0 … 1): blendet den Sensor aus
let fadeD = 150;               // Scrollstrecke dafür in Pixeln (siehe measure)
function setSensQ(q) {
  if (q === sensQ) return;
  sensQ = q; sensorCv.style.opacity = (1 - smooth(0.2, 1, q)).toFixed(3);
  if (reduce || performance.now() - hitStart > 2600) drawSensor(3);      // sonst zeichnet die Aufblitz-Schleife ohnehin
}
function startReveal() {
  hitStart = performance.now();
  const step = (now) => {
    const t = reduce ? 3 : (now - hitStart) / 1000;
    drawSensor(t);
    if (t < 2.6) revealRAF = requestAnimationFrame(step);
  };
  cancelAnimationFrame(revealRAF); revealRAF = requestAnimationFrame(step);
}
function resetReveal() { cancelAnimationFrame(revealRAF); sensQ = 0; sensorCv.style.opacity = ''; drawSensor(-1); }

// Erdrotation: ein Einzelbild während der Belichtung. Mein Foto wird ungefähr in lineare Helligkeit zurückgerechnet
// und entlang der Drehrichtung verschmiert. Das Rauschen sammelt sich wie am Sensor an: In jedem Zeitschritt kommt
// neues, unabhängiges Rauschen dazu, im Mittel über die Belichtungszeit wird es schwächer (1/√t) und sein Muster ändert sich.
const rot = $('#rot'), rctx = rot.getContext('2d');
let tracker = false, rotVisible = false, rotStart = 0;
const RATE = 0.75;               // Bildpunkte pro Sekunde. Zur Verdeutlichung überzeichnet: nach einer Minute 45 von 320 Bildpunkten
const RW = 320, RH = 160, RB = 50, LN = 2048, rotLUT = new Float32Array(LN + 1);
const RSKY2 = 0.015 * 0.015, RK = 1 / 2600;   // Rauschen eines Einzelbilds: Himmel und Photonenrauschen
let RLIN = null, rotImg = null, RZ = null, RACC = null, rotE = 0;
function prepRot(img) {
  try {
    const c = document.createElement('canvas'); c.width = RW; c.height = RH;
    const g = c.getContext('2d', { willReadFrequently: true });
    const sh = img.naturalWidth / 2;                    // Ausschnitt 2:1 aus der Bildmitte
    g.drawImage(img, 0, (img.naturalHeight - sh) / 2, img.naturalWidth, sh, 0, 0, RW, RH);
    const d = g.getImageData(0, 0, RW, RH).data, ab = Math.asinh(RB), inv = new Float32Array(256);
    for (let v = 0; v < 256; v++) inv[v] = Math.sinh(v / 255 * ab) / RB;
    const lin = new Float32Array(RW * RH * 3);
    for (let i = 0, j = 0; i < RW * RH; i++, j += 4) { lin[i * 3] = inv[d[j]]; lin[i * 3 + 1] = inv[d[j + 1]]; lin[i * 3 + 2] = inv[d[j + 2]]; }
    for (let k = 0; k <= LN; k++) { const t = k / LN; rotLUT[k] = 255 * Math.asinh(RB * t * t) / ab; }
    const gauss = () => { const z = new Float32Array(RW * RH * 3); for (let i = 0; i < z.length; i += 2) { const m = Math.sqrt(-2 * Math.log(Math.random() || 1e-9)), a = 6.2832 * Math.random(); z[i] = m * Math.cos(a); if (i + 1 < z.length) z[i + 1] = m * Math.sin(a); } return z; };
    RZ = gauss(); RACC = new Float32Array(RW * RH * 3);
    rotImg = rctx.createImageData(RW, RH); RLIN = lin;
  } catch (e) { RLIN = null; }
}
function drawRot(expo) {
  if (!RLIN) { rctx.fillStyle = '#000'; rctx.fillRect(0, 0, rot.width, rot.height); return; }
  const L = tracker ? 1 : Math.max(1, Math.round(RATE * expo));
  // e: Anteil der Belichtungszeit. RACC ist die Summe des bisher gesammelten Rauschens (Varianz e).
  const e = Math.max(1 / 240, expo / 60), inv = 1 / L, out = rotImg.data, n = RACC.length;
  if (e < rotE) { RACC.fill(0); rotE = 0; }              // neue Belichtung
  if (e > rotE) {
    const k = Math.sqrt(e - rotE), off = (Math.random() * n) | 0;
    for (let i = 0, j = off; i < n; i++, j++) { if (j >= n) j = 0; RACC[i] += RZ[j] * k; }
    rotE = e;
  }
  // Rauschen relativ zum Signal: 1/√e. Ganz am Anfang gedeckelt (etwa dreimal so stark wie am Ende),
  // sonst wäre das erste Bild fast weiß.
  const ne = 1 / Math.sqrt(e * (e + 0.05));
  const look = (x) => rotLUT[x <= 0 ? 0 : x >= 1 ? LN : (Math.sqrt(x) * LN) | 0];
  const px = (v, i) => look(v + Math.sqrt(RSKY2 + v * RK) * RACC[i] * ne);
  for (let y = 0; y < RH; y++) {
    let a = 0, b = 0, c = 0; const row = y * RW * 3;
    for (let x = 0; x < RW; x++) {
      const i = row + x * 3; a += RLIN[i]; b += RLIN[i + 1]; c += RLIN[i + 2];
      if (x >= L) { const j = i - L * 3; a -= RLIN[j]; b -= RLIN[j + 1]; c -= RLIN[j + 2]; }
      const o = (y * RW + x) * 4;
      out[o] = px(a * inv, i); out[o + 1] = px(b * inv, i + 1); out[o + 2] = px(c * inv, i + 2); out[o + 3] = 255;
    }
  }
  rctx.putImageData(rotImg, 0, 0);
}
function rotLoop(now) {
  if (!rotVisible) return;
  const cyc = 6.2, t = ((now - rotStart) / 1000) % cyc;
  const u = Math.min(1, t / 5), u3 = u * u * u, v3 = (1 - u) * (1 - u) * (1 - u);
  const expo = 60 * u3 / (u3 + v3);      // weiche Kurve: langsam, schnell, langsam
  drawRot(expo);
  const s = Math.round(expo);
  $('#rot-t').textContent = `Belichtung ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} / 1:00`;
  requestAnimationFrame(rotLoop);
}
// Die Vorbereitung rechnet eine Weile. Sie läuft, solange nicht gescrollt wird (siehe idleWork),
// spätestens aber, wenn die Demo ins Bild kommt.
let rotTried = false, rotNear = false;
function needRot() {
  if (rotTried || !ready) return;
  rotTried = true;
  prepRot(fullImg); drawRot(60);
}
function setTracker(on) {
  needRot();
  tracker = on;
  $('#rot-on').setAttribute('aria-pressed', on); $('#rot-off').setAttribute('aria-pressed', !on);
  rotStart = performance.now();
  if (reduce || !rotVisible) { drawRot(60); $('#rot-t').textContent = 'Belichtung 1:00 / 1:00'; }
}
$('#rot-on').addEventListener('click', () => setTracker(true));
$('#rot-off').addEventListener('click', () => setTracker(false));
new IntersectionObserver((es) => {
  const v = es[0].isIntersecting;
  rotNear = v;
  if (v) needRot();
  if (v && !rotVisible && !reduce) { rotVisible = true; rotStart = performance.now(); requestAnimationFrame(rotLoop); }
  else if (!v) rotVisible = false;
}).observe(rot);

/* =========================================================
   Photon flight, HUD, sky
   ========================================================= */
const photon = $('#photon'), trailP = $('#trail-p'), tg = $('#tg');
const yr = $('#yr');
const starCv = $('#starfield'), stctx = starCv.getContext('2d');
let vh = viewH, vw = viewW, Y0 = 0, laneX = 0, S1 = 1;
let emit = { x: 0, y: 0 }, lensY = 0, tgt = { x: 0, y: 0 }, anchors = [], atmo = { a: 0, b: 0 };
const docTop = (el) => el.getBoundingClientRect().top + scrollY;

const GPAR = 0.24, bgEl = $('#m31bg');     // Andromeda wandert mit 24 % der Scrollstrecke, schneller als alle Sternebenen
let bg0 = { x: 0, y: 0 }, bgEnd = 1e9, flyStart = 0, flyEnd = 1, lastShow = -1;
let tlEnd = 0, hangs = [];
// Linien von den Zeitpunkten am Zeitstrahl zu den untereinander stehenden Kacheln
function drawHangs(sr) {
  const top = sr.top + scrollY, lx = laneX - sr.left, n = hangs.length;
  if (!n) return;
  const left = hangs[0].el.getBoundingClientRect().left - sr.left, step = Math.min(8, (left - lx - 10) / n), r = 5;
  let out = '';
  hangs.forEach((h, i) => {
    const yT = h.y - top, yA = docTop(h.el) - top + parseFloat(getComputedStyle(h.el).paddingTop) + 12;
    const x = lx + 6 + step * (n - 1 - i);          // die unterste Kachel bekommt die Linie, die am nächsten am Zeitstrahl läuft
    out += yA - yT < 2 * r + 1
      ? `<path d="M${lx.toFixed(1)} ${yT.toFixed(1)} L${left.toFixed(1)} ${yA.toFixed(1)}"/>`
      : `<path d="M${lx.toFixed(1)} ${yT.toFixed(1)} H${(x - r).toFixed(1)} Q${x.toFixed(1)} ${yT.toFixed(1)} ${x.toFixed(1)} ${(yT + r).toFixed(1)} V${(yA - r).toFixed(1)} Q${x.toFixed(1)} ${yA.toFixed(1)} ${(x + r).toFixed(1)} ${yA.toFixed(1)} H${left.toFixed(1)}"/>`;
  });
  out += `<circle cx="${lx.toFixed(1)}" cy="${(hangs[0].y - top).toFixed(1)}" r="2.5"/>`;
  $('#hang-svg').innerHTML = out;
}
// Auf niedrigen Bildschirmen wird das Bild so weit verkleinert, dass auch die höchste Textkachel noch darunter passt (bis zu einer Mindestgröße).
// Die letzte Kachel zählt dabei nicht mit: Sie ist die längste und rückt notfalls ein Stück hinter das Bild (siehe measure), statt es für alle Schritte zu verkleinern.
function fitViewer() {
  const top = parseFloat(getComputedStyle($('#scrolly .sticky')).top) || 20;
  const maxH = Math.max(...steps.slice(0, -1).map((el) => el.firstElementChild.offsetHeight));
  const fitH = viewH - maxH - top - 34, minH = 0.3 * viewH;
  // passt es selbst mit kleinem Bild nicht: im Hochformat so klein wie vertretbar, im Querformat bleibt das Bild, wie es ist
  const v = $('#viewer');
  if (fitH >= minH || viewH > viewW) v.style.setProperty('--vfit', Math.floor(Math.max(minH, fitH) * 4 / 3) + 'px');
  else v.style.removeProperty('--vfit');
}
function measure() {
  vh = viewH; vw = viewW;
  fitViewer();
  Y0 = Math.round(vh * 0.46);
  S1 = vh * 0.55;
  const story = $('#story'), laneEl = $('#lane');
  // Andromeda liegt im Hintergrund und startet dort, wo im Einstieg Platz für sie frei ist.
  // Startpunkt des Photons: dieselbe Stelle der Galaxie, die später auf dem markierten Pixel landet.
  const er = $('#m31space').getBoundingClientRect();
  bg0 = { x: er.left, y: Math.min(er.top + scrollY, vh - 0.9 * er.height) };
  bgEl.style.width = er.width + 'px';
  emit = { x: er.left + TARGET[0] * er.width, y: bg0.y + TARGET[1] * er.height };
  const emit0 = emit.y;
  // Das Photon erscheint, sobald der Einleitungstext über seiner Startstelle weggescrollt ist,
  // und erreicht den Zeitstrahl dort, wo dessen Linie beginnt.
  const ps = document.querySelectorAll('.hero p'), lastP = ps[ps.length - 1];
  flyStart = Math.max(0,
    (docTop(lastP) + lastP.offsetHeight + Math.max(240, 0.4 * vh) - emit0) / (1 - GPAR),   // erst wenn der Text ein gutes Stück weg ist
    (emit0 - 0.5 * vh) / GPAR);                                                            // und die Startstelle in der Galaxie bis zur Bildschirmmitte hochgewandert ist
  // der Zeitstrahl beginnt so weit unten, dass der Flug dorthin gut eine Bildschirmhöhe lang ist
  const hero = $('.hero');
  story.style.marginTop = Math.round(Math.max(0.3 * vh, flyStart + 1.2 * vh + Y0 - 110 - (docTop(hero) + hero.offsetHeight))) + 'px';
  const sr = story.getBoundingClientRect();
  laneX = laneEl.getBoundingClientRect().left + 0.5;
  bgEnd = docTop($('#a2'));
  flyEnd = Math.max(flyStart + S1, sr.top + scrollY + 110 - Y0);
  lensY = docTop($('#lens-anchor'));        // hier endet der Zeitstrahl, das Licht läuft ins Objektiv
  // der Betrachter klebt beim Scrollen oben fest, deshalb seine Ruheposition aus dem Abschnitt ableiten
  sizeOptic($('#viewer').getBoundingClientRect());      // legt die Höhe des Objektiv-Abschnitts fest, deshalb vor allen weiteren Messungen
  const vr = $('#viewer').getBoundingClientRect();
  // unser Pixel auf dem Sensor; hier endet der Flug
  tgt = { x: vr.left + (target.col + 0.5) / COLS * vr.width, y: docTop($('#scrolly')) + (target.row + 0.5) / ROWS * vr.height };
  buildOptic();
  // Anker: Dokumentposition -> verbleibende Strecke in Metern
  anchors = [{ y: emit.y, d: 2502025 * LY }];
  document.querySelectorAll('[data-d]').forEach((el) => anchors.push({ y: docTop(el) + (+el.dataset.o || 0), d: parseFloat(el.dataset.d) }));
  // Bildschritte: Stelle direkt unter dem Bild, an der die Textkacheln stehen bleiben; nur wenn die Kachel dort ganz ins Fenster passt
  pinTop = parseFloat(getComputedStyle($('#scrolly .sticky')).top) + vr.height + 20;
  $('#scrolly').style.setProperty('--pin', pinTop + 'px');
  firstStepTile.style.marginTop = '';
  stepInfo = steps.map((el, i) => {
    const h = el.firstElementChild.offsetHeight, fits = pinTop + h + 12 <= vh;
    // Die Kachel zum fertigen Bild ist länger. Passt sie nicht ganz unter das Bild, bleibt sie trotzdem stehen, mit dem unteren Rand am
    // Fensterrand; ihr Anfang, der beim Hereinlaufen schon zu lesen war, liegt dann hinter dem Bild.
    const low = !fits && i === steps.length - 1 && vh - pinTop >= 260;
    let pinY = pinTop;
    if (low) {
      // so viel der Kachel muss hinter das Bild; die Überschrift bleibt dabei ganz sichtbar oder verschwindet ganz, nie halb
      const tile = el.firstElementChild, para = tile.querySelector('p');
      const need = pinTop + h + 12 - vh, head = para ? para.getBoundingClientRect().top - tile.getBoundingClientRect().top - 4 : 0;
      pinY = pinTop - (need <= 24 ? need : Math.max(need, head));
    }
    el.classList.toggle('pin', fits || low);
    if (low) el.style.setProperty('--pin', pinY + 'px'); else el.style.removeProperty('--pin');
    return { el, id: el.dataset.step, pad: parseFloat(getComputedStyle(el).paddingTop), h, pin: fits || low, pinY, low };
  });
  // Passt die Kachel zum ersten Bild nicht unter das Bild, läuft sie mit der Seite mit. Damit auch sie erst nach der
  // Belichtung ins Fenster kommt, steht sie in ihrem Schritt entsprechend weiter unten (und der Schritt wird, falls nötig, länger).
  if (!stepInfo[0].pin) {
    const st = stepInfo[0], H = st.el.offsetHeight, m = 0.28 * vh + EXP1 * H - st.pad;
    firstStepTile.style.marginTop = Math.round(st.pad + m + st.h <= H ? m : (0.28 * vh + EXP1 * st.h - (1 - EXP1) * st.pad) / (1 - EXP1)) + 'px';
  }
  // Erster Schritt: Nach dem Treffer blendet der Sensor über die Strecke fadeD aus; erst danach beginnt die Belichtung (ab Fortschritt expP0).
  {
    const st = stepInfo[0], hitS = tgt.y - Y0;
    const y0 = docTop(st.el) - (st.pin ? pinTop - st.pad : vh * 0.72), span = Math.max(1, st.pin ? st.el.offsetHeight - st.pad - st.h : st.el.offsetHeight);
    fadeD = clamp(Math.min(0.22 * vh, y0 + 0.3 * span - hitS), 40, 200);
    expP0 = clamp((hitS + fadeD - y0) / span + 0.01, 0.04, 0.32);
  }
  // Letzter Schritt: Sobald das Bild groß ist, löst sich die Kachel und läuft nach oben weg. Wenn das Bild wieder klein wird, ist sie verschwunden.
  // Dafür endet der Bereich, in dem die Kachel stehen bleibt, schon nach 40 % der Strecke; die Gesamthöhe des Schritts bleibt gleich.
  const last = stepInfo[stepInfo.length - 1];
  last.el.style.minHeight = last.el.style.paddingBottom = '';
  if (last.pin) {
    const total = last.el.offsetHeight, pb = Math.round(0.6 * (total - last.pad - last.h));
    last.el.style.minHeight = (total - last.pad - pb) + 'px'; last.el.style.paddingBottom = pb + 'px';
  }
  anchors.push({ y: lerp(optic.y1, tgt.y, 0.5), d: 0.08 }, { y: tgt.y - 18, d: 0.004 }, { y: tgt.y, d: 1e-6 });
  // Zeitstrahl im echten Maßstab: Start und Höhlenmalerei legen den Maßstab fest, alle anderen Zeitpunkte folgen linear
  const tl0 = docTop($('.timeline li')) + 32, tlK = (docTop($('#nebra')) + 32 - tl0) / (2502025 - 3625);
  tlEnd = tl0 + 2502025 * tlK;
  hangs = [...document.querySelectorAll('.hang')].map((el) => ({ el, y: tl0 + (2502025 - el.dataset.ya) * tlK }));
  hangs.forEach((h) => anchors.push({ y: h.y, d: h.el.dataset.ya * LY }));
  anchors.sort((a, b) => a.y - b.y);
  laneEl.style.height = Math.max(0, tlEnd - (sr.top + scrollY)) + 'px';     // der Zeitstrahl endet bei 2026, danach fliegt nur noch das Photon
  buildTicks(); drawHangs(sr);
  sizeStars();
  sizeViewer(); lastKey = ''; lastU = -1;
  drawOptics();
  // Lage der Schritte im Dokument: Damit rechnet jedes Bild, statt das Layout abzufragen
  const place = (o, el) => { const r = el.getBoundingClientRect(); o.top = r.top + scrollY; o.height = r.height; return o; };
  stepInfo.forEach((st) => place(st, st.el));
  scaleInfo = ssteps.map((el) => place({}, el));
  redraw();
}

function posAt(s) {
  let P = s + Y0, x = laneX;
  // Flug von der Galaxie zum Zeitstrahl: Das Photon löst sich erst nach unten und schwenkt dann in einem Bogen auf den Zeitstrahl ein.
  const t = clamp((s - flyStart) / (flyEnd - flyStart), 0, 1);
  if (t < 1) {
    const ey = t * t * (3 - 2 * t), tx = clamp((t - 0.1) / 0.9, 0, 1), ex = tx * tx * tx * (tx * (6 * tx - 15) + 10);
    P = lerp(emit.y + s * (1 - GPAR), s + Y0, ey) + Math.sin(Math.PI * t) ** 2 * 0.1 * vh;   // Start bleibt an der Galaxie
    x = lerp(emit.x, laneX, ex);
  }
  if (P >= lensY) { if (P > tgt.y) P = tgt.y; x = pathX(P); }
  return { x, P };
}
function distAt(P) {
  if (P <= anchors[0].y) return anchors[0].d;
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i + 1];
    if (P < b.y) { const t = (P - a.y) / Math.max(1, b.y - a.y); return b.d >= 0.3 * LY ? lerp(a.d, b.d, t) : Math.exp(lerp(Math.log(a.d), Math.log(b.d), t)); }   // in Jahren linear, auf den letzten Metern logarithmisch
  }
  return anchors[anchors.length - 1].d;
}
// Jahr auf der Erde, während das Photon unterwegs ist; Jahre vor Christus mit b.c.
function yearLabel(ya) {
  const y = 2026 - ya;
  if (y >= 1000) return String(Math.min(2026, Math.round(y)));
  if (y >= 1) return String(Math.max(1, Math.round(y / 10) * 10));
  const n = 1 - y, r = n >= 100000 ? 1e4 : n >= 10000 ? 1e3 : n >= 1000 ? 100 : 10;
  return nf0.format(Math.max(1, Math.round(n / r) * r)) + ' b.c.';
}
function setYear(el, text) {
  const i = text.indexOf(' b.c.');
  if (i < 0) { el.textContent = text; return; }
  el.textContent = text.slice(0, i);
  const era = document.createElement('span'); era.className = 'era'; era.textContent = ' b.c.'; el.appendChild(era);
}
function posForDist(d) {
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i + 1];
    if (a.d >= d && d >= b.d && a.d > b.d) return b.d >= 0.3 * LY ? lerp(a.y, b.y, (a.d - d) / (a.d - b.d)) : lerp(a.y, b.y, (Math.log(a.d) - Math.log(d)) / (Math.log(a.d) - Math.log(b.d)));
  }
  return null;
}
// Jahresmarken am Zeitstrahl: Ereignisse und ein paar Zwischenwerte
const tickEls = [];
const TICKS = [];
for (let n = 2400000; n >= 100000; n -= 100000) TICKS.push([n + 2025, nf0.format(n) + ' b.c.']);   // alle 100.000 Jahre eine Marke
TICKS.push([52025, '50.000 b.c.']);
function buildTicks() {
  const lane = $('#lane'), top = docTop($('#story')), used = [];
  lane.querySelectorAll('.tick').forEach((n) => n.remove());
  tickEls.length = 0;
  const add = (y, text, ev) => { const el = document.createElement('span'); el.className = ev ? 'tick ev' : 'tick'; setYear(el, text); el.style.top = (y - top) + 'px'; lane.appendChild(el); used.push(y); tickEls.push({ el, y, hid: false }); };
  document.querySelectorAll('[data-tick]').forEach((el) => add(docTop(el) + (+el.dataset.o || 0), el.dataset.tick, true));
  add(tlEnd, '2026', true);
  for (const [ya, text] of TICKS) { const y = posForDist(ya * LY); if (y != null && !used.some((u) => Math.abs(u - y) < 34)) add(y, text, false); }
}

// Sternfeld in fünf Ebenen: ferne Sterne sind klein, schwach, langsam und zahlreich; nahe Sterne größer, heller, schneller und selten
const LAYERS = [
  { n: 170, v: 0.02, r: [0.35, 0.6], a: [0.18, 0.45] },
  { n: 90, v: 0.045, r: [0.5, 0.8], a: [0.28, 0.6] },
  { n: 46, v: 0.08, r: [0.7, 1.05], a: [0.4, 0.78] },
  { n: 22, v: 0.13, r: [0.95, 1.4], a: [0.55, 0.92] },
  { n: 9, v: 0.2, r: [1.3, 1.8], a: [0.75, 1] }
];
const SF = LAYERS.flatMap((L) => Array.from({ length: L.n }, () => ({ x: Math.random(), y: Math.random(), v: L.v, r: lerp(L.r[0], L.r[1], Math.random()), a: lerp(L.a[0], L.a[1], Math.random()), f: 3 + Math.random() * 9, ph: Math.random() * 6.28 })));
// Der Sternenhimmel füllt immer das sichtbare Fenster. Klappt auf dem Telefon die Adressleiste ein, wächst die Fläche mit:
// Die Sterne behalten ihre Anordnung (ky streckt sie auf die neue Höhe) und bleiben rund.
let starW = vw, starH = vh;
function sizeStars() {
  const d = Math.min(2, devicePixelRatio || 1);
  starW = starCv.clientWidth || vw; starH = starCv.clientHeight || vh;
  const w = Math.round(starW * d), h = Math.round(starH * d);
  if (starCv.width !== w || starCv.height !== h) { starCv.width = w; starCv.height = h; redraw(); }
}
function drawStars(s, tw, now) {
  const w = starCv.width, h = starCv.height, k = w / starW, ky = starH / vh;
  stctx.clearRect(0, 0, w, h);
  stctx.fillStyle = '#e9e6f2';
  for (const st of SF) {
    let y = st.y * vh - (s * st.v) % vh; if (y < 0) y += vh;
    y *= ky;
    let a = st.a;
    if (tw > 0) a *= 1 - tw * 0.55 * (0.5 + 0.5 * Math.sin(now / 1000 * st.f + st.ph));
    stctx.globalAlpha = a;
    stctx.beginPath(); stctx.arc(st.x * starW * k, y * k, st.r * k, 0, 6.2832); stctx.fill();
  }
  stctx.globalAlpha = 1;
}

let lastS = -1, vel = 0, hitState = false, lastHud = '', lastYr = '', yrOn = false;
// Gezeichnet wird nur, solange sich etwas bewegt. Danach ruht die Schleife, bis wieder gescrollt wird (wake)
// oder etwas neu gezeichnet werden muss (redraw: neu gemessen, Bilder fertig geladen).
let dirty = true, resting = false, looping = true, lastMove = 0;
function wake() { if (!looping) { looping = true; requestAnimationFrame(frame); } }
function redraw() { dirty = true; wake(); }
function frame(now) {
  const s = scrollY;
  // Steht die Seite still und ist der Schweif zur Ruhe gekommen, bleibt das letzte Bild stehen
  const rest = s === lastS && Math.abs(vel) < 0.02;
  if (s !== lastS) lastMove = performance.now();
  if (rest && resting && !dirty) { looping = false; return; }
  if (rest) vel = 0;
  resting = rest; dirty = false;
  bgEl.style.transform = `translate(${bg0.x.toFixed(1)}px, ${(bg0.y - s * GPAR).toFixed(1)}px)`;
  bgEl.style.opacity = (1 - smooth(bgEnd - 1.4 * vh, bgEnd - 0.5 * vh, s)).toFixed(3);
  vel = vel * 0.85 + (s - (lastS < 0 ? s : lastS)) * 0.15; lastS = s;
  const p = posAt(s);
  const hit = p.P >= tgt.y - 1;
  // Turbulenz in der Atmosphäre
  let jx = 0, tw = 0;
  if (p.P > atmo.a && p.P < atmo.b) {
    tw = Math.min(smooth(atmo.a, atmo.a + vh * 0.3, p.P), 1 - smooth(atmo.b - vh * 0.3, atmo.b, p.P));
    if (!reduce) { const t = now / 1000; jx = tw * (Math.sin(t * 11.3) * 2.2 + Math.sin(t * 6.1 + 1.7) * 1.6 + Math.sin(t * 17.9) * 0.9); }
  }
  const X = p.x + jx, Yv = p.P - s;
  photon.style.transform = `translate(${X.toFixed(2)}px, ${Yv.toFixed(2)}px)`;
  const show = hit ? 0 : smooth(flyStart - 70, flyStart, s);
  if (show > 0 && lastShow <= 0 && s < flyEnd) { photon.classList.remove('born'); void photon.offsetWidth; photon.classList.add('born'); }   // kurzes Aufleuchten beim Erscheinen
  if (show !== lastShow) {
    photon.style.opacity = show.toFixed(3);
    photon.style.animationPlayState = show > 0 ? '' : 'paused';      // unsichtbar muss es nicht pulsieren
    lastShow = show;
  }
  if (hit !== hitState) {
    hitState = hit; photon.classList.toggle('gone', hit);
    if (hit) startReveal(); else resetReveal();
    $('#optics').classList.toggle('spent', hit);
  }
  if (hit) setSensQ(clamp((s - (tgt.y - Y0)) / fadeD, 0, 1));
  // Leuchtspur als kleine Welle entgegen der Flugrichtung
  const grow = smooth(flyStart, flyEnd, s);        // am Start nur ein Punkt, die Welle bildet sich bis zum Zeitstrahl
  if (!hit && grow > 0.01) {
    const q = posAt(Math.max(0, s - 40));
    let dx = p.x - q.x, dy = p.P - q.P; const dl = Math.hypot(dx, dy);
    if (dl < 1e-3) { dx = 0; dy = 1; } else { dx /= dl; dy /= dl; }
    // je schneller gescrollt wird, desto länger und breiter der Schweif
    const fast = Math.min(1, Math.abs(vel) / 45);
    const len = (30 + 115 * fast) * grow, kw = 6.2832 / lerp(15, 21, fast);
    const nx = -dy, ny = dx, n = Math.min(150, Math.max(26, Math.ceil(len / 3)));
    let d = '';
    for (let k = 0; k <= n; k++) {
      const f = k / n, dist = f * len;
      const amp = reduce ? 0 : (2.3 + 1.1 * fast) * grow * (1 - f) * Math.min(1, dl / 8 + 0.6);
      const w = Math.sin(dist * kw - p.P * 0.07) * amp;       // die Welle läuft beim Scrollen nur langsam durch
      const xx = X - dx * dist + nx * w, yy = Yv - dy * dist + ny * w;
      d += (k ? 'L' : 'M') + xx.toFixed(1) + ' ' + yy.toFixed(1);
    }
    trailP.setAttribute('d', d);
    tg.setAttribute('x1', X); tg.setAttribute('y1', Yv); tg.setAttribute('x2', X - dx * len); tg.setAttribute('y2', Yv - dy * len);
  } else trailP.setAttribute('d', '');
  // HUD
  const m = hit ? 0 : distAt(p.P);
  // Jahreszahl fährt am Zeitstrahl mit dem Photon mit
  const onLane = !hit && s >= flyEnd - 30 && p.P < tlEnd + 8;
  if (onLane) {
    const yl = yearLabel(m / LY); if (yl !== lastYr) { setYear(yr, yl); lastYr = yl; }
    yr.style.transform = `translate(${(p.x - 10).toFixed(1)}px, ${Yv.toFixed(1)}px) translate(-100%, -50%)`;
  }
  if (onLane !== yrOn) { yr.classList.toggle('on', onLane); yrOn = onLane; }
  for (const t of tickEls) { const hid = onLane && Math.abs(t.y - p.P) < 15; if (hid !== t.hid) { t.el.style.opacity = hid ? 0 : 1; t.hid = hid; } }
  drawStars(s, tw, now);
  updateViewer(s);
  updateScale(s);
  requestAnimationFrame(frame);
}

// Objektiv, bewusst ganz einfach: eine einzige dünne Sammellinse. Licht von einem Punkt der Galaxie kommt als paralleles Bündel an,
// die Linse führt es in ihrer Brennebene (dem Sensor) auf einen Punkt zusammen. Der Strahl durch die Linsenmitte läuft gerade durch.
// Das Bündel fällt hier senkrecht ein, sein Treffpunkt liegt also genau unter der Linsenmitte.
let optic = null, optGeo = null;
function sizeOptic(vr) {
  // Die Linse steht genau über unserem Pixel: Licht, das senkrecht einfällt, läuft auf der Achse der Linse zusammen.
  const A = Math.min(0.27 * vr.width, 125), xc = Math.max(A + 10, vr.left + (target.col + 0.5) / COLS * vr.width);
  // genug freier Raum über dem Objektiv, damit das Photon in einem weichen Bogen vom Zeitstrahl herüberfliegen kann
  $('#lens-anchor').style.height = Math.round(Math.max(150, 0.36 * vh, 1.3 * Math.abs(xc - A - laneX))) + 'px';
  $('#lens-front').style.height = Math.round(22 + clamp(0.3 * vh, 150, 250)) + 'px';
  optGeo = { A, xc };
}
function buildOptic() {
  const { A, xc } = optGeo;
  const y1 = docTop($('#lens-front')) + 22;
  const m = (tgt.x - xc) / (tgt.y - y1);                    // Neigung des ankommenden Bündels
  const hp = [-0.8 * A, 0, 0.8 * A].reduce((a, b) => Math.abs(xc + b - laneX) < Math.abs(xc + a - laneX) ? b : a);   // unser Photon nimmt den Strahl, der dem Zeitstrahl am nächsten liegt
  optic = { yB: lensY, y1, xc, m, hp, A, hs: [-0.8 * A, 0, 0.8 * A] };
}
// Flugbahn des Photons: vom Zeitstrahl in die Richtung des Lichtbündels, hinter der Linse geradeaus auf seinen Pixel
function pathX(P) {
  const o = optic;
  if (P <= o.y1) {
    // weicher Bogen vom Ende des Zeitstrahls auf den eigenen Strahl: senkrecht los, in Richtung des Lichtbündels an
    const L = o.y1 - o.yB, t = clamp((P - o.yB) / L, 0, 1), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * laneX + (3 * t2 - 2 * t3) * (o.xc + o.hp) + (t3 - t2) * L * o.m;
  }
  return lerp(o.xc + o.hp, tgt.x, clamp((P - o.y1) / (tgt.y - o.y1), 0, 1));
}
function drawOptics() {
  const svg = $('#optics-svg'), box = $('#optics').getBoundingClientRect(), top = box.top + scrollY, o = optic;
  const X = (x) => (x - box.left).toFixed(1), Y = (y) => (y - top).toFixed(1);
  const y0 = Math.max(o.yB, o.y1 - 120);                    // die Strahlen tauchen erst kurz vor der Linse auf
  const rays = o.hs.map((h) => `<path class="ray" d="M${X(o.xc + h - o.m * (o.y1 - y0))} ${Y(y0)}L${X(o.xc + h)} ${Y(o.y1)}L${X(tgt.x)} ${Y(tgt.y)}" fill="none" stroke="url(#rayfade)" stroke-width="1"/>`).join('');
  const c = clamp(0.34 * o.A, 18, 38);                      // Wölbung der Linse
  svg.innerHTML = `<defs><linearGradient id="rayfade" gradientUnits="userSpaceOnUse" x1="0" y1="${Y(y0)}" x2="0" y2="${Y(y0 + 70)}"><stop offset="0" stop-color="#f5f5f7" stop-opacity="0"/><stop offset="1" stop-color="#f5f5f7" stop-opacity="0.55"/></linearGradient></defs>
    <g class="rays">${rays}</g>
    <path d="M${X(o.xc - o.A)} ${Y(o.y1)} Q${X(o.xc)} ${Y(o.y1 - c)} ${X(o.xc + o.A)} ${Y(o.y1)} Q${X(o.xc)} ${Y(o.y1 + c)} ${X(o.xc - o.A)} ${Y(o.y1)} Z" fill="rgba(175,195,235,0.1)" stroke="#f5f5f7" stroke-opacity="0.75" stroke-width="1" stroke-linejoin="round"/>
    <text x="${X(o.xc + o.A + 12)}" y="${Y(o.y1 + 4.5)}" fill="#f5f5f7" font-family="${FONT.replace(/"/g, '')}" font-size="13" font-weight="600">Objektiv</text>`;
}

/* =========================================================
   Einstieg, kleine Animationen, Größenvergleich
   ========================================================= */
const dprOf = () => Math.min(2, devicePixelRatio || 1);
function fit(c) {
  const r = c.getBoundingClientRect(), d = dprOf();
  const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; return true; }
  return false;
}
function rr(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function seeded(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// Sichtbarkeit der animierten Flächen
const vis = new Map();
const visIO = new IntersectionObserver((es) => { es.forEach((e) => vis.set(e.target.id, e.isIntersecting)); redraw(); }, { rootMargin: '300px 0px' });
// Die Lichtstrahlen am Objektiv bewegen sich nur, solange sie in der Nähe des Bildes sind
new IntersectionObserver((es) => $('#optics').classList.toggle('live', es[0].isIntersecting), { rootMargin: '100% 0px' }).observe($('#optics'));
visIO.observe($('#scale-cv'));

/* ---------- Größenvergleich: vom Objektiv zum ELT ---------- */
function mk(n) { const c = document.createElement('canvas'); c.width = c.height = n; return c; }
function hexPath(g, x, y, R) { g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i, px = x + R * Math.cos(a), py = y + R * Math.sin(a); if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath(); }
function sprLens() {              // Frontlinse 67,5 mm im Tubus
  const n = 512, c = mk(n), g = c.getContext('2d'), m = n / 2, rg = m * 0.785;
  g.fillStyle = '#3a3a40'; g.beginPath(); g.arc(m, m, m - 1, 0, 7); g.fill();
  g.fillStyle = '#1b1b1f'; g.beginPath(); g.arc(m, m, m * 0.9, 0, 7); g.fill();
  const gr = g.createRadialGradient(m - rg * 0.3, m - rg * 0.35, rg * 0.05, m, m, rg);
  gr.addColorStop(0, '#46689e'); gr.addColorStop(0.5, '#1c2b50'); gr.addColorStop(1, '#090c18');
  g.fillStyle = gr; g.beginPath(); g.arc(m, m, rg, 0, 7); g.fill();
  g.lineCap = 'round'; g.lineWidth = rg * 0.07;
  g.strokeStyle = 'rgba(150,255,200,0.4)'; g.beginPath(); g.arc(m, m, rg * 0.72, Math.PI * 1.1, Math.PI * 1.45); g.stroke();
  g.strokeStyle = 'rgba(205,160,255,0.35)'; g.beginPath(); g.arc(m, m, rg * 0.5, Math.PI * 0.1, Math.PI * 0.4); g.stroke();
  return { cv: c, span: 0.086 };
}
function sprDisc(span, hole, rot, c0, c1) {   // Spiegel aus einem Stück, mit Fangspiegel und vier Streben
  const n = 640, c = mk(n), g = c.getContext('2d'), m = n / 2;
  const gr = g.createLinearGradient(0, 0, n, n); gr.addColorStop(0, c0); gr.addColorStop(1, c1);
  g.fillStyle = gr; g.beginPath(); g.arc(m, m, m - 1, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.beginPath(); g.arc(m, m, m - 3, 0, 7); g.stroke();
  g.strokeStyle = '#08080a'; g.lineWidth = Math.max(3, n * 0.009);
  for (let i = 0; i < 4; i++) { const a = rot + i * Math.PI / 2; g.beginPath(); g.moveTo(m, m); g.lineTo(m + Math.cos(a) * (m - 2), m + Math.sin(a) * (m - 2)); g.stroke(); }
  g.fillStyle = '#08080a'; g.beginPath(); g.arc(m, m, m * hole / span, 0, 7); g.fill();
  return { cv: c, span };
}
function sprJWST() {              // 18 Sechsecke, 1,32 m von Kante zu Kante
  const n = 900, c = mk(n), g = c.getContext('2d'), span = 6.6, s = n / span, R = 1.32 / Math.sqrt(3);
  const gr = g.createLinearGradient(0, 0, n, n); gr.addColorStop(0, '#f3d98a'); gr.addColorStop(0.5, '#d4a93c'); gr.addColorStop(1, '#9c6f1c');
  g.fillStyle = gr;
  [3, 4, 5, 4, 3].forEach((cnt, ci) => { for (let i = 0; i < cnt; i++) { if (ci === 2 && i === 2) continue; hexPath(g, n / 2 + (ci - 2) * 1.5 * R * s, n / 2 + (i - (cnt - 1) / 2) * 1.32 * s, R * s * 0.965); g.fill(); } });
  return { cv: c, span };
}
function sprELT() {               // 798 Segmente, außen 39 m, in der Mitte frei
  const n = 1500, c = mk(n), g = c.getContext('2d'), span = 39.3, s = n / span, R = 0.716, rnd = seeded(39), cells = [];
  for (let q = -22; q <= 22; q++) for (let r = -30; r <= 30; r++) { const x = 1.5 * R * q, y = Math.sqrt(3) * R * (r + q / 2), dd = Math.hypot(x, y); if (dd >= 5.2 && dd < 21) cells.push([dd, x, y]); }
  cells.sort((a, b) => a[0] - b[0]);
  for (const [, x, y] of cells.slice(0, 798)) { g.fillStyle = `hsl(214, 16%, ${(58 + rnd() * 14).toFixed(1)}%)`; hexPath(g, n / 2 + x * s, n / 2 + y * s, R * s * 0.93); g.fill(); }
  return { cv: c, span };
}
// Mensch als Größenmaßstab: nur eine weiße Umrisslinie aus wenigen Formen: Kopf, Körper und zwei Arme. Maße in Metern, Füße bei y = 0, 1,75 m groß.
const HUMAN_H = 1.75;
function drawHuman(g, X, Y, s, d) {
  const lw = clamp(0.03 * s, d, 1.75 * d), x = (v) => X + v * s, y = (v) => Y - lw / 2 - v * (s - lw / HUMAN_H);
  const r = (v) => v * s;
  g.strokeStyle = INK; g.lineWidth = lw; g.lineJoin = g.lineCap = 'round';
  // Kopf
  g.beginPath(); g.arc(x(0), y(1.61), r(0.13), 0, 6.2832); g.stroke();
  // Körper: ein abgerundetes Rechteck mit einem Schlitz zwischen den Beinen
  const W = 0.165, top = 1.4, gap = 0.028, crotch = 0.74;
  g.beginPath();
  g.moveTo(x(-gap), y(0));
  g.arcTo(x(-W), y(0), x(-W), y(0.3), r(0.05));
  g.arcTo(x(-W), y(top), x(0), y(top), r(0.09));
  g.arcTo(x(W), y(top), x(W), y(1), r(0.09));
  g.arcTo(x(W), y(0), x(gap), y(0), r(0.05));
  g.lineTo(x(gap), y(0));
  g.lineTo(x(gap), y(crotch)); g.arc(x(0), y(crotch), r(gap), 0, Math.PI, true); g.lineTo(x(-gap), y(0));
  g.closePath(); g.stroke();
  // Arme: zwei schmale abgerundete Rechtecke neben dem Körper
  const aw = 0.085, ax = W + 0.04;
  for (const m of [-1, 1]) { rr(g, x(m === 1 ? ax : -ax - aw), y(1.37), r(aw), y(0.76) - y(1.37), r(aw / 2)); g.stroke(); }
}
// Die Bilder der Spiegel entstehen erst, wenn sie gebraucht werden (span: Kantenlänge des Bildes in Metern)
const OBJ = [
  { cx: 0.043, d: 0.0675, name: 'Unser Objektiv', size: '6,75 cm', span: 0.086, make: sprLens },
  { cx: 3.1, d: 2.4, name: 'Hubble', size: '2,4 m', span: 2.4, make: () => sprDisc(2.4, 0.4, 0, '#c9d3e6', '#7f8aa3') },
  { cx: 8.4, d: 6.6, name: 'JWST', size: '6,5 m', span: 6.6, make: sprJWST },
  { cx: 16.8, d: 8.2, name: 'VLT', size: '8,2 m', span: 8.2, make: () => sprDisc(8.2, 0.62, Math.PI / 4, '#b9c7d6', '#6d7c8f') },
  { cx: 44.6, d: 39.3, name: 'ELT', size: '39 m', span: 39.3, make: sprELT }
];
const sprite = (o) => o.spr || (o.spr = o.make());
const HUMAN_X = 1.0;                       // steht einen Meter neben dem Objektiv
const WV = [0.2, 4.9, 12.6, 22.6, 70];     // Bildbreite in Metern je Station
const scv = $('#scale-cv'), sg = scv.getContext('2d'), ssteps = [...document.querySelectorAll('.sstep')];
let lastU = -1, scaleInfo = [];
function drawScale(u) {
  const g = sg, w = scv.width, h = scv.height, d = dprOf();
  const k = Math.min(WV.length - 2, Math.floor(u)), f = u - k;
  const s = w / Math.exp(lerp(Math.log(WV[k]), Math.log(WV[k + 1]), f)), X0 = 0.07 * w, YG = Math.round(0.8 * h);
  g.globalAlpha = 1; g.fillStyle = TILE; g.fillRect(0, 0, w, h);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.fillStyle = 'rgba(245,245,247,0.4)'; g.fillRect(0, YG, w, Math.max(1, d));
  for (const o of OBJ) {
    const size = o.span * s, xs = X0 + o.cx * s;
    if (xs - size / 2 > w) continue;
    if (size < 3 * d) { g.fillStyle = INK; g.beginPath(); g.arc(xs, YG - Math.max(size / 2, d), Math.max(size / 2, 0.9 * d), 0, 7); g.fill(); }
    else g.drawImage(sprite(o).cv, xs - size / 2, YG - size, size, size);
    const a = smooth(20 * d, 31 * d, o.d * s);
    if (a > 0) {
      g.globalAlpha = a; g.fillStyle = INK; g.textAlign = 'center';
      const lx = clamp(xs, 50 * d, w - 34 * d);
      g.font = `600 ${13 * d}px ${FONT}`; g.fillText(o.name, lx, YG + 20 * d);
      g.font = `400 ${13 * d}px ${FONT}`; g.fillText(o.size, lx, YG + 37 * d);
      g.globalAlpha = 1;
    }
  }
  if (HUMAN_H * s >= 7 * d && X0 + (HUMAN_X - 4) * s <= w) drawHuman(g, X0 + HUMAN_X * s, YG, s, d);
}
function updateScale(s) {
  if (!vis.get('scale-cv')) return;      // gezeichnet wird ab kurz bevor die Fläche ins Bild kommt
  const trig = vh * 0.72; let k = 0, p = 0;
  scaleInfo.forEach((r, i) => { const top = r.top - s; if (top < trig) { k = i; p = clamp((trig - top) / r.height, 0, 1); } });
  const u = Math.min(WV.length - 1, k + (k < WV.length - 1 ? smooth(0.4, 0.98, p) : 0));
  const resized = fit(scv);
  if (!resized && Math.abs(u - lastU) < 1e-4) return;
  lastU = u; drawScale(u);
}

/* ---------- start ---------- */
pickTarget();
fitViewer(); sizeSensor(); drawSensor(-1);
measure();
requestAnimationFrame(frame);
// Neu gemessen wird nur, wenn sich Fenster oder Inhalt geändert haben
const wrapEl = $('#wrap'), sizes = () => [viewW, viewH, wrapEl.offsetWidth, wrapEl.offsetHeight].join();
let mt = 0, measured = sizes();
const remeasure = () => {
  clearTimeout(mt);
  mt = setTimeout(() => {
    syncView();
    if (sizes() === measured) return;
    fitViewer(); sizeSensor(); drawSensor(hitState ? 3 : -1); measure();
    measured = sizes();
  }, 120);
};
addEventListener('resize', () => { sizeStars(); remeasure(); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(remeasure);
new ResizeObserver(remeasure).observe(wrapEl);
// Vorarbeiten für weiter unten: einzeln und nur, solange nicht gescrollt wird. Wer vorher dort ankommt,
// bekommt sie an Ort und Stelle (needExposure, needRot, sprite).
// Kommt eine der Flächen in die Nähe (vier Fensterhöhen), läuft der Rest auch während des Scrollens, mit Abstand
// zwischen den Schritten, damit höchstens einzelne Bilder ausfallen.
const todo = [needExposure, needRot, ...OBJ.map((o) => () => sprite(o))];
const soon = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 2000 }) : (f) => setTimeout(f, 80);
let rush = false;
function idleWork() {
  if (!todo.length) return;
  if (rush || performance.now() - lastMove > 300) todo.shift()();
  if (rush) setTimeout(idleWork, 200); else soon(idleWork);
}
const nearIO = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) rush = true; }, { rootMargin: '400% 0px' });
[rot, $('#scrolly'), scv].forEach((el) => nearIO.observe(el));
addEventListener('scroll', wake, { passive: true });
Promise.all([...frames, fullImg].map((im) => im.decode())).then(() => {
  ready = true; lastKey = ''; redraw();
  if (rotNear) needRot();
  setTimeout(idleWork, rush ? 0 : 1000);
}).catch((e) => console.error('Die Bilder konnten nicht geladen werden', e));
})();
