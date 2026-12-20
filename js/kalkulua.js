// Cálculos puros: sin DOM ni red, para poder probarlos con «node --test».

export const PERIODOS = [10, 100, 500];

// Tramos de calado de la leyenda oficial de URA (metros).
export const TRAMOS = [
  [0, 0.25], [0.25, 0.5], [0.5, 0.75], [0.75, 1], [1, 1.5], [1.5, 2], [2, 3], [3, Infinity],
];

/** Tramo oficial en el que cae un calado en metros. */
export function tramoCalado(m) {
  if (!Number.isFinite(m) || m < 0) return null;
  return TRAMOS.find(([a, b]) => m >= a && m < b) ?? TRAMOS[TRAMOS.length - 1];
}

/** Probabilidad (0-1) de al menos una crecida de periodo T en n años. */
export function probabilidad(T, n) {
  return 1 - Math.pow(1 - 1 / T, n);
}

/** Valor de píxel del ráster de calados: número en metros o null si no hay dato. */
export function leerCalado(v) {
  if (v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Periodo de retorno (10, 100, 500) de un polígono de la cartografía de inundabilidad. */
export function periodoDePoligono(p) {
  const plan = String(p?.PLAN_HEC_R ?? '').match(/T\s*0*(10|100|500)\b/i);
  if (plan) return Number(plan[1]);
  const cod = String(p?.CODIGO ?? '').match(/0*(10|100|500)$/);
  if (cod) return Number(cod[1]);
  const des = String(p?.DESCRIP ?? '').match(/\b(10|100|500)\s*a/i);
  return des ? Number(des[1]) : null;
}

const limpio = (s) => { const x = String(s ?? '').trim(); return x && x !== 'Null' ? x : ''; };

/**
 * Convierte la respuesta GeoJSON del WMS de URA (GetFeatureInfo en el punto del portal)
 * en un resumen por periodo de retorno.
 */
export function resumirPunto(features) {
  const r = { periodos: {}, estudio: null, cuenca: '', revision: false };
  for (const T of PERIODOS) r.periodos[T] = { zona: false, calado: null, pipi: false };
  for (const f of features ?? []) {
    const p = f.properties ?? {};
    const capa = String(f.layerName ?? '');
    if (capa === 'cp_inundabilidad_CAPV') {
      const T = periodoDePoligono(p);
      const des = limpio(p.DESCRIP);
      if (/revisi/i.test(des)) r.revision = true;
      if (!T) continue;
      r.periodos[T].zona = true;
      if (/^PIPI/i.test(des)) r.periodos[T].pipi = true;
      if (!r.estudio) {
        r.estudio = { anio: limpio(p.FECHA_EST), nombre: limpio(p.DES_INUN) || limpio(p.EST_HIDRA), cuenca: limpio(p.UNIDAD_HID) };
      }
    } else if (capa.startsWith('cp_calado_para_periodo_retorno_')) {
      const T = Number(capa.match(/_(\d+)_anos$/)?.[1]);
      if (r.periodos[T]) r.periodos[T].calado = leerCalado(p['Classify.Pixel Value']);
    } else if (capa === 'has_unidades_hidrologicas') {
      r.cuenca = limpio(p.NOM_UH_OF) || limpio(p.NOM_UH_ES);
    }
  }
  if (!r.cuenca && r.estudio?.cuenca) r.cuenca = r.estudio.cuenca;
  // Un calado con valor también significa que el modelo moja ese punto.
  for (const T of PERIODOS) r.periodos[T].dentro = r.periodos[T].zona || r.periodos[T].calado != null;
  r.peor = PERIODOS.find((T) => r.periodos[T].dentro) ?? null;
  return r;
}

/** Une los calados de varios puntos cercanos: mínimo y máximo por periodo. */
export function rangoCercano(listas) {
  const out = {};
  for (const T of PERIODOS) {
    const v = listas.map((x) => x[T]).filter((x) => x != null);
    out[T] = v.length ? { min: Math.min(...v), max: Math.max(...v) } : null;
  }
  return out;
}

/** Ocho puntos en un círculo de radio r (metros) alrededor de lon, lat. */
export function anillo(lon, lat, r) {
  const pts = [];
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    pts.push([lon + (r * Math.cos(a)) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (r * Math.sin(a)) / 110540]);
  }
  return pts;
}

/** Distancia en km entre dos puntos (fórmula del haversine). */
export function distanciaKm(lon1, lat1, lon2, lat2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/** Estación hidrológica en servicio más cercana (tipos KA y KC del listado de Euskalmet). */
export function estacionCercana(estaciones, lon, lat) {
  let mejor = null;
  for (const e of estaciones ?? []) {
    if (e.Fechabaja || !['KA', 'KC'].includes(e.Tipo)) continue;
    const x = Number(e.LONWGS84);
    const y = Number(e.LATWGS84);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const km = distanciaKm(lon, lat, x, y);
    if (!mejor || km < mejor.km) mejor = { km, codigo: e.Codigo, nombre: e.Nombre, municipio: e.Municipio, url: e.URLamigable };
  }
  return mejor;
}

/** Municipio (provincia + código) al que pertenece un id de calle de NORA. */
export function municipioDeCalle(id) {
  const m = String(id ?? '').match(/^13(\d{2})(\d{3})/);
  return m ? { c: m[1], m: m[2] } : null;
}

export const norm = (s) => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Portales cuyo número coincide con lo escrito («11» encuentra «11» y «11 A», no «111»). */
export function filtrarPortales(portales, num) {
  const q = norm(num).replace(/\s+/g, '');
  if (!q) return portales;
  const nombre = (p) => norm(p.name ?? p.officialName).replace(/\s+/g, '');
  const exactos = portales.filter((p) => nombre(p) === q);
  if (exactos.length) return exactos;
  return portales.filter((p) => { const n = nombre(p); return n.startsWith(q) && !/\d/.test(n.slice(q.length, q.length + 1)); });
}

/** Orden natural de portales: 2, 4, 10, 10 A… */
export function ordenarPortales(portales) {
  const k = (p) => String(p.name ?? p.officialName ?? '');
  return [...portales].sort((a, b) => k(a).localeCompare(k(b), 'es', { numeric: true }));
}
