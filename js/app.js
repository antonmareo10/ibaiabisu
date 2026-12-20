import { TEXTOS, FUENTES } from './i18n.js';
import {
  PERIODOS, tramoCalado, probabilidad, resumirPunto, rangoCercano, anillo, leerCalado,
  estacionCercana, norm, filtrarPortales, ordenarPortales,
} from './kalkulua.js';

// ---------------------------------------------------------------------------
// Servicios públicos, sin clave
// ---------------------------------------------------------------------------
const NORA = 'https://api.euskadi.eus/nora';
const WMS_URA = 'https://www.geo.euskadi.eus/WMS_URA';
const WMS_ORTO = 'https://www.geo.euskadi.eus/WMS_ORTOARGAZKIAK';
const ESTACIONES = 'https://opendata.euskadi.eus/contenidos/ds_meteorologicos/estaciones_meteorologicas/opendata/estaciones.json';
const VISOR = 'https://www.geo.euskadi.eus/geobisorea';

const CAPAS_CALADO = PERIODOS.map((T) => `cp_calado_para_periodo_retorno_${T}_anos`);
const CAPAS_PUNTO = ['cp_inundabilidad_CAPV', ...CAPAS_CALADO, 'has_unidades_hidrologicas'];
const MAX_LISTA = 300;

// ---------------------------------------------------------------------------
// Estado e idioma
// ---------------------------------------------------------------------------
const estado = { lang: 'eu', munis: [], vista: null, mapa: null, estaciones: null, turno: 0 };
const $ = (s, el = document) => el.querySelector(s);
const t = (k, v = {}) => String(TEXTOS[estado.lang][k] ?? TEXTOS.es[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dec = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toString().replace('.', ',');
// En euskera el símbolo de porcentaje va delante: «% 26».
const pc = (x) => { const v = x * 100; const s = v < 10 ? dec(v, 1) : String(Math.round(v)); return estado.lang === 'eu' ? `% ${s}` : `${s} %`; };
const metros = (n) => dec(n, 2);

function idiomaInicial() {
  const p = new URLSearchParams(location.search).get('lang');
  if (p === 'eu' || p === 'es') return p;
  try { const g = localStorage.getItem('lang'); if (g === 'eu' || g === 'es') return g; } catch {}
  const nav = (navigator.languages || [navigator.language || 'eu']).map((x) => x.toLowerCase());
  const eu = nav.findIndex((x) => x.startsWith('eu'));
  const es = nav.findIndex((x) => x.startsWith('es'));
  if (eu !== -1 && (es === -1 || eu < es)) return 'eu';
  return es !== -1 ? 'es' : 'eu';
}

function aplicarIdioma(lang) {
  estado.lang = lang;
  document.documentElement.lang = lang;
  try { localStorage.setItem('lang', lang); } catch {}
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  document.querySelectorAll('.lang__btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  document.title = t('title');
  pintarFijos();
  if (estado.vista) repintar();
}

// ---------------------------------------------------------------------------
// Red
// ---------------------------------------------------------------------------
async function pedir(url, intentos = 2) {
  let ultimo;
  for (let i = 0; i < intentos; i++) {
    const ctl = new AbortController();
    const reloj = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return JSON.parse(await r.text());
    } catch (e) {
      ultimo = e;
    } finally {
      clearTimeout(reloj);
    }
  }
  throw ultimo;
}

function urlInfo(lon, lat, capas, medio = 0.00005, max = 10) {
  const p = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo', LAYERS: capas.join(','), QUERY_LAYERS: capas.join(','), STYLES: '',
    CRS: 'CRS:84', BBOX: [lon - medio, lat - medio, lon + medio, lat + medio].join(','), WIDTH: '3', HEIGHT: '3', I: '1', J: '1',
    INFO_FORMAT: 'application/geo+json', FEATURE_COUNT: String(max),
  });
  return `${WMS_URA}?${p}`;
}

async function infoPunto(lon, lat, capas, medio, max) {
  const j = await pedir(urlInfo(lon, lat, capas, medio, max));
  if (!j || !Array.isArray(j.features)) throw new Error('Respuesta inesperada del WMS');
  return j.features;
}

async function cargarEstaciones() {
  if (!estado.estaciones) estado.estaciones = await pedir(ESTACIONES);
  return estado.estaciones;
}

