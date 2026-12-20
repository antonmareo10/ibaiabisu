// Comprueba en vivo los servicios públicos que usa el prototipo (sin clave).
// No se ejecuta con «npm test»: usar «npm run test:vivo».
import test from 'node:test';
import assert from 'node:assert/strict';
import { resumirPunto, estacionCercana } from '../js/kalkulua.js';

const NORA = 'https://api.euskadi.eus/nora';
const WMS = 'https://www.geo.euskadi.eus/WMS_URA';
const json = async (u) => { const r = await fetch(u); assert.equal(r.status, 200, u); return r.json(); };

test('NORA: Martutene pasealekua 11, Donostia, con coordenadas', async () => {
  const calles = await json(`${NORA}/states/16/counties/20/streets?filterBy=Martutene`);
  const c = calles.find((x) => x.locality.municipality.id === '069');
  assert.ok(c);
  const portales = await json(`${NORA}/states/16/counties/20/municipalities/069/localities/${c.locality.id}/streets/${c.id}/portals?summarized=true`);
  const p = portales.find((x) => x.name === '11');
  assert.ok(Math.abs(p.geoLocation.position.GOOGLE.x - -1.9546) < 0.001);
});

test('WMS de URA: el portal del ejemplo está en zona inundable de 10 años', async () => {
  const lon = -1.95464; const lat = 43.30302; const d = 0.00005;
  const capas = 'cp_inundabilidad_CAPV,cp_calado_para_periodo_retorno_10_anos,cp_calado_para_periodo_retorno_100_anos,cp_calado_para_periodo_retorno_500_anos,has_unidades_hidrologicas';
  const p = new URLSearchParams({ SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo', LAYERS: capas, QUERY_LAYERS: capas, STYLES: '', CRS: 'CRS:84', BBOX: [lon - d, lat - d, lon + d, lat + d].join(','), WIDTH: '3', HEIGHT: '3', I: '1', J: '1', INFO_FORMAT: 'application/geo+json', FEATURE_COUNT: '10' });
  const r = resumirPunto((await json(`${WMS}?${p}`)).features);
  assert.equal(r.peor, 10);
  assert.ok(r.periodos[100].calado > 1);
  assert.equal(r.cuenca, 'Urumea');
});

test('Listado de estaciones: hay una de aforo cerca de Martutene', async () => {
  const e = await json('https://opendata.euskadi.eus/contenidos/ds_meteorologicos/estaciones_meteorologicas/opendata/estaciones.json');
  const r = estacionCercana(e, -1.95464, 43.30302);
  assert.ok(r && r.km < 5);
});
