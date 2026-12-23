// Entiende el texto leído de la foto de un comprobante (transferencia, pago
// con QR, ticket) y arma lo que se puede precargar: monto, a quién, cuándo y
// desde qué banco o billetera salió. Es una función pura (no lee la foto ni
// llama a nadie) para poder probarla con node. La lectura de la foto está en
// wa-foto.mjs.
//
// Lo que no se encuentra queda vacío: mejor preguntar que inventar.
import { importesDe, leerTicket } from "../../src/escanear.js";
import { fechaHoraAr, normalizar } from "./wa-texto.mjs";

const pad = (n) => String(n).padStart(2, "0");

const MESES = {
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
};

// Bancos y billeteras que suelen aparecer en los comprobantes. "nombre" es
// cómo se lo busca entre las cuentas de la persona.
const BANCOS = [
  { patron: /mercado\s*pago|mercadopago|dinero\s+(?:disponible|en\s+cuenta)/i, nombre: "Mercado Pago" },
  { patron: /naranja\s*x/i, nombre: "Naranja X" },
  { patron: /\bual[aá]\b/i, nombre: "Ualá" },
  { patron: /brubank/i, nombre: "Brubank" },
  { patron: /galicia/i, nombre: "Galicia" },
  { patron: /santander/i, nombre: "Santander" },
  { patron: /\bbbva\b|franc[eé]s/i, nombre: "BBVA" },
  { patron: /\bmacro\b/i, nombre: "Macro" },
  { patron: /cuenta\s*dni/i, nombre: "Cuenta DNI" },
  { patron: /banco\s*(de\s*la\s*)?naci[oó]n|\bbna\b/i, nombre: "Nación" },
  { patron: /banco\s*(de\s*la\s*)?provincia|\bbapro\b/i, nombre: "Provincia" },
  { patron: /\bciudad\b/i, nombre: "Ciudad" },
  { patron: /\bicbc\b/i, nombre: "ICBC" },
  { patron: /\bhsbc\b/i, nombre: "HSBC" },
  { patron: /credicoop/i, nombre: "Credicoop" },
  { patron: /supervielle/i, nombre: "Supervielle" },
  { patron: /patagonia/i, nombre: "Patagonia" },
  { patron: /hipotecario/i, nombre: "Hipotecario" },
  { patron: /\blemon\b/i, nombre: "Lemon" },
  { patron: /\bbelo\b/i, nombre: "Belo" },
  { patron: /personal\s*pay/i, nombre: "Personal Pay" },
  { patron: /\bprex\b/i, nombre: "Prex" },
  { patron: /openbank/i, nombre: "Openbank" },
  { patron: /cuscatl[aá]n/i, nombre: "Cuscatlán" },
  { patron: /modo\b/i, nombre: "MODO" },
];

// Plata que entró, no que salió: el bot por ahora anota solo gastos.
const ES_INGRESO =
  /te\s+(transfiri[oó]|transfirieron|envi[oó]|enviaron|pag[oó]|pagaron|mand[oó]|mandaron)|recibiste|transferencia\s+recibida|dinero\s+recibido|ingres[oó]\s+dinero|cobraste/i;
const ES_TRANSFERENCIA = /transfer|enviaste|le\s+mandaste|env[ií]o\s+de\s+dinero|cvu|cbu|alias/i;

// Etiquetas que van antes del nombre de quien recibe (en la misma línea o en
// la de abajo). "A" y "De" sueltas solo cuentan solas en la línea o con ":"
// ("a las 18:42" o "de diciembre" no son etiquetas).
const ETIQUETA_DESTINO =
  /^(?:para|a(?=\s*:|\s*$)|destinatario|beneficiario|destino|cuenta\s+destino|titular(?:\s+de\s+la)?(?:\s+cuenta)?\s+destino|nombre(?:\s+del)?\s+(?:destinatario|beneficiario)|enviado\s+a|transferido\s+a|le\s+transferiste\s+a|le\s+enviaste\s+a|comercio)\b\s*[:.-]?\s*(.*)$/i;
const ETIQUETA_ORIGEN = /^(?:de(?=\s*:|\s*$)|desde|origen|cuenta\s+origen|ordenante|remitente|titular(?:\s+de\s+la)?(?:\s+cuenta)?\s+origen|pagador)\b\s*[:.-]?\s*(.*)$/i;
// En la misma oración: "Transferiste $ 15.300 a Juan Pérez", "Pagaste $ 2.000 a Kiosco".
const FRASE_DESTINO = /(?:transferiste|enviaste|le\s+mandaste|pagaste|le\s+pagaste)\b[^\n]*?\s(?:a|para)\s+([^\n$]{3,60})$/im;

// Lo que no es un nombre aunque esté donde suele ir el nombre.
const NO_ES_NOMBRE =
  /\b(cvu|cbu|cuit|cuil|alias|dni|cuenta|caja\s+de\s+ahorro|c\.?a\.?|n[°ºro.]+|operaci[oó]n|transacci[oó]n|referencia|comprobante|motivo|concepto|fecha|hora|importe|monto|total|banco|estado|aprobad|exitos|realizad|compartir|descargar|volver|inicio)\b/i;