// ---------------------------------------------------------------------------
// Estado en pantalla
// ---------------------------------------------------------------------------
function decir(html, clase = '') {
  const el = $('#status');
  el.className = `status ${clase}`.trim();
  el.innerHTML = html;
}
const cargando = (k) => decir(`<span class="spinner" aria-hidden="true"></span>${esc(t(k))}`);

function fallo(k, reintentar, enlace) {
  cerrarMapa();
  $('#results').innerHTML = '';
  estado.vista = { tipo: 'error', k, reintentar, enlace };
  const mas = enlace ? ` <a href="${esc(enlace)}" rel="noopener">${esc(t('official'))}</a>` : '';
  decir(`${esc(t(k))}${mas} <button type="button" class="btn btn--ghost" id="retry">${esc(t('retry'))}</button>`, 'is-error');
  $('#retry').addEventListener('click', reintentar);
}

// ---------------------------------------------------------------------------
// Direcciones (NORA)
// ---------------------------------------------------------------------------
const TIPOS_VIA = /^(c\/|calle|kalea|kale|avenida|avda\.?|etorbidea|paseo|pasealekua|plaza|enparantza|plazuela|camino|bidea|barrio|auzoa|grupo|taldea|travesia|zeharkalea|alameda|zumarkalea|ronda|carretera|errepidea|calzada|galtzada)\s+/i;
const PREPOS = /^(de la|de los|de las|del|de)\s+/i;

function limpiarCalle(s) {
  let x = s.trim().replace(/\s+/g, ' ');
  x = x.replace(TIPOS_VIA, '').replace(PREPOS, '');
  x = x.replace(/\s+(kalea|etorbidea|pasealekua|plaza|enparantza|bidea|auzoa|galtzada)$/i, '');
  return x.trim();
}

/** Nombre de la vía con su tipo en el idioma activo. */
function nombreVia(calle) {
  const nombre = calle.officialName ?? calle.name ?? '';
  const [eu, es] = String(calle.streetType ?? '').split('/').map((x) => x.trim());
  const yaLleva = TIPOS_VIA.test(`${nombre} `) || /\s(kalea|etorbidea|pasealekua|plaza|enparantza|bidea|auzoa|galtzada)$/i.test(nombre);
  if (yaLleva || !eu) return nombre;
  return estado.lang === 'eu' ? `${nombre} ${eu.toLowerCase()}` : `${es || eu} ${nombre}`;
}

function direccion(v) {
  const num = v.portal.name ?? v.portal.officialName ?? '';
  return `${nombreVia(v.calle)} ${num}`.trim();
}

function muniElegido() {
  const q = norm($('#muni').value);
  if (!q) return null;
  return estado.munis.find((m) => norm(m.n) === q)
    ?? estado.munis.find((m) => m.n.split(/[\/-]/).some((p) => norm(p) === q))
    ?? (() => { const c = estado.munis.filter((m) => norm(m.n).includes(q)); return c.length === 1 ? c[0] : null; })();
}

function marcarError(id, k) {
  const inp = $(`#${id}`);
  const err = $(`#${id}-err`);
  if (k) { inp.setAttribute('aria-invalid', 'true'); err.textContent = t(k); err.hidden = false; } else { inp.removeAttribute('aria-invalid'); err.hidden = true; err.textContent = ''; }
}

async function buscar() {
  const muni = muniElegido();
  const texto = limpiarCalle($('#street').value);
  const num = $('#num').value.trim();
  marcarError('muni', muni ? null : 'err_muni');
  marcarError('street', texto.length >= 3 ? null : 'err_street');
  if (!muni) { $('#muni').focus(); return; }
  if (texto.length < 3) { $('#street').focus(); return; }
  $('#muni').value = muni.n;

  const turno = ++estado.turno;
  cerrarMapa();
  $('#results').innerHTML = '';
  estado.vista = null;
  cargando('st_streets');
  let calles;
  try {
    const j = await pedir(`${NORA}/states/16/counties/${muni.c}/streets?filterBy=${encodeURIComponent(texto)}`);
    calles = (Array.isArray(j) ? j : []).filter((c) => c?.locality?.municipality?.id === muni.m && c?.locality?.id);
  } catch {
    if (turno === estado.turno) fallo('err_nora', buscar);
    return;
  }
  if (turno !== estado.turno) return;
  if (!calles.length) { decir(esc(t('st_no_street', { muni: muni.n })), 'is-warn'); return; }
  // Si alguna calle se llama exactamente así, se prefiere a las que solo contienen el texto.
  const exactas = calles.filter((c) => norm(c.officialName) === norm(texto));
  if (exactas.length === 1) calles = exactas;
  if (calles.length === 1) return verPortales(muni, calles[0], num);
  estado.vista = { tipo: 'calles', muni, calles, num };
  repintar();
}

