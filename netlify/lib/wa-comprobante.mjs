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
  // En inglés (tickets de afuera).
  jan: 1, apr: 4, aug: 8, dec: 12,
};

// Cadenas conocidas: en los tickets el logo no siempre se lee, pero el
// nombre aparece en algún lado.
const COMERCIOS = [
  "Carrefour", "Coto", "Jumbo", "Disco", "Vea", "Changomás", "Walmart", "Farmacity", "Simplicity",
  "YPF", "Shell", "Axion", "Puma", "McDonald's", "Burger King", "Mostaza", "Starbucks", "Havanna", "Café Martínez",
  "Grido", "Freddo", "Easy", "Sodimac", "Frávega", "Garbarino", "Musimundo", "Cetrogar", "Rappi", "PedidosYa",
  "Uber", "Cabify", "DiDi", "Netflix", "Spotify", "Disney", "Steam", "Mercado Libre", "Temu", "Shein",
];
// Los nombres comunes ("Vea", "Disco", "Coto", "Easy", "Puma") solo cuentan
// al principio de un renglón, para no confundirlos con palabras.
const CORTOS = new Set(["Vea", "Disco", "Coto", "Easy", "Puma"]);
const PATRON_COMERCIO = COMERCIOS.map((nombre) => {
  // Los nombres largos de una palabra se reconocen aunque el lector corte el final ("carrefo'").
  const plano = normalizar(nombre);
  const base = /^[a-z]{8,}$/.test(plano) ? plano.slice(0, 7) : plano.replace(/[^a-z0-9]+/g, "\\W*");
  return { nombre, patron: CORTOS.has(nombre) ? new RegExp(`^\\W*${base}\\b`) : new RegExp(base) };
});

function comercioConocido(lineas) {
  const planas = lineas.map(normalizar);
  return PATRON_COMERCIO.find((c) => planas.some((l) => c.patron.test(l)))?.nombre || "";
}

// La razón social al pie: "Sizzling Platter de México SA de CV" → "Sizzling Platter de México".
function razonSocial(lineas) {
  for (const l of lineas) {
    const m = l.match(/^(.{4,50}?)\s+(?:s\.?\s?a\.?|s\.?r\.?l\.?|s\.?a\.?s\.?)(?:\s+de\s+c\.?[uv]\.?)?\.?\s*$/i);
    if (!m) continue;
    // "S1zzling" → "Sizzling": un 1 entre letras es una i.
    const n = comoNombre(m[1].replace(/(?<=\p{L}|^)1(?=\p{L})/gu, "i"));
    if (n && n.split(" ").length >= 2) return n;
  }
  return "";
}

// Señales de que es un ticket o factura de un comercio (aunque diga "Pago VISA").
const ES_TICKET = /factura|consumidor\s+final|subtotal|ticket|tique|\bcuit\b|iva\s+responsable|cajero|\bcaja\b|gracias\s+por\s+(?:tu|su)\s+compra|\(\s*21[.,]00\s*%\)/i;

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
  /te\s+(transfiri[oó]|transfirieron|envi[oó]|enviaron|pag[oó]|pagaron|mand[oó]|mandaron)|recibiste|transferencia\s+recibida|tipo\s*:?\s*recibida|dinero\s+recibido|ingres[oó]\s+dinero|cobraste/i;
// Pago de un servicio (luz, celular, etc.), aunque abajo diga "Pagos y Transferencias".
const ES_PAGO_SERVICIO = /comprobante\s+de\s+pago|pago\s+de\s+servicios?|pago\s*mis\s*cuentas|^(?:empresa|ente)\b/im;
const ES_TRANSFERENCIA = /transfer|enviaste|le\s+mandaste|env[ií]o\s+de\s+dinero|cvu|cbu|alias/i;