const MONTO_ETIQUETA = /\b(importe|monto|total|valor|transferiste|enviaste|pagaste|le\s+mandaste|debitado|a\s+pagar)\b/i;

function lineasDe(texto) {
  return String(texto || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

// Una línea que sirve como nombre de persona o comercio.
function comoNombre(s) {
  const limpio = String(s || "")
    .replace(/[|•·*_>]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:.,-]+|[\s:.,-]+$/g, "")
    .trim();
  if (limpio.length < 3 || limpio.length > 60) return "";
  const letras = (limpio.match(/\p{L}/gu) || []).length;
  if (letras < 3 || letras < limpio.replace(/\s/g, "").length * 0.7) return "";
  if (NO_ES_NOMBRE.test(limpio)) return "";
  if (BANCOS.some((b) => b.patron.test(limpio)) && limpio.split(" ").length <= 3) return "";
  if (/\$|\d{3,}/.test(limpio)) return "";
  // "JUAN PEREZ" → "Juan Perez"; "Kiosco la Esquina" queda como está.
  const todoMayus = limpio === limpio.toUpperCase();
  const lindo = todoMayus
    ? limpio.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_, sep, l) => sep + l.toUpperCase())
    : limpio.charAt(0).toUpperCase() + limpio.slice(1);
  return lindo.slice(0, 40).trim();
}

// Íconos que el lector lee como letras sueltas antes del nombre ("E Juan Pérez", "EG Ana").
const sinIcono = (l) => l.replace(/^(?:[A-Z]{1,2}|[^\p{L}\d]+)\s+(?=\p{Lu}\p{Ll})/u, "");

// Mercado Pago: "Origen y destino" y abajo los dos, primero quien manda.
function destinoDeBloque(lineas) {
  const i = lineas.findIndex((l) => /origen\s+y\s+destino/i.test(l));
  if (i < 0) return "";
  const nombres = [];
  for (const l of lineas.slice(i + 1, i + 14)) {
    const n = comoNombre(sinIcono(l));
    if (n) nombres.push(n);
    if (nombres.length === 2) return nombres[1];
  }
  return "";
}

function buscarDestino(lineas) {
  const enBloque = destinoDeBloque(lineas);
  if (enBloque) return enBloque;
  const texto = lineas.join("\n");
  const frase = texto.match(FRASE_DESTINO);
  if (frase) {
    const n = comoNombre(frase[1]);
    if (n) return n;
  }
  for (let i = 0; i < lineas.length; i++) {
    const m = lineas[i].match(ETIQUETA_DESTINO);
    if (!m) continue;
    const enLinea = comoNombre(m[1]);
    if (enLinea) return enLinea;
    // El nombre suele ir en la línea de abajo (a veces después de una vacía o del banco).
    for (const sig of lineas.slice(i + 1, i + 3)) {
      if (ETIQUETA_ORIGEN.test(sig)) break;
      const n = comoNombre(sinIcono(sig));
      if (n) return n;
    }
  }
  return "";
}

// Banco o billetera de donde salió la plata: el que aparece en la parte de
// "De" / "Origen"; si no hay, el primero que aparezca (suele ser el logo de
// arriba) siempre que no esté solo en la parte de "Para".
function buscarOrigen(lineas) {
  const enTramo = (desde, hasta) => {
    const tramo = lineas.slice(desde, hasta).join(" ");
    return BANCOS.find((b) => b.patron.test(tramo))?.nombre || "";
  };
  const iOrigen = lineas.findIndex((l) => ETIQUETA_ORIGEN.test(l));
  const iDestino = lineas.findIndex((l) => ETIQUETA_DESTINO.test(l));
  if (iOrigen >= 0) {
    const fin = iDestino > iOrigen ? iDestino : iOrigen + 5;
    const b = enTramo(iOrigen, fin);
    if (b) return b;
  }
  const hasta = iDestino >= 0 ? iDestino : Math.min(lineas.length, 4);
  return enTramo(0, hasta);
}

function fechaValida(a, mes, d, hoy) {
  if (mes < 1 || mes > 12 || d < 1 || d > 31) return "";
  const f = `${a}-${pad(mes)}-${pad(d)}`;
  const comoFecha = new Date(`${f}T12:00:00Z`);
  if (comoFecha.getUTCMonth() !== mes - 1) return "";
  const hoyMs = new Date(`${hoy}T12:00:00Z`).getTime();
  // Ni del futuro (un día de margen) ni de hace más de un año.
  if (comoFecha.getTime() > hoyMs + 864e5 || comoFecha.getTime() < hoyMs - 366 * 864e5) return "";
  return f;
}