async function verPortales(muni, calle, num) {
  const turno = ++estado.turno;
  cargando('st_portals');
  $('#results').innerHTML = '';
  let portales;
  try {
    const j = await pedir(`${NORA}/states/16/counties/${muni.c}/municipalities/${muni.m}/localities/${calle.locality.id}/streets/${calle.id}/portals?summarized=true`);
    portales = ordenarPortales(Array.isArray(j) ? j : []);
  } catch {
    if (turno === estado.turno) fallo('err_nora', () => verPortales(muni, calle, num));
    return;
  }
  if (turno !== estado.turno) return;
  if (!portales.length) { decir(esc(t('st_no_portals')), 'is-warn'); return; }
  const coinciden = num ? filtrarPortales(portales, num) : portales;
  if (num && coinciden.length === 1) return consultar(muni, calle, coinciden[0]);
  if (!num && portales.length === 1) return consultar(muni, calle, portales[0]);
  estado.vista = { tipo: 'portales', muni, calle, num, portales: coinciden.length ? coinciden : portales, sinNumero: Boolean(num) && !coinciden.length };
  repintar();
}

// ---------------------------------------------------------------------------
// Consulta de inundabilidad (WMS de URA)
// ---------------------------------------------------------------------------
async function consultar(muni, calle, portal) {
  const turno = ++estado.turno;
  const g = portal?.geoLocation?.position?.GOOGLE;
  const lon = Number(g?.x);
  const lat = Number(g?.y);
  $('#results').innerHTML = '';
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) { decir(esc(t('st_no_coords')), 'is-warn'); return; }
  cargando('st_flood');
  const utm = portal.geoLocation.position.ETRS89;
  const v = { tipo: 'resultado', muni, calle, portal, lon, lat, utm, capa: 'zonas', fecha: new Date() };

  // La estación y la ARPSI son complementos: si fallan, el resultado principal sigue.
  const pEstacion = cargarEstaciones().then((e) => estacionCercana(e, lon, lat)).catch(() => undefined);
  const pArpsi = infoPunto(lon, lat, ['cp_ARPSIS'], 0.003, 3).then((f) => f.map((x) => x.properties)).catch(() => undefined);
  try {
    v.res = resumirPunto(await infoPunto(lon, lat, CAPAS_PUNTO));
  } catch {
    if (turno === estado.turno) fallo('err_ura', () => consultar(muni, calle, portal), enlaceVisor(v));
    return;
  }
  // Si el portal está en zona pero el ráster no da calado justo en ese píxel, se mira alrededor (10 m).
  v.cerca = null;
  if (PERIODOS.some((T) => v.res.periodos[T].dentro && v.res.periodos[T].calado == null)) {
    try {
      const listas = await Promise.all(anillo(lon, lat, 10).map(async ([x, y]) => {
        const f = await infoPunto(x, y, CAPAS_CALADO);
        const o = {};
        for (const k of f) { const T = Number(String(k.layerName).match(/_(\d+)_anos$/)?.[1]); o[T] = leerCalado(k.properties?.['Classify.Pixel Value']); }
        return o;
      }));
      v.cerca = rangoCercano(listas);
    } catch { v.cerca = null; }
  }
  [v.estacion, v.arpsi] = await Promise.all([pEstacion, pArpsi]);
  if (turno !== estado.turno) return;
  estado.vista = v;
  repintar();
  decir(esc(t('st_done', { addr: direccion(v) })));
  const h = $('#r-title');
  if (h) h.focus({ preventScroll: true });
  $('#results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function enlaceVisor(v) {
  const x = Number(v.utm?.x);
  const y = Number(v.utm?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return FUENTES[0][estado.lang];
  const d = 350;
  const p = new URLSearchParams({
    lang: estado.lang === 'eu' ? 'EU' : 'ES', xmin: Math.round(x - d), xmax: Math.round(x + d), ymin: Math.round(y - d), ymax: Math.round(y + d),
    base_layer: 'Ortofoto-cartografia', wmsLayers: 'ura-inundabilidad',
  });
  return `${VISOR}?${p}#inundabilidad_inundabilidad_CAPV_500,inundabilidad_ARPSIS`;
}

// ---------------------------------------------------------------------------
// Pintado
// ---------------------------------------------------------------------------
function repintar() {
  const v = estado.vista;
  if (!v) return;
  if (v.tipo === 'error') return fallo(v.k, v.reintentar, v.enlace);
  if (v.tipo === 'calles') return pintarCalles(v);
  if (v.tipo === 'portales') return pintarPortales(v);
  return pintarResultado(v);
}

function pintarCalles(v) {
  cerrarMapa();
  decir(esc(t('st_pick_street', { n: v.calles.length })));
  const ul = document.createElement('ul');
  ul.className = 'picks';
  for (const c of v.calles.slice(0, MAX_LISTA)) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pick';
    const loc = c.locality?.officialName && norm(c.locality.officialName) !== norm(v.muni.n) ? c.locality.officialName : '';
    b.innerHTML = `<span class="pick__a">${esc(nombreVia(c))}</span>${loc ? `<span class="pick__b">${esc(loc)}</span>` : ''}`;
    b.addEventListener('click', () => verPortales(v.muni, c, v.num));
    li.append(b);
    ul.append(li);
  }
  $('#results').replaceChildren(ul);
}