// Etiquetas que van antes del nombre de quien recibe (en la misma línea o en
// la de abajo). "A" y "De" sueltas solo cuentan solas en la línea o con ":"
// ("a las 18:42" o "de diciembre" no son etiquetas).
const ETIQUETA_DESTINO =
  /^(?:para|a(?=\s*:|\s*$)|destinatario|beneficiario|destino|cuenta\s+destino|titular(?:\s+de\s+la)?(?:\s+cuenta)?\s+destino|nombre(?:\s+del)?\s+(?:destinatario|beneficiario)|enviado\s+a|transferido\s+a|le\s+transferiste\s+a|le\s+enviaste\s+a|env[ií]o\s+de\s+dinero\s+a|enviaste\s+dinero\s+a|comercio|empresa|ente)\b\s*[:.-]?\s*(.*)$/i;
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
  // "Ur Y" y otras letras sueltas que deja el lector no son un nombre.
  if (!/\p{L}{4,}/u.test(limpio) || /^(?:venta|original|duplicado|factura|ticket)$/i.test(limpio)) return "";
  // "JUAN PEREZ" → "Juan Perez"; "Kiosco la Esquina" queda como está.
  const todoMayus = limpio === limpio.toUpperCase();
  const lindo = todoMayus
    ? limpio
        .toLowerCase()
        .replace(/(^|[\s(/-])(\p{L})/gu, (_, sep, l) => sep + l.toUpperCase())
        .replace(/ (De|Del|La|Las|Los|Y|E)(?= )/g, (x) => x.toLowerCase())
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
    for (let j = i + 1; j < Math.min(lineas.length, i + 3); j++) {
      if (ETIQUETA_ORIGEN.test(lineas[j])) break;
      const n = comoNombre(sinIcono(lineas[j]));
      if (!n) continue;
      // Un nombre largo puede seguir en el renglón de abajo ("Silvia Karina Valeriano" / "Rivera").
      const resto = lineas[j + 1] || "";
      const sigue = !ETIQUETA_DESTINO.test(resto) && !ETIQUETA_ORIGEN.test(resto) && resto.split(" ").length <= 2 ? comoNombre(resto) : "";
      return sigue && n.length + sigue.length < 40 ? `${n} ${sigue}` : n;
    }
  }
  return "";
}

// En el detalle de un movimiento (Mercado Pago y otras apps) el nombre va
// arriba del tipo: "Spotify" / "Pago".
const SOLO_TIPO = /^(?:pago|compra|pago\s+con\s+qr|pago\s+de\s+servicios?|suscripci[oó]n|d[eé]bito\s+autom[aá]tico)$/i;
function nombreArribaDelTipo(lineas) {
  for (let i = 1; i < lineas.length; i++) {
    if (!SOLO_TIPO.test(lineas[i].replace(/[^\p{L}\s]/gu, "").trim())) continue;
    const n = comoNombre(sinIcono(lineas[i - 1]));
    if (n) return n;
  }
  return "";
}

// La categoría que ya trae el comprobante ("Categoría" / "Suscripciones").
function categoriaDelComprobante(lineas) {
  const i = lineas.findIndex((l) => /^categor[ií]a\b/i.test(l));
  if (i < 0) return "";
  const enLinea = lineas[i].replace(/^categor[ií]a\s*:?\s*/i, "");
  const t = (enLinea || lineas[i + 1] || "").replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim();
  // Sin las letras sueltas que deja el ícono de al lado ("Suscripciones CC").
  return t.split(" ").filter((p) => p.length > 2 && p !== p.toUpperCase()).slice(0, 3).join(" ");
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
  // "Dinero disponible" (antes y después) solo lo dice Mercado Pago.
  const todo = lineas.join(" ");
  // Lo que solo dice la billetera que emitió el comprobante (texto legal al pie).
  if (/dinero\s+(?:disponible|en\s+cuenta)/i.test(todo)) return enTramo(0, hasta) || "Mercado Pago";
  return enTramo(0, hasta) || (/alau\s+tecnolog|\(ual[aá]\)/i.test(todo) ? "Ualá" : "");
}

