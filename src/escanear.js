// Escanear un ticket: de la foto al formulario de gasto. Acá solo está la
// parte que entiende lo leído (sin dependencias, se puede probar sola); la
// lectura de letras está en src/lectorTexto.js y la pantalla en
// components/EscanearTicket.jsx. Nada sale del celu.

// Facturas electrónicas argentinas: el QR es un link a afip.gob.ar (o
// arca.gob.ar) con ?p=<JSON en base64> que trae fecha, importe y moneda
// exactos. Devuelve null si no es ese QR.
export function leerQrFactura(texto) {
  let url;
  try {
    url = new URL(String(texto || "").trim());
  } catch {
    return null;
  }
  if (!/(^|\.)(afip|arca)\.gob\.ar$/.test(url.hostname)) return null;
  const p = url.searchParams.get("p");
  if (!p) return null;
  let datos;
  try {
    const base64 = p.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    datos = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  const monto = Number(datos.importe);
  if (!(monto > 0)) return null;
  const fecha = /^\d{4}-\d{2}-\d{2}/.test(datos.fecha || "") ? datos.fecha.slice(0, 10) : "";
  // "PES" es pesos; "DOL" dólares. Lo demás se deja como venga.
  const moneda = datos.moneda === "DOL" ? "USD" : datos.moneda && datos.moneda !== "PES" ? datos.moneda : "ARS";
  return { monto, fecha, moneda, cuit: datos.cuit ? String(datos.cuit) : "" };
}

// Las letras que el lector suele confundir con números, solo adentro de algo
// que ya parece un número ("1.5O0,00" → "1.500,00").
function arreglarDigitos(s) {
  return s.replace(/[OoQD]/g, "0").replace(/[Il|]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
}

// Un importe con decimales o con separador de miles: "12.345,67",
// "12345,67", "12.345", "$ 1.250", "1,250.00". Evita códigos, CUIT y
// teléfonos (muchos dígitos seguidos sin separador).
const IMPORTE = /\$?\s*(-?[\dOoQDIl|SB]{1,3}(?:[.\s,][\dOoQDIl|SB]{3})*(?:[.,]\s?[\dOoQDIl|SB]{2})|-?[\dOoQDIl|SB]{1,7}[.,]\s?[\dOoQDIl|SB]{2}|\d{1,3}(?:\.\d{3})+|\$\s*\d{1,7})(?![\d.,]*\d)/g;

function aNumero(crudo) {
  let t = arreglarDigitos(crudo).replace(/[$\s]/g, "");
  if (!/\d/.test(t)) return NaN;
  const ultimo = Math.max(t.lastIndexOf(","), t.lastIndexOf("."));
  const decimales = ultimo >= 0 && t.length - ultimo - 1 === 2;
  if (decimales) {
    t = t.slice(0, ultimo).replace(/[.,]/g, "") + "." + t.slice(ultimo + 1);
  } else {
    t = t.replace(/[.,]/g, "");
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function importesDe(linea) {
  const res = [];
  for (const m of linea.matchAll(IMPORTE)) {
    // Una fecha (01.12.26) o una hora no son plata.
    const antes = linea.slice(Math.max(0, m.index - 1), m.index);
    if (/^[\dOoQDIl|SB-]/.test(m[0]) && /[\d/:]/.test(antes)) continue;
    const n = aNumero(m[1]);
    if (n > 0 && n < 100000000) res.push(n);
  }
  return res;
}

// Las líneas que dicen el total, de la más segura a la menos.
const PALABRAS_TOTAL = [
  /total\s*(a\s*pagar|final|\$|:)/i,
  /importe\s*total/i,
  /(^|[^b])total\b/i,
  /\ba\s*pagar\b/i,
  /\bsu\s*pago\b|\bpag(o|aste)\b|\bcobrado\b/i,
];
const NO_ES_TOTAL = /sub\s*-?\s*total|total\s*(de\s*)?(items|art|unid|cant)|iva|descuento|ahorr|vuelto|propina/i;

function buscarTotal(lineas) {
  for (const palabra of PALABRAS_TOTAL) {
    // De abajo hacia arriba: el total va al final y antes puede haber un
    // "Subtotal" o totales parciales.
    for (let i = lineas.length - 1; i >= 0; i--) {
      const l = lineas[i];
      if (!palabra.test(l) || NO_ES_TOTAL.test(l)) continue;
      const aca = importesDe(l);
      if (aca.length) return aca[aca.length - 1];
      // "TOTAL 2700": en la línea del total, un número pelado también vale.
      const pelado = l.match(/(\d{2,7})\s*$/);
      if (pelado) return Number(pelado[1]);
      // A veces el número queda en la línea de abajo.
      const abajo = lineas[i + 1] ? importesDe(lineas[i + 1]) : [];
      if (abajo.length) return abajo[0];
    }
  }
  return null;
}

const pad = (n) => String(n).padStart(2, "0");

// "01/12/2026", "1-12-26", "01.12.2026" o "2026-12-01". Se queda con la
// primera fecha que tenga sentido: ni del futuro ni de hace más de un año.
function buscarFecha(texto, hoy) {
  const candidatas = [];
  for (const m of texto.matchAll(/\b(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(\d{4}|\d{2})\b/g)) {
    const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    candidatas.push([anio, Number(m[2]), Number(m[1])]);
  }
  for (const m of texto.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    candidatas.push([Number(m[1]), Number(m[2]), Number(m[3])]);
  }
  const limite = new Date(hoy);
  limite.setDate(limite.getDate() + 1);
  const haceUnAnio = new Date(hoy);
  haceUnAnio.setFullYear(haceUnAnio.getFullYear() - 1);
  for (const [a, mes, d] of candidatas) {
    if (mes < 1 || mes > 12 || d < 1 || d > 31) continue;
    const f = new Date(a, mes - 1, d);
    if (f.getMonth() !== mes - 1 || f > limite || f < haceUnAnio) continue;
    return `${a}-${pad(mes)}-${pad(d)}`;
  }
  return "";
}

function buscarHora(texto) {
  const m = texto.match(/\b([01]?\d|2[0-3])\s?:\s?([0-5]\d)(?:\s?:\s?[0-5]\d)?\b/);
  return m ? `${pad(Number(m[1]))}:${m[2]}` : "";
}

// Lo que no es el nombre del comercio aunque esté arriba de todo.
const NO_ES_COMERCIO =
  /factura|ticket|tique|original|duplicado|c\.?u\.?i\.?t|cuil|i\.?v\.?a|ingresos\s*brutos|ing\.?\s*br|inicio\s*(de\s*)?act|domicilio|direcc|tel[eé]?f?|www\.|@|responsable|monotributo|consumidor|punto\s*de\s*venta|p\.?\s*v(ta)?\b|n[°ºro.]+\s*\d|comprobante|fecha|hora|caja|cajero|^\W*$/i;

function tituloLindo(s) {
  return s
    .toLowerCase()
    .replace(/(^|[\s(/-])(\p{L})/gu, (_, sep, letra) => sep + letra.toUpperCase())
    .replace(/\b(S\.?a\.?|S\.?r\.?l\.?|S\.?a\.?s\.?)$/i, (x) => x.toUpperCase());
}

function buscarComercio(lineas) {
  // "Razón social: …" o "Nombre de fantasía: …" ganan.
  for (const l of lineas) {
    const m = l.match(/(raz[oó]n\s*social|fantas[ií]a)\s*:?\s*(.+)/i);
    if (m && /\p{L}{3}/u.test(m[2])) return limpiarComercio(m[2]);
  }
  for (const l of lineas.slice(0, 6)) {
    const letras = (l.match(/\p{L}/gu) || []).length;
    if (letras < 3 || letras < l.replace(/\s/g, "").length * 0.6) continue;
    if (NO_ES_COMERCIO.test(l)) continue;
    // Una dirección: "Av. Corrientes 1234".
    if (/^(av|avda|calle|bv|blvd|ruta)\b\.?/i.test(l) || /\d{3,}/.test(l)) continue;
    return limpiarComercio(l);
  }
  return "";
}

function limpiarComercio(s) {
  const limpio = s
    .replace(/[^\p{L}\d&.'\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
  return limpio.length >= 3 ? tituloLindo(limpio) : "";
}

// Texto leído de la foto → lo que se puede precargar. Lo que no se encontró
// queda vacío (o null el monto): mejor nada que un dato inventado.
export function leerTicket(texto, hoy = new Date()) {
  const lineas = String(texto || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return {
    monto: buscarTotal(lineas),
    fecha: buscarFecha(lineas.join("\n"), hoy),
    hora: buscarHora(lineas.join("\n")),
    comercio: buscarComercio(lineas),
  };
}

// 12345.6 → "12345,60"; 1500 → "1500". Así lo lee parseMonto y se ve como
// lo escribiría uno.
export function montoParaFormulario(n) {
  if (!(n > 0)) return "";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ",");
}

// --- Captura de la Actividad de Mercado Pago ---
// Cada fila de la lista queda, leída, más o menos así:
//   "Supermercado Coto - $ 12.345"   (gasto: lleva el menos)
//   "Pago con QR 14:32"
//   "Juan Pérez $ 5.000"             (ingreso: sin el menos, no se toma)
// con títulos de día en el medio: "Hoy", "Ayer", "Viernes 5 de diciembre".

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function fechaIso(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Un título de día → "AAAA-MM-DD", o "" si la línea no es un título.
function tituloDeDia(linea, hoy) {
  const l = linea.toLowerCase().replace(/[^\p{L}\d/ ]/gu, " ").replace(/\s+/g, " ").trim();
  if (l === "hoy") return fechaIso(hoy);
  if (l === "ayer") return fechaIso(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1));
  const m = l.match(/^(?:\p{L}+ )?(\d{1,2}) de (\p{L}+)(?: de (\d{4}))?$/u);
  if (!m) return "";
  // "setiembre" también se usa.
  const mes = MESES.findIndex((x) => x === m[2] || (x === "septiembre" && m[2] === "setiembre"));
  if (mes < 0) return "";
  let anio = m[3] ? Number(m[3]) : hoy.getFullYear();
  // Sin año y en un mes que todavía no llegó: es del año pasado.
  if (!m[3] && (mes > hoy.getMonth() || (mes === hoy.getMonth() && Number(m[1]) > hoy.getDate()))) anio--;
  const f = new Date(anio, mes, Number(m[1]));
  return f.getMonth() === mes ? fechaIso(f) : "";
}

// "- $ 12.345", "-$12.345,50", "– $ 1.23450" (los centavos van chiquitos
// arriba y a veces se pegan). Devuelve { monto, resto } o null.
const MONTO_MP = /([-–—−]?)\s*\$\s*(\d{1,3}(?:[.,]\d{3})*(?:\.\d{5})?|\d+)(?:(?:[,.]|\s)(\d{2}))?(?!\d)/;

function montoMP(linea) {
  const m = linea.match(MONTO_MP);
  if (!m) return null;
  let entero = m[2];
  let centavos = m[3] || "";
  // "1.23450": el último grupo tiene 5 cifras → 3 de miles y 2 de centavos.
  const ultimo = entero.split(/[.,]/).pop();
  if (!centavos && entero.includes(".") && ultimo.length === 5) {
    centavos = ultimo.slice(3);
    entero = entero.slice(0, -2);
  }
  const monto = Number(entero.replace(/[.,]/g, "")) + (centavos ? Number(centavos) / 100 : 0);
  if (!(monto > 0)) return null;
  return { monto, gasto: !!m[1], resto: (linea.slice(0, m.index) + " " + linea.slice(m.index + m[0].length)).trim() };
}

// Lo que no es el nombre: el tipo de operación que va abajo del nombre.
const TIPO_OPERACION =
  /^(pago( con| en|aste)?|transferencia|compra|d[eé]bito|cobro|qr|con dinero|tarjeta|dinero (en cuenta|disponible)|rendimientos|recarga|retiro|ingreso|devoluci[oó]n)\b/i;

function limpiarNombre(s) {
  return s
    .replace(/\b([01]?\d|2[0-3]):[0-5]\d\b/g, " ")
    .replace(/^[^\p{L}\d]+/u, "")
    .replace(/[^\p{L}\d&.'\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/[\s.-]+$/, "")
    .trim()
    .slice(0, 40);
}

// Texto leído de la captura → gastos [{ fecha, hora, monto, descripcion }].
export function leerActividadMP(texto, hoy = new Date()) {
  const lineas = String(texto || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const gastos = [];
  let fecha = "";
  for (let i = 0; i < lineas.length; i++) {
    const titulo = tituloDeDia(lineas[i], hoy);
    if (titulo) {
      fecha = titulo;
      continue;
    }
    const m = montoMP(lineas[i]);
    if (!m) continue;
    // Arriba de la lista: "Dinero disponible $ …", "Ingresaste $ …".
    if (/disponible|saldo|total|ingres|rend/i.test(m.resto)) continue;
    if (!m.gasto) continue;
    let nombre = limpiarNombre(m.resto);
    const abajo = lineas[i + 1] || "";
    // El nombre puede quedar solo en la línea de arriba.
    if (nombre.replace(/[^\p{L}]/gu, "").length < 3 && i > 0 && !montoMP(lineas[i - 1]) && !tituloDeDia(lineas[i - 1], hoy)) {
      nombre = limpiarNombre(lineas[i - 1]);
    }
    // Pago del resumen de una tarjeta: no es un gasto (ver PAGO_DE_TARJETA).
    if (PAGO_DE_TARJETA.test(nombre) || /tarjeta de cr[eé]dito|resumen/i.test(abajo)) continue;
    if (TIPO_OPERACION.test(nombre)) nombre = "";
    const hora = (abajo.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/) || []).slice(1);
    gastos.push({
      fecha: fecha || fechaIso(hoy),
      hora: hora.length ? `${pad(Number(hora[0]))}:${hora[1]}` : "",
      monto: Math.round(m.monto * 100) / 100,
      descripcion: nombre ? tituloLindo(nombre) : "Mercado Pago",
    });
  }
  return gastos;
}

// --- PDF del resumen de cuenta de Mercado Pago ---
// Llega como renglones con su altura en la página ({ texto, y, alto }): la
// descripción larga se parte en dos renglones, uno arriba y otro abajo del
// de la fecha, pegados a él. Cada fila:
//   "04-11-2026  Pago Electrónica FLA  187717769318  $ -199.499,05  $ 50.501,75"
// El primer importe es el movimiento (negativo = salió plata) y el segundo,
// el saldo.

const FILA_RESUMEN = /^(\d{2})-(\d{2})-(\d{4})\b/;
// Un importe: "-199.499,05" (el "$" a veces queda en otro pedazo).
const IMPORTE_RESUMEN = /(-?)\s*(\d{1,3}(?:\.\d{3})*,\d{2})(?!\d)/g;
// Plata que se mueve dentro de Mercado Pago (reservas, fondos): no es un gasto.
const NO_ES_GASTO_MP = /dinero reservado|reserva|ahorro plus|fondo com[uú]n|inversi[oó]n|rescate/i;
// Pagar el resumen de una tarjeta desde Mercado Pago (incluida la tarjeta de
// Mercado Pago) tampoco: los gastos son las compras que hiciste con la
// tarjeta, y se anotan aparte. Contarlo sería anotarlos dos veces.
export const PAGO_DE_TARJETA =
  /tarjeta|\bvisa\b|master\s*card|\bmaster\b|american\s*express|\bamex\b|\bcabal\b|naranja|resumen de cuenta|^\W*pago\s+(de\s+)?mercado\s*pago\W*$/i;

export function esResumenMP(texto) {
  return /resumen de cuenta/i.test(texto) && /mercado\s*(pago|libre)/i.test(texto);
}

function limpiarDescripcionMP(s) {
  const limpio = s
    .replace(/\b\d{9,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(pago(\s+(con\s+qr|en\s+tienda\s+f[ií]sica|de\s+transporte|en))?|transferencia\s+enviada(\s+a)?|d[eé]bito\s+autom[aá]tico(\s+de)?)\s+/i, "")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50);
  return limpio ? tituloLindo(limpio) : "";
}

export function leerResumenMP(renglones) {
  const gastos = [];
  let moneda = "ARS";
  const esFila = (r) => FILA_RESUMEN.test(r.texto.trim());
  for (let i = 0; i < renglones.length; i++) {
    const r = renglones[i];
    const t = r.texto.trim();
    if (/resumen de cuenta en d[oó]lares/i.test(t)) moneda = "USD";
    else if (/resumen de cuenta en pesos/i.test(t)) moneda = "ARS";
    const f = t.match(FILA_RESUMEN);
    if (!f) continue;
    // La fila con los renglones pegados arriba y abajo: ahí puede haber
    // quedado parte de la descripción, o el importe un poco más abajo.
    const cerca = (o) =>
      o && !esFila(o) && Math.abs(o.y - r.y) <= (r.alto || 1) * 1.6 && !/fecha|descripci|operaci|saldo (inicial|final)/i.test(o.texto);
    const bloque = [cerca(renglones[i - 1]) ? renglones[i - 1].texto : "", t.slice(f[0].length), cerca(renglones[i + 1]) ? renglones[i + 1].texto : ""].join("  ");
    // El primero es el movimiento (negativo = salió plata); el segundo, el saldo.
    const importes = [...bloque.matchAll(IMPORTE_RESUMEN)];
    if (!importes.length || importes[0][1] !== "-") continue;
    const monto = Number(importes[0][2].replace(/\./g, "").replace(",", "."));
    if (!(monto > 0)) continue;
    const descripcion = bloque.replace(IMPORTE_RESUMEN, " ").replace(/US\$|\$/g, " ");
    if (NO_ES_GASTO_MP.test(descripcion) || PAGO_DE_TARJETA.test(descripcion.replace(/\b\d{9,}\b/g, " ").replace(/\s+/g, " ").trim())) continue;
    gastos.push({
      fecha: `${f[3]}-${f[2]}-${f[1]}`,
      hora: "",
      monto,
      descripcion: limpiarDescripcionMP(descripcion) || "Mercado Pago",
      moneda: /US\$/.test(bloque) ? "USD" : moneda,
    });
  }
  return gastos;
}