function pintarPortales(v) {
  cerrarMapa();
  const cab = `${nombreVia(v.calle)}, ${v.muni.n}`;
  decir(esc(v.sinNumero ? t('st_no_number', { num: v.num }) : t('st_pick_portal', { n: v.portales.length })), v.sinNumero ? 'is-warn' : '');
  const h = document.createElement('h2');
  h.className = 'picks__h';
  h.textContent = cab;
  const ul = document.createElement('ul');
  ul.className = 'picks picks--num';
  for (const p of v.portales.slice(0, MAX_LISTA)) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pick';
    b.innerHTML = `<span class="pick__a"><span class="sr-only">${esc(t('portal'))} </span>${esc(p.name)}</span>${p.postalCode ? `<span class="pick__b">${esc(t('pc'))} ${esc(p.postalCode)}</span>` : ''}`;
    b.addEventListener('click', () => consultar(v.muni, v.calle, p));
    li.append(b);
    ul.append(li);
  }
  $('#results').replaceChildren(h, ul);
}

function textoTramo(m, clave = 'range') {
  const tr = tramoCalado(m);
  if (!tr) return '';
  if (tr[1] === Infinity) return t('range_top');
  return t(clave, { a: dec(tr[0], 2), b: dec(tr[1], 2) });
}

function textoRango(r, clave = 'range') {
  const a = tramoCalado(r.min);
  const b = tramoCalado(r.max);
  if (b[1] === Infinity) return a[0] >= 3 ? t('range_top') : `${dec(a[0], 2)} m – ${t('range_top').toLowerCase()}`;
  return t(clave, { a: dec(a[0], 2), b: dec(b[1], 2) });
}

function fechaTexto(d) {
  const z = (n) => String(n).padStart(2, '0');
  const hora = `${z(d.getHours())}:${z(d.getMinutes())}`;
  return estado.lang === 'eu' ? `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}, ${hora}` : `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()}, ${hora}`;
}

