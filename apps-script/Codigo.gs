/**
 * Mi biblioteca: conecta la app con esta hoja de cálculo.
 * 1. Ejecuta configurar() una vez y copia la clave del registro.
 * 2. Implementar > Nueva implementación > Aplicación web
 *    (Ejecutar como: yo · Quién tiene acceso: cualquier usuario).
 * Sin la clave, la dirección no devuelve ningún dato.
 */
const COLUMNAS = {
  Libros: ['id','titulo','autor','serie','serie_num','estado','fecha_lectura','veces_leido','valoracion','etiquetas','portada','notas','actualizado','lecturas','reune'],
  Ejemplares: ['id','libro_id','isbn','formato','edicion','editorial','paginas','anio','coleccion','situacion','fecha_entrada','precision_entrada','origen_fecha','via','procedencia','precio','fecha_salida','precision_salida','sin_terminar','notas','actualizado','portada','prestado_a','fecha_prestamo','visto','precio_venta'],
  Control: ['id','inicio','actualizado'],
  Revisiones: ['id','inicio','fin','total','vistos','nuevos','recuperados','corregidos','perdidos','donados','prestados','sin_localizar','notas','actualizado']
};

function configurar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  props.setProperty('HOJA', ss.getId());
  Object.keys(COLUMNAS).forEach(function (n) {
    const h = ss.getSheetByName(n) || ss.insertSheet(n);
    if (h.getLastRow() === 0) h.appendRow(COLUMNAS[n]);
    comprobar_(h, n);
    h.getRange(1, 1, h.getMaxRows(), COLUMNAS[n].length).setNumberFormat('@');
    h.setFrozenRows(1);
  });
  if (!props.getProperty('CLAVE')) nuevaClave();
  else console.log('Clave de la app: ' + props.getProperty('CLAVE'));
}

/** Ejecútala si pierdes el móvil o quieres invalidar la clave anterior. */
function nuevaClave() {
  const c = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
  PropertiesService.getScriptProperties().setProperty('CLAVE', c);
  console.log('Clave de la app: ' + c);
}

function doGet() { return json_({ ok: true, app: 'Mi biblioteca' }); }

function doPost(e) {
  let bloqueo;
  try {
    const p = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    const clave = props.getProperty('CLAVE');
    if (!clave || p.clave !== clave) return json_({ ok: false, error: 'clave' });
    const ss = SpreadsheetApp.openById(props.getProperty('HOJA'));
    bloqueo = LockService.getScriptLock();
    bloqueo.waitLock(20000);
    if (p.accion === 'leer') {
      return json_({ ok: true, libros: leer_(ss, 'Libros'), ejemplares: leer_(ss, 'Ejemplares'), control: leer_(ss, 'Control'), revisiones: leer_(ss, 'Revisiones') });
    }
    if (p.accion === 'guardar') {
      guardar_(ss, 'Libros', p.libros || []);
      guardar_(ss, 'Ejemplares', p.ejemplares || []);
      guardar_(ss, 'Control', p.control || []);
      guardar_(ss, 'Revisiones', p.revisiones || []);
      borrar_(ss, 'Ejemplares', p.borrarEjemplares || []);
      borrar_(ss, 'Libros', p.borrarLibros || []);
      SpreadsheetApp.flush();
      return json_({ ok: true, control: true, revisiones: true });
    }
    return json_({ ok: false, error: 'accion' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    if (bloqueo && bloqueo.hasLock()) bloqueo.releaseLock();
  }
}

// Control y Revisiones se crean solas si la hoja es de una versión anterior.
function hoja_(ss, n) {
  let h = ss.getSheetByName(n);
  if (!h && (n === 'Control' || n === 'Revisiones')) { h = ss.insertSheet(n); h.appendRow(COLUMNAS[n]); }
  return h;
}

function comprobar_(h, n) {
  const t = COLUMNAS[n].length;
  if (h.getMaxColumns() < t) h.insertColumnsAfter(h.getMaxColumns(), t - h.getMaxColumns());
  let cab = h.getRange(1, 1, 1, t).getDisplayValues()[0];
  // A las hojas de una versión anterior les faltan las últimas columnas
  const hay = cab.filter(String).length;
  const min = { Libros: 13, Ejemplares: 21 }[n];
  if (min && hay >= min && hay < t && cab.slice(0, hay).join() === COLUMNAS[n].slice(0, hay).join()) {
    h.getRange(1, hay + 1, 1, t - hay).setValues([COLUMNAS[n].slice(hay)]);
    cab = h.getRange(1, 1, 1, t).getDisplayValues()[0];
  }
  if (cab.join() !== COLUMNAS[n].join()) throw new Error('Las columnas de "' + n + '" no son las esperadas');
}

function leer_(ss, n) {
  const h = hoja_(ss, n);
  comprobar_(h, n);
  if (h.getLastRow() < 2) return [];
  return h.getRange(2, 1, h.getLastRow() - 1, COLUMNAS[n].length).getDisplayValues()
    .filter(function (f) { return f[0]; })
    .map(function (f) {
      const o = {};
      COLUMNAS[n].forEach(function (c, i) {
        // Admite fechas escritas a mano como 25/06/2013
        const d = c.indexOf('fecha_') === 0 && f[i].match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        o[c] = d ? d[3] + '-' + d[2].padStart(2, '0') + '-' + d[1].padStart(2, '0') : f[i];
      });
      return o;
    });
}

function guardar_(ss, n, filas) {
  if (!filas.length) return;
  const h = hoja_(ss, n), cols = COLUMNAS[n];
  comprobar_(h, n);
  const pos = posiciones_(h), nuevas = [];
  filas.forEach(function (o) {
    if (!/^[LEAR][\w-]{1,40}$/.test(o.id)) throw new Error('Identificador no válido');
    const v = cols.map(function (c) { return texto_(o[c]); });
    if (pos[o.id]) h.getRange(pos[o.id], 1, 1, cols.length).setNumberFormat('@').setValues([v]);
    else nuevas.push(v);
  });
  if (nuevas.length) {
    const ini = h.getLastRow() + 1;
    if (h.getMaxRows() < ini + nuevas.length) h.insertRowsAfter(h.getMaxRows(), nuevas.length + 50);
    h.getRange(ini, 1, nuevas.length, cols.length).setNumberFormat('@').setValues(nuevas);
  }
}

function borrar_(ss, n, ids) {
  if (!ids.length) return;
  const h = ss.getSheetByName(n), pos = posiciones_(h);
  ids.map(function (i) { return pos[i]; }).filter(Boolean)
    .sort(function (a, b) { return b - a; })
    .forEach(function (f) { h.deleteRow(f); });
}

function posiciones_(h) {
  const r = {};
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, 1).getDisplayValues()
    .forEach(function (f, i) { if (f[0]) r[f[0]] = i + 2; });
  return r;
}

// El apóstrofo evita que un título que empiece por "=" se interprete como fórmula.
function texto_(v) {
  const s = v == null ? '' : String(v).slice(0, 48000);
  return /^[=+'-]/.test(s) ? "'" + s : s;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