// "22 de diciembre de 2026", "22 dic 2026", "22/diciembre/2026", "22/12/2026", "22-12-26".
function buscarFecha(texto, hoy) {
  const anioHoy = Number(hoy.slice(0, 4));
  for (const m of texto.matchAll(/\b(\d{1,2})\s*(?:de\s+|[/.-]\s*)?([a-záé]{3,10})\.?\s*(?:de\s+|del\s+|[/.-]\s*)?(\d{4})?\b/gi)) {
    const mes = MESES[normalizar(m[2]).slice(0, 3)];
    if (!mes) continue;
    // Sin año: el de hoy, o el anterior si quedaría en el futuro (comprobante de diciembre leído en enero).
    let f = fechaValida(m[3] ? Number(m[3]) : anioHoy, mes, Number(m[1]), hoy);
    if (!f && !m[3]) f = fechaValida(anioHoy - 1, mes, Number(m[1]), hoy);
    if (f) return f;
  }
  for (const m of texto.matchAll(/\b(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(\d{4}|\d{2})\b/g)) {
    const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const f = fechaValida(anio, Number(m[2]), Number(m[1]), hoy);
    if (f) return f;
  }
  for (const m of texto.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const f = fechaValida(Number(m[1]), Number(m[2]), Number(m[3]), hoy);
    if (f) return f;
  }
  if (/\bayer\b/i.test(texto)) return fechaHoraAr(new Date(`${hoy}T15:00:00Z`).getTime(), 1).fecha;
  if (/\bhoy\b/i.test(texto)) return hoy;
  return "";
}

function buscarHora(texto) {
  const m = texto.match(/\b([01]?\d|2[0-3])\s?[:.]\s?([0-5]\d)(?:\s?[:.]\s?[0-5]\d)?\s*(?:hs|h|am|pm)?\b/i);
  if (!m) return "";
  let h = Number(m[1]);
  if (/pm/i.test(m[0]) && h < 12) h += 12;
  if (/am/i.test(m[0]) && h === 12) h = 0;
  return `${pad(h)}:${m[2]}`;
}

// El monto: el que está junto a "Importe", "Transferiste", etc.; si no, el
// primero con "$" (en las apps va grande arriba); si no, lo que encuentre el
// lector de tickets.
function buscarMonto(lineas) {
  for (let i = 0; i < lineas.length; i++) {
    if (!MONTO_ETIQUETA.test(lineas[i])) continue;
    const aca = importesDe(lineas[i]);
    if (aca.length) return aca[0];
    const pelado = lineas[i].match(/\$\s*(\d{1,3}(?:\.\d{3})+|\d{1,7})(?![\d.,])/);
    if (pelado) return Number(pelado[1].replace(/\./g, ""));
    const abajo = lineas[i + 1] ? importesDe(lineas[i + 1]) : [];
    if (abajo.length && /\$/.test(lineas[i + 1])) return abajo[0];
  }
  for (const l of lineas) {
    if (!/\$/.test(l) || /saldo|comisi[oó]n|costo/i.test(l)) continue;
    const aca = importesDe(l);
    if (aca.length) return aca[0];
    const pelado = l.match(/\$\s*(\d{1,3}(?:\.\d{3})+|\d{1,7})(?![\d.,])/);
    if (pelado) return Number(pelado[1].replace(/\./g, ""));
  }
  return null;
}

// Texto de la foto → { tipo, monto, moneda, descripcion, destino, origen, fecha, hora }.
// tipo: "vacio" (no se leyó nada útil), "ingreso" (plata que entró),
// "transferencia", "pago" o "ticket".
export function leerComprobante(texto, ahoraMs = Date.now()) {
  const lineas = lineasDe(texto);
  const todo = lineas.join("\n");
  const letras = (todo.match(/\p{L}/gu) || []).length;
  const hoy = fechaHoraAr(ahoraMs).fecha;
  if (letras < 6) return { tipo: "vacio" };

  const moneda = /\b(US\$|USD|u\$s|d[oó]lares)\b/i.test(todo) ? "USD" : "ARS";
  let monto = buscarMonto(lineas);
  const destino = buscarDestino(lineas);
  const origen = buscarOrigen(lineas);
  let fecha = buscarFecha(todo, hoy);
  let hora = buscarHora(todo);

  const ingreso = ES_INGRESO.test(todo);
  const transferencia = ES_TRANSFERENCIA.test(todo);
  let tipo = ingreso ? "ingreso" : transferencia ? "transferencia" : /pagaste|pago|qr/i.test(todo) ? "pago" : "ticket";

  let descripcion = "";
  if (tipo === "ticket") {
    // Un ticket de papel: se usa el lector de tickets de la app.
    const t = leerTicket(todo, new Date(`${hoy}T12:00:00`));
    if (monto === null) monto = t.monto;
    if (!fecha && t.fecha) fecha = fechaValida(...t.fecha.split("-").map(Number), hoy) || "";
    if (!hora) hora = t.hora;
    descripcion = t.comercio || destino;
  } else if (tipo === "transferencia") {
    descripcion = destino ? `Transferencia a ${destino}` : "Transferencia";
  } else {
    descripcion = destino;
  }

  return {
    tipo,
    monto: monto > 0 ? Math.round(monto * 100) / 100 : null,
    moneda,
    descripcion: descripcion.slice(0, 80),
    destino,
    origen,
    fecha,
    hora,
  };
}