function pintarResultado(v) {
  const { res } = v;
  const T = res.peor;
  const addr = direccion(v);
  const lineas = [];
  let desajuste = false;

  if (T) {
    lineas.push(`<p class="verdict verdict--t${T}"><strong>${esc(t('v_in', { T }))}</strong></p>`);
    lineas.push(`<p>${esc(t(`v_freq_${T}`, { p: pc(1 / T), p30: pc(probabilidad(T, 30)) }))}</p>`);
    // Calado del escenario más frecuente que tenga dato: en el punto o, si no, alrededor.
    const conDato = PERIODOS.find((x) => res.periodos[x].dentro && res.periodos[x].calado != null);
    const conCerca = PERIODOS.find((x) => res.periodos[x].dentro && v.cerca?.[x]);
    if (conDato) {
      const m = res.periodos[conDato].calado;
      lineas.push(`<p class="depth">${esc(tramoCalado(m)[1] === Infinity ? t('v_depth_top', { T: conDato }) : t('v_depth', { T: conDato, r: textoTramo(m) }))}</p>`);
    } else if (conCerca) {
      lineas.push(`<p class="depth">${esc(t('v_depth_near', { T: conCerca, r: textoRango(v.cerca[conCerca]) }))}</p>`);
    } else {
      lineas.push(`<p class="depth">${esc(t('v_depth_none'))}</p>`);
    }
    desajuste = PERIODOS.some((x) => { const p = res.periodos[x]; return p.zona ? p.calado == null && !v.cerca?.[x] : p.calado != null; });
  } else {
    lineas.push(`<p class="verdict verdict--out"><strong>${esc(t('v_out'))}</strong></p>`);
    lineas.push(`<p>${esc(t('v_out_sub'))}</p>`);
  }
  if (res.revision) lineas.push(`<p class="warn">${esc(t('v_revision'))}</p>`);
  if (desajuste) lineas.push(`<p class="warn">${esc(t('v_mismatch'))}</p>`);

  const filas = PERIODOS.map((x) => {
    const p = res.periodos[x];
    let calado;
    if (!p.dentro) calado = t('depth_na');
    else if (p.calado != null) calado = textoTramo(p.calado, 'range_cell');
    else if (v.cerca?.[x]) calado = t('depth_near', { r: textoRango(v.cerca[x], 'range_cell') });
    else calado = t('depth_nodata');
    const zona = p.dentro ? (p.pipi ? t('yes_pipi') : t('yes')) : t('no');
    return `<tr class="${p.dentro ? `is-in is-t${x}` : ''}"><th scope="row">${esc(t('t_row_short', { T: x }))} <span class="sub">${esc(t('t_row_sub', { p: pc(1 / x) }))}</span></th>`
      + `<td><span class="yn ${p.dentro ? 'yn--y' : 'yn--n'}">${esc(zona)}</span></td><td>${esc(calado)}</td><td class="num">${esc(pc(probabilidad(x, 30)))}</td></tr>`;
  }).join('');

  const det = [];
  if (res.cuenca) det.push([t('d_basin'), esc(res.cuenca)]);
  if (v.arpsi) {
    det.push([t('d_arpsi'), v.arpsi.length
      ? v.arpsi.map((a) => `${esc(String(a.CODIGO_SUB ?? '').trim())} · ${esc(String(a.NOMBRE_SUB ?? a.APSF_NAME ?? '').trim())}`).join('<br>') + ` <span class="muted">(${esc(t('d_arpsi_near'))})</span>`
      : esc(t('d_arpsi_none'))]);
  }
  if (res.estudio && (res.estudio.anio || res.estudio.nombre)) {
    det.push([t('d_study'), `${esc(res.estudio.anio)}${res.estudio.anio && res.estudio.nombre ? ' · ' : ''}<span lang="es">${esc(res.estudio.nombre)}</span>`]);
  }
  if (v.estacion) {
    const url = estado.lang === 'eu' ? String(v.estacion.url ?? '').replace(/\/es\/$/, '/eu/') : v.estacion.url;
    det.push([t('d_station'), `${esc(t('d_station_txt', { name: v.estacion.nombre, code: v.estacion.codigo, muni: v.estacion.municipio, km: dec(v.estacion.km, 1) }))}`
      + `${url ? ` <a href="${esc(url)}" rel="noopener">${esc(t('d_station_link'))}</a>.` : ''} <span class="muted">${esc(t('d_station_note'))}</span>`]);
  } else if (v.estacion === undefined) {
    det.push([t('d_station'), esc(t('d_station_err'))]);
  }
  det.push([t('d_coords'), `${dec(v.lat, 5)}, ${dec(v.lon, 5)} <span class="muted">(${esc(t('d_coords_src'))})</span>`]);

  const capas = [['zonas', t('map_zones')], ...PERIODOS.map((x) => [`c${x}`, t('map_depth', { T: x })])];
  const html = `
<article class="result card" aria-labelledby="r-title">
  <div class="result__text">
    <p class="kicker">${esc(t('portal'))}</p>
    <h2 id="r-title" tabindex="-1">${esc(addr)} <span class="r-where">${esc([v.portal.postalCode, v.muni.n].filter(Boolean).join(' '))}</span></h2>
    ${lineas.join('\n    ')}
    <div class="table-wrap" tabindex="0" role="region" aria-label="${esc(t('t_scroll'))}"><table class="tbl">
      <caption>${esc(t('t_caption'))}</caption>
      <thead><tr><th scope="col">${esc(t('t_scn'))}</th><th scope="col">${esc(t('t_zone'))}</th><th scope="col">${esc(t('t_depth'))}</th><th scope="col" class="num">${esc(t('t_p30'))}</th></tr></thead>
      <tbody>${filas}</tbody>
    </table></div>
    <h3>${esc(t('d_title'))}</h3>
    <dl class="kv">${det.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${x}</dd></div>`).join('')}</dl>
    <p><a href="${esc(enlaceVisor(v))}" rel="noopener">${esc(t('official'))}</a></p>
    <p class="muted small">${esc(t('source_line', { date: fechaTexto(v.fecha) }))}</p>
    <p class="disclaimer">${esc(t('disclaimer'))}</p>
  </div>
  <figure class="mapbox">
    <h3>${esc(t('map_title'))}</h3>
    <fieldset class="layers"><legend>${esc(t('map_show'))}</legend>
      ${capas.map(([k, n]) => `<label class="layer"><input type="radio" name="capa" value="${k}"${v.capa === k ? ' checked' : ''}> <span>${esc(n)}</span></label>`).join('')}
    </fieldset>
    <div id="map" class="map" role="region" aria-label="${esc(t('map_aria'))}"></div>
    <p id="map-msg" class="map-msg" hidden></p>
    <div id="legend" class="legend"></div>
    <figcaption>${esc(t('map_alt'))}</figcaption>
  </figure>
