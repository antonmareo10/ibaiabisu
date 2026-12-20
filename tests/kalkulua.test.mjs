import test from 'node:test';
import assert from 'node:assert/strict';
import {
  tramoCalado, probabilidad, leerCalado, periodoDePoligono, resumirPunto, rangoCercano, anillo,
  distanciaKm, estacionCercana, municipioDeCalle, filtrarPortales, ordenarPortales,
} from '../js/kalkulua.js';

test('tramos de calado de la leyenda oficial', () => {
  assert.deepEqual(tramoCalado(0.1), [0, 0.25]);
  assert.deepEqual(tramoCalado(0.545785), [0.5, 0.75]);
  assert.deepEqual(tramoCalado(1.183524), [1, 1.5]);
  assert.deepEqual(tramoCalado(2.425461), [2, 3]);
  assert.equal(tramoCalado(6.9)[1], Infinity);
  assert.equal(tramoCalado(NaN), null);
});

test('probabilidad acumulada: 26 % en 30 años para T100', () => {
  assert.equal(Math.round(probabilidad(100, 30) * 100), 26);
  assert.equal(Math.round(probabilidad(10, 10) * 100), 65);
  assert.equal(Math.round(probabilidad(10, 30) * 100), 96);
  assert.equal(Math.round(probabilidad(500, 30) * 1000) / 10, 5.8);
});

test('valor de píxel del ráster', () => {
  assert.equal(leerCalado('NoData'), null);
  assert.equal(leerCalado('0.601731'), 0.601731);
  assert.equal(leerCalado(undefined), null);
});

test('periodo de retorno de un polígono', () => {
  assert.equal(periodoDePoligono({ CODIGO: 'Q0500', PLAN_HEC_R: 'T500' }), 500);
  assert.equal(periodoDePoligono({ CODIGO: 'Q0010' }), 10);
  assert.equal(periodoDePoligono({ DESCRIP: 'PIPI: inundabilidad de 100 años de periodo de retorno' }), 100);
  assert.equal(periodoDePoligono({ DESCRIP: 'Zona en revisión' }), null);
});

// Respuesta real del WMS de URA para Martutene pasealekua 11 (Donostia), 20-12-2026, recortada.
const REAL = [
  { layerName: 'cp_inundabilidad_CAPV', properties: { CODIGO: 'Q0500', DESCRIP: 'Inundabilidad de 500 años de periodo de retorno', UNIDAD_HID: 'Urumea', PLAN_HEC_R: 'T500', FECHA_EST: '2013', DES_INUN: 'Estudio hidraulico del ARPSI ES017-GIP-URU-01, Hernani / Astigarraga / Donostia-San Sebastian' } },
  { layerName: 'cp_inundabilidad_CAPV', properties: { CODIGO: 'Q0100', DESCRIP: 'Inundabilidad de 100 años de periodo de retorno', PLAN_HEC_R: 'T100', FECHA_EST: '2013' } },
  { layerName: 'cp_inundabilidad_CAPV', properties: { CODIGO: 'Q0010', DESCRIP: 'Inundabilidad de 10 años de periodo de retorno', PLAN_HEC_R: 'T10', FECHA_EST: '2013' } },
  { layerName: 'cp_calado_para_periodo_retorno_10_anos', properties: { 'Classify.Pixel Value': '0.601731', 'Classify.Class value': '2' } },
  { layerName: 'cp_calado_para_periodo_retorno_100_anos', properties: { 'Classify.Pixel Value': '1.846436' } },
  { layerName: 'cp_calado_para_periodo_retorno_500_anos', properties: { 'Classify.Pixel Value': '2.425461' } },
  { layerName: 'has_unidades_hidrologicas', properties: { NOM_UH_OF: 'Urumea' } },
];

test('resumen de un portal en zona inundable', () => {
  const r = resumirPunto(REAL);
  assert.equal(r.peor, 10);
  assert.equal(r.cuenca, 'Urumea');
  assert.equal(r.estudio.anio, '2013');
  assert.deepEqual([10, 100, 500].map((T) => r.periodos[T].dentro), [true, true, true]);
  assert.deepEqual(tramoCalado(r.periodos[100].calado), [1.5, 2]);
});

test('resumen de un portal fuera de zona', () => {
  const r = resumirPunto([
    { layerName: 'cp_calado_para_periodo_retorno_10_anos', properties: { 'Classify.Pixel Value': 'NoData' } },
    { layerName: 'has_unidades_hidrologicas', properties: { NOM_UH_OF: 'Urumea' } },
  ]);
  assert.equal(r.peor, null);
  assert.equal(r.periodos[500].dentro, false);
});

test('solo en la mancha de 500 años y sin calado', () => {
  const r = resumirPunto([REAL[0], { layerName: 'cp_calado_para_periodo_retorno_500_anos', properties: { 'Classify.Pixel Value': 'NoData' } }]);
  assert.equal(r.peor, 500);
  assert.equal(r.periodos[500].calado, null);
});

test('rango de calados alrededor del portal', () => {
  const r = rangoCercano([{ 10: null, 100: 0.3, 500: 0.4 }, { 10: null, 100: null, 500: 0.1 }]);
  assert.equal(r[10], null);
  assert.deepEqual(r[500], { min: 0.1, max: 0.4 });
});

test('anillo de 10 m', () => {
  const pts = anillo(-1.95464, 43.30302, 10);
  assert.equal(pts.length, 8);
  for (const [x, y] of pts) assert.ok(Math.abs(distanciaKm(-1.95464, 43.30302, x, y) - 0.01) < 0.001);
});

test('estación hidrológica más cercana', () => {
  const e = [
    { Codigo: 'C081', Nombre: 'Martutene', Tipo: 'KA', LATWGS84: '43.297', LONWGS84: '-1.95634', Municipio: 'Donostia / San Sebastián' },
    { Codigo: 'X', Nombre: 'Meteo al lado', Tipo: 'KM', LATWGS84: '43.3030', LONWGS84: '-1.9546' },
    { Codigo: 'Y', Nombre: 'De baja', Tipo: 'KA', Fechabaja: '01/01/2006', LATWGS84: '43.3030', LONWGS84: '-1.9546' },
  ];
  const r = estacionCercana(e, -1.95464, 43.30302);
  assert.equal(r.codigo, 'C081');
  assert.ok(r.km > 0.5 && r.km < 0.9);
});

test('municipio de una calle de NORA y portales', () => {
  assert.deepEqual(municipioDeCalle('132006900000350'), { c: '20', m: '069' });
  const p = [{ name: '11' }, { name: '1' }, { name: '111' }, { name: '11 A' }, { name: '2' }];
  assert.deepEqual(filtrarPortales(p, '11').map((x) => x.name), ['11']);
  assert.deepEqual(filtrarPortales(p, '11a').map((x) => x.name), ['11 A']);
  assert.deepEqual(filtrarPortales([{ name: '11 A' }, { name: '111' }], '11').map((x) => x.name), ['11 A']);
  assert.deepEqual(ordenarPortales(p).map((x) => x.name), ['1', '2', '11', '11 A', '111']);
});