const DIA_MS = 864e5;

function fechaValida(a, mes, d, hoy) {
  if (mes < 1 || mes > 12 || d < 1 || d > 31) return "";
  const f = `${a}-${pad(mes)}-${pad(d)}`;
  const comoFecha = new Date(`${f}T12:00:00Z`);
  if (comoFecha.getUTCMonth() !== mes - 1) return "";
  const hoyMs = new Date(`${hoy}T12:00:00Z`).getTime();
  // Ni del futuro (un día de margen) ni de hace más de 10 años.
  if (comoFecha.getTime() > hoyMs + DIA_MS || comoFecha.getTime() < hoyMs - 10 * 366 * DIA_MS) return "";
  return f;
}

// "22 de diciembre de 2026", "22 dic 2026", "22/diciembre/2026", "22/12/2026", "22-12-26".
// Devuelve { fecha, fin } (fin = dónde termina en el texto, para buscar la hora al lado).
function buscarFecha(texto, hoy) {
  const anioHoy = Number(hoy.slice(0, 4));
  const hallada = (fecha, m) => ({ fecha, fin: m.index + m[0].length });
  for (const m of texto.matchAll(/\b(\d{1,2})\s*(?:de\s+|[/.-]\s*)?([a-záé0]{3,10})\.?\s*(?:de\s+|del\s+|[/.-]\s*)?(\d{4})?\b/gi)) {
    // El lector a veces lee la "o" como cero ("14/no0v").
    const palabra = normalizar(m[2]).replace(/0/g, "o").replace(/(.)\1+/g, "$1");
    if (!/^\p{L}+$/u.test(palabra)) continue;
    const mes = MESES[palabra.slice(0, 3)];
    if (!mes) continue;
    // Sin año: el de hoy, o el anterior si quedaría en el futuro (comprobante de diciembre leído en enero).
    let f = fechaValida(m[3] ? Number(m[3]) : anioHoy, mes, Number(m[1]), hoy);
    if (!f && !m[3]) f = fechaValida(anioHoy - 1, mes, Number(m[1]), hoy);
    if (f) return hallada(f, m);
  }
  // En inglés: "Jun 8, 2024".
  for (const m of texto.matchAll(/\b([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/gi)) {
    const mes = MESES[normalizar(m[1]).slice(0, 3)];
    const f = mes ? fechaValida(Number(m[3]), mes, Number(m[2]), hoy) : "";
    if (f) return hallada(f, m);
  }
  for (const m of texto.matchAll(/\b(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(\d{4}|\d{2})\b/g)) {
    const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const f = fechaValida(anio, Number(m[2]), Number(m[1]), hoy);
    if (f) return hallada(f, m);
  }
  for (const m of texto.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const f = fechaValida(Number(m[1]), Number(m[2]), Number(m[3]), hoy);
    if (f) return hallada(f, m);
  }
  const ayer = texto.match(/^\W*ayer\b/im);
  if (ayer) return hallada(fechaHoraAr(new Date(`${hoy}T15:00:00Z`).getTime(), 1).fecha, ayer);
  const deHoy = texto.match(/^\W*hoy\b/im);
  if (deHoy) return hallada(hoy, deHoy);
  return { fecha: "", fin: -1 };
}

// Solo con ":" ("1.000" es plata, no la una).
const HORA = /\b([01]?\d|2[0-3])\s?:\s?([0-5]\d)(?:\s?:\s?[0-5]\d)?\s*(?:hs|h|am|pm)?\b/i;

function comoHora(m) {
  let h = Number(m[1]);
  if (/pm/i.test(m[0]) && h < 12) h += 12;
  if (/am/i.test(m[0]) && h === 12) h = 0;
  return `${pad(h)}:${m[2]}`;
}

// La hora del comprobante: la que va pegada a la fecha. Si no hay, la primera
// que no esté en el primer renglón (en las capturas, ahí va el reloj del celu).
function buscarHora(texto, finFecha) {
  if (finFecha >= 0) {
    const cerca = texto.slice(finFecha, finFecha + 25).match(HORA);
    if (cerca) return comoHora(cerca);
  }
  const sinPrimera = texto.slice(texto.indexOf("\n") + 1);
  const m = sinPrimera.match(HORA);
  return m ? comoHora(m) : "";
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
  // La fecha del ticket es la del renglón "Fecha", no la de "Inicio de
  // actividades" ni un vencimiento.
  const otras = /inicio|activ|\bvto\b|venc/i;
  const renglonFecha = lineas.find((l) => /\bfecha\b/i.test(l) && !otras.test(l) && buscarFecha(l, hoy).fecha) || "";
  const sinOtras = lineas.filter((l) => !otras.test(l)).join("\n");
  const donde = renglonFecha ? `\n${renglonFecha}` : sinOtras;
  const hallada = buscarFecha(donde, hoy);
  let fecha = hallada.fecha;
  let hora = buscarHora(donde, hallada.fin) || (renglonFecha ? buscarHora(sinOtras, -1) : "");

  const ingreso = ES_INGRESO.test(todo);
  const servicio = !/comprobante\s+de\s+transferencia/i.test(todo) && ES_PAGO_SERVICIO.test(todo);
  const transferencia = !servicio && ES_TRANSFERENCIA.test(todo);
  const ticket = ES_TICKET.test(todo);
  let tipo = ingreso ? "ingreso" : transferencia ? "transferencia" : ticket && !servicio ? "ticket" : servicio || /pagaste|pago|qr/i.test(todo) ? "pago" : "ticket";

  let descripcion = "";
  if (tipo === "ticket") {
    // Un ticket de papel: se usa el lector de tickets de la app.
    // El lector confunde "Total" con "Tetal" o "T0tal".
    const t = leerTicket(todo.replace(/\bt[eo0]t[a4][l1]\b/gi, "Total"), new Date(`${hoy}T12:00:00`));
    // En un ticket manda el total (abajo de todo), no el primer precio.
    if (t.monto) monto = t.monto;
    if (!fecha && t.fecha) fecha = fechaValida(...t.fecha.split("-").map(Number), hoy) || "";
    if (!hora) hora = t.hora;
    descripcion = comercioConocido(lineas) || razonSocial(lineas) || comoNombre(t.comercio) || destino;
  } else if (tipo === "transferencia") {
    descripcion = destino ? `Transferencia a ${destino}` : "Transferencia";
  } else {
    descripcion = destino || nombreArribaDelTipo(lineas) || comercioConocido(lineas) || comoNombre(leerTicket(todo).comercio);
  }

  return {
    tipo,
    monto: monto > 0 ? Math.round(monto * 100) / 100 : null,
    moneda,
    descripcion: descripcion.slice(0, 80),
    categoria: categoriaDelComprobante(lineas),
    destino,
    origen,
    fecha,
    hora,
  };
}

// Para los registros de Netlify: qué tipo de comprobante era, de qué banco
// parecía y qué no se encontró. Sin montos, nombres ni nada de la persona,
// así se ve qué formatos fallan sin guardar el comprobante.
export function registroDeLectura(leido) {
  if (!leido || leido.tipo === "vacio") return "no se leyó nada";
  const falto = [];
  if (!(leido.monto > 0)) falto.push("monto");
  if (!leido.fecha) falto.push("fecha");
  if (!leido.hora) falto.push("hora");
  if (leido.tipo === "transferencia" ? !leido.destino : !leido.descripcion) falto.push(leido.tipo === "transferencia" ? "destino" : "comercio");
  if (leido.tipo !== "ingreso" && !leido.origen) falto.push("banco");
  return `${leido.tipo} · ${leido.origen || "banco desconocido"} · ${falto.length ? `faltó: ${falto.join(", ")}` : "completo"}`;
}