</article>
<p class="again"><button type="button" class="btn btn--ghost" id="again">${esc(t('back'))}</button></p>`;
  cerrarMapa();
  $('#results').innerHTML = html;
  $('#again').addEventListener('click', () => {
    estado.turno++;
    cerrarMapa();
    estado.vista = null;
    $('#results').innerHTML = '';
    decir('');
    $('#street').focus();
    $('#street').select();
  });
  document.querySelectorAll('input[name="capa"]').forEach((r) => r.addEventListener('change', () => { v.capa = r.value; ponerCapa(v); }));
  abrirMapa(v, addr);
}

// ---------------------------------------------------------------------------
// Mapa (Leaflet, servido desde esta misma web)
// ---------------------------------------------------------------------------
function cerrarMapa() {
  if (estado.mapa) { try { estado.mapa.map.remove(); } catch {} estado.mapa = null; }
}

function abrirMapa(v, addr) {
  const L = window.L;
  const msg = $('#map-msg');
  if (!L) { $('#map').hidden = true; msg.textContent = t('map_none'); msg.hidden = false; pintarLeyenda(v); return; }
  const map = L.map('map', { center: [v.lat, v.lon], zoom: 17, minZoom: 9, maxZoom: 19, scrollWheelZoom: false, attributionControl: false });
  L.control.attribution({ prefix: '<a href="https://leafletjs.com" rel="noopener">Leaflet</a>' }).addTo(map);
  map.zoomControl.remove();
  L.control.zoom({ zoomInTitle: estado.lang === 'eu' ? 'Hurbildu' : 'Acercar', zoomOutTitle: estado.lang === 'eu' ? 'Urrundu' : 'Alejar' }).addTo(map);
  let avisado = false;
  const alFallar = () => { if (!avisado) { avisado = true; msg.textContent = t('map_err'); msg.hidden = false; } };
  L.tileLayer.wms(WMS_ORTO, { layers: 'ORTO_EGUNERATUENA_MAS_ACTUALIZADA', format: 'image/jpeg', version: '1.1.1', maxZoom: 19, attribution: 'Eusko Jaurlaritza / Gobierno Vasco. geoEuskadi' })
    .on('tileerror', alFallar).addTo(map);
  const capa = L.tileLayer.wms(WMS_URA, { layers: 'cp_inundabilidad_CAPV', format: 'image/png', transparent: true, version: '1.1.1', opacity: 0.7, maxZoom: 19, attribution: 'URA · Open Data Euskadi (CC BY 4.0)' })
    .on('tileerror', alFallar).addTo(map);
  L.marker([v.lat, v.lon], { icon: L.divIcon({ className: 'pin', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false, keyboard: false, alt: '' }).addTo(map);
  estado.mapa = { map, capa };
  ponerCapa(v);
  $('#map').setAttribute('aria-label', `${t('map_aria')}. ${t('marker', { addr })}`);
}

function ponerCapa(v) {
  const m = estado.mapa;
  if (m) {
    const T = v.capa.startsWith('c') ? Number(v.capa.slice(1)) : null;
    m.capa.setParams({ layers: T ? `cp_calado_para_periodo_retorno_${T}_anos` : 'cp_inundabilidad_CAPV' });
  }
  pintarLeyenda(v);
}

function pintarLeyenda(v) {
  const el = $('#legend');
  if (!el) return;
  const pin = `<span class="lg"><span class="lg__pin" aria-hidden="true"></span>${esc(t('lg_portal'))}</span>`;
  if (v.capa === 'zonas') {
    el.innerHTML = `${pin}${PERIODOS.map((T) => `<span class="lg"><span class="lg__sw lg__sw--${T}" aria-hidden="true"></span>${esc(t(`lg_${T}`))}</span>`).join('')}`;
  } else {
    const T = v.capa.slice(1);
    el.innerHTML = `${pin}<img class="lg__img" src="${WMS_URA}?SERVICE=WMS&amp;VERSION=1.3.0&amp;REQUEST=GetLegendGraphic&amp;FORMAT=image/png&amp;LAYER=cp_calado_para_periodo_retorno_${T}_anos" alt="${esc(t('lg_depth_alt'))}">`;
  }
}

// ---------------------------------------------------------------------------
// Bloques fijos que dependen del idioma
// ---------------------------------------------------------------------------
function pintarFijos() {
  $('#prob-wrap').setAttribute('aria-label', t('p_scroll'));
  $('#prob-table').innerHTML = `<caption>${esc(t('p_caption'))}</caption>
