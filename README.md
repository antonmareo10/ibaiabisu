# Ibaiabisu · Prototipoa / Prototipo

**Zure ataria uholde-arriskuko eremuan dago? · ¿Está tu portal en zona inundable?**

Web: **https://ibaiabisu.vercel.app**

Prototipo de la idea Ibaiabisu, presentada al concurso Open Data Euskadi 2026 (modalidad Ideas, categoría «Medio ambiente y Sostenibilidad»).

Escribes una dirección de Euskadi y la página responde con una frase: si ese portal está en zona inundable de 10, 100 o 500 años de periodo de retorno y qué calado alcanzaría el agua en la puerta. Debajo enseña la probabilidad a 10 y 30 años, la unidad hidrológica, la ARPSI cercana y la estación de aforo más próxima. El mapa acompaña al texto, pero el resultado se lee entero sin verlo.

Funciona en euskera y en castellano, en móvil y en ordenador, sin registro, sin claves y sin cookies.

## Datos y servicios

Todo se consulta en directo desde el navegador, en servicios públicos sin clave. No hay ningún dato simulado.

| Qué | Servicio | Uso |
|---|---|---|
| [Cartografía de inundabilidad de la CAPV](https://opendata.euskadi.eus/catalogo/-/cartografia-de-inundabilidad-de-la-capv/) (URA) | WMS `https://www.geo.euskadi.eus/WMS_URA`, capa `cp_inundabilidad_CAPV`, `GetFeatureInfo` en GeoJSON | ¿El portal está en la mancha de 10, 100 o 500 años? |
| [Calado para 10, 100 y 500 años](https://opendata.euskadi.eus/catalogo/-/calado-para-el-periodo-de-retorno-de-10-100-y-500-anos/) (URA, ráster de 1 m) | Mismo WMS, capas `cp_calado_para_periodo_retorno_{10,100,500}_anos` | Calado en el punto del portal |
| [ARPSI](https://opendata.euskadi.eus/catalogo/-/areas-de-riesgo-potencial-significativo-de-inundacion-de-la-capv/) (URA) | Mismo WMS, capa `cp_ARPSIS` | Tramo de riesgo a unos 150 m |
| Unidades hidrológicas (URA) | Mismo WMS, capa `has_unidades_hidrologicas` | Cuenca |
| [API NORA](https://opendata.euskadi.eus/api-nora/?api=nora) | `https://api.euskadi.eus/nora` (calles por territorio y portales de una calle) | De la dirección a las coordenadas del portal |
| Listado de estaciones de Euskalmet | `https://opendata.euskadi.eus/contenidos/ds_meteorologicos/estaciones_meteorologicas/opendata/estaciones.json` | Estación de aforo más cercana (tipos `KA` y `KC`) |
| Ortofoto más actualizada | WMS `https://www.geo.euskadi.eus/WMS_ORTOARGAZKIAK` | Fondo del mapa |
| Municipios | NORA, guardados una vez en `data/udalerriak.json` (20-12-2026) | Lista del formulario |

Los datos de Open Data Euskadi se usan con licencia CC BY 4.0. La ortofoto se cita como «Eusko Jaurlaritza / Gobierno Vasco. geoEuskadi».

## Lo que el prototipo no hace

- **Avisos de Euskalmet y nivel actual de los ríos.** La API de Euskalmet exige registrarse y firmar cada petición con una clave (JWT). El prototipo no usa claves, así que solo enseña qué estación de aforo queda más cerca y enlaza a su ficha oficial.
- Suscripción a avisos, listas para ayuntamientos e instrucciones según el uso del bajo.
- Cálculo previo de todos los portales: aquí cada consulta se hace en el momento.

## Límites de los datos

- Los mapas son modelos y pueden no reflejar obras de defensa recientes.
- La cartografía (polígonos) y el ráster de calados no siempre coinciden en el mismo punto: hay portales dentro de la mancha sin valor de calado. Cuando pasa, la página lo dice. Si el píxel del portal no tiene dato, se miran ocho puntos a 10 m y se indica que el calado es «junto al portal».
- El calado se da en los tramos de la leyenda oficial de URA, no al centímetro.
- La estación más cercana se elige en línea recta: puede no estar en el mismo río.

## Técnica

- HTML, CSS y JavaScript sin frameworks ni compilación. El mapa usa [Leaflet 1.9.4](https://leafletjs.com) (BSD-2-Clause), servido desde `vendor/leaflet`.
- Accesible: WCAG 2.2 AA revisado con axe-core y teclado. El resultado está en texto y en una tabla; el mapa es un complemento.
- Privacidad: el navegador habla directamente con los servicios del Gobierno Vasco. No hay servidor propio, analítica ni cookies.
- Sitio estático en Vercel. `vercel.json` fija la política de seguridad de contenidos: solo se permiten `api.euskadi.eus`, `www.geo.euskadi.eus` y `opendata.euskadi.eus`.

## Pruebas

```
npm test            # cálculos (tramos de calado, probabilidades, lectura del WMS)
npm run test:vivo   # servicios públicos en directo
```

Para verlo en local basta un servidor estático en la carpeta, por ejemplo `python -m http.server`.

## Licencia

Código con licencia MIT. Autor: Antonio González Fernández.