<thead><tr><th scope="col">${esc(t('p_scn'))}</th><th scope="col" class="num">${esc(t('p_year'))}</th><th scope="col" class="num">${esc(t('p_10'))}</th><th scope="col" class="num">${esc(t('p_30'))}</th></tr></thead>
<tbody>${PERIODOS.map((T) => `<tr><th scope="row">${esc(t('t_row', { T }))}</th><td class="num">${esc(pc(1 / T))}</td><td class="num">${esc(pc(probabilidad(T, 10)))}</td><td class="num">${esc(pc(probabilidad(T, 30)))}</td></tr>`).join('')}</tbody>`;
  const lista = (id, arr) => { $(id).innerHTML = arr.map((x) => `<li>${esc(x)}</li>`).join(''); };
  lista('#does-list', TEXTOS[estado.lang].does);
  lista('#not-list', TEXTOS[estado.lang].nots);
  $('#sources').innerHTML = FUENTES.map((f) => `<li><a href="${esc(f[estado.lang])}" rel="noopener">${esc(t(`s_${f.k}`))}</a>: ${esc(t(`s_use_${f.k}`))}.</li>`).join('');
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
async function iniciar() {
  aplicarIdioma(idiomaInicial());
  document.querySelectorAll('.lang__btn').forEach((b) => b.addEventListener('click', () => aplicarIdioma(b.dataset.lang)));
  $('#form').addEventListener('submit', (e) => { e.preventDefault(); buscar(); });
  ['muni', 'street'].forEach((id) => $(`#${id}`).addEventListener('input', () => marcarError(id, null)));

  try {
    const r = await fetch('data/udalerriak.json');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    estado.munis = await r.json();
    $('#muni-list').innerHTML = estado.munis.map((m) => `<option value="${esc(m.n)}"></option>`).join('');
  } catch {
    decir(esc(t('err_data')), 'is-error');
    return;
  }

  const ejemplo = (s) => {
    const [c, m, calle, num] = s.split('|');
    const muni = estado.munis.find((x) => x.c === c && x.m === m);
    if (!muni) return;
    $('#muni').value = muni.n;
    $('#street').value = calle;
    $('#num').value = num;
    buscar();
  };
  document.querySelectorAll('[data-ex]').forEach((b) => b.addEventListener('click', () => ejemplo(b.dataset.ex)));
  if (new URLSearchParams(location.search).get('demo') === '1') ejemplo($('[data-ex]').dataset.ex);
}

iniciar();
