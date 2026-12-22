// Leer lo que la persona escribe en WhatsApp: monto, moneda, fecha, hora,
// categoría y cuenta. Sin IA y sin librerías: reglas simples que se pueden
// probar con node (ver los ejemplos de cada función).

const MAX_TEXTO = 500;
const MAX_MONTO = 1e10;
// Argentina no cambia la hora en verano: siempre UTC-3.
const DESFASE_AR_MS = -3 * 60 * 60 * 1000;
const DIA_MS = 86400000;

// ------------ Ayudantes ------------

// Minúsculas y sin tildes: "Mercado Pago" y "mércado pago" quedan iguales.
export function normalizar(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const VARIANTES = { a: "aáàä", e: "eéèë", i: "iíìï", o: "oóòö", u: "uúùü", n: "nñ" };

// Arma una regex que encuentra la frase con o sin tildes y como palabra
// entera: frase("Educación") encuentra "educacion" pero no "educacionales".
export function frase(texto) {
  const partes = normalizar(texto)
    .split(" ")
    .filter(Boolean)
    .map((palabra) =>
      [...palabra]
        .map((c) => (VARIANTES[c] ? `[${VARIANTES[c]}]` : c.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")))
        .join(""),
    );
  if (partes.length === 0) return null;
  return new RegExp(`(?<![\\p{L}\\d])${partes.join("\\s+")}(?![\\p{L}\\d])`, "iu");
}

function sacar(texto, patron) {
  return texto.replace(patron, " ").replace(/\s+/g, " ").trim();
}

// ------------ Números ------------

const MONEDAS = [
  [/^(?:usd|u\$s|us\$|u\$d|d[oó]lar(?:es)?|verdes?)$/i, "USD"],
  [/^(?:eur|euros?|€)$/i, "EUR"],
  [/^(?:brl|reales?|r\$)$/i, "BRL"],
  [/^(?:clp)$/i, "CLP"],
  [/^(?:ars|pesos?|mangos?)$/i, "ARS"],
];

const NUMERO = /(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(k|mil|lucas?)?(?![\d\p{L}])/giu;

// "2.500" y "2,500" son dos mil quinientos; "2,5" y "2.50" llevan decimales;
// "2.500,50" (o "2,500.50") tiene los dos.
export function leerNumero(texto) {
  const t = String(texto);
  const ultimoPunto = t.lastIndexOf(".");
  const ultimaComa = t.lastIndexOf(",");
  let limpio;
  if (ultimoPunto >= 0 && ultimaComa >= 0) {
    const decimal = ultimoPunto > ultimaComa ? "." : ",";
    const miles = decimal === "." ? "," : ".";
    limpio = t.split(miles).join("").replace(decimal, ".");
  } else if (ultimoPunto >= 0 || ultimaComa >= 0) {
    const sep = ultimoPunto >= 0 ? "." : ",";
    const partes = t.split(sep);
    const miles = partes.length > 2 || partes[partes.length - 1].length === 3;
    limpio = miles ? partes.join("") : partes.join(".");
  } else {
    limpio = t;
  }
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

// Saca el monto y la moneda del texto. El número más grande es el monto
// ("2 cafés 3000", "cuota 3 de 12 45000").
export function leerMonto(texto) {
  let mejor = null;
  for (const m of String(texto).matchAll(NUMERO)) {
    let valor = leerNumero(m[1]);
    if (valor === null) continue;
    if (m[2]) valor *= 1000;
    if (!mejor || valor > mejor.valor) mejor = { valor, inicio: m.index, fin: m.index + m[0].length };
  }
  if (!mejor || !(mejor.valor > 0) || mejor.valor >= MAX_MONTO) return null;

  let moneda = "ARS";
  const resto = `${texto.slice(0, mejor.inicio)} ${texto.slice(mejor.fin)}`
    .replace(/\$/g, " $ ")
    .split(/\s+/)
    .filter((p) => {
      if (!p || p === "$") return false;
      const limpia = p.replace(/[.,;:!?]+$/, "");
      for (const [patron, codigo] of MONEDAS) {
        if (patron.test(limpia)) {
          moneda = codigo;
          return false;
        }
      }
      return true;
    })
    .join(" ");
  return { monto: Math.round(mejor.valor * 100) / 100, moneda, resto };
}

// ------------ Fechas y horas ------------

// Fecha "AAAA-MM-DD" y hora "HH:MM" en Argentina, contando desde ahoraMs.
export function fechaHoraAr(ms, restarDias = 0) {
  const d = new Date(ms + DESFASE_AR_MS - restarDias * DIA_MS);
  const iso = d.toISOString();
  return { fecha: iso.slice(0, 10), hora: iso.slice(11, 16) };
}

function partesHoy(ahoraMs) {
  const d = new Date(ahoraMs + DESFASE_AR_MS);
  return { anio: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate(), semana: d.getUTCDay() };
}

function armarFecha(anio, mes, dia) {
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  if (d.getUTCFullYear() !== anio || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return d.toISOString().slice(0, 10);
}

const DIAS_SEMANA = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const P_RELATIVO = [
  [/(?<!\p{L})(?:antes\s+de\s*ayer|ante\s*ayer|antier)(?!\p{L})/iu, 2],
  [/(?<!\p{L})ayer(?!\p{L})/iu, 1],
  [/(?<!\p{L})hoy(?!\p{L})/iu, 0],
];
const P_SEMANA =
  /(?<!\p{L})(?:(?:el|este)\s+)?(?:pasado\s+)?(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)(?:\s+pasado)?(?!\p{L})/iu;
const P_NUMERICA = /(?<![\d.,])(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?![\d.,])/u;
const P_DE_MES = new RegExp(
  `(?<!\\p{L})(?:el\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join("|")}|setiembre)(?:\\s+(?:de\\s+)?(\\d{4}))?(?!\\p{L})`,
  "iu",
);
// "el 15": un día de este mes (o del anterior, si todavía no llegó).
const P_EL_DIA = /(?<!\p{L})el\s+(\d{1,2})(?![\d.,:]|\s*(?:k|mil|lucas?|hs?|horas?|\$|usd|pesos?)(?!\p{L}))(?!\p{L})/iu;
const P_HORA_A_LAS = /(?<!\p{L})a\s+las?\s+(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs?|horas?)?(?!\p{L})/iu;
const P_HORA_DOS_PUNTOS = /(?<![\d.,])(\d{1,2}):(\d{2})\s*(?:hs?)?(?![\d\p{L}])/iu;
const P_HORA_HS = /(?<![\d.,])(\d{1,2})(?:[.:](\d{2}))?\s*(?:hs|h)(?!\p{L})/iu;

function nombreDia(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`);
  return DIAS_SEMANA[d.getUTCDay()].replace("miercoles", "miércoles").replace("sabado", "sábado");
}

// "vie 19/12", "hoy", "ayer".
export function fechaLinda(fecha, ahoraMs) {
  const hoy = fechaHoraAr(ahoraMs).fecha;
  if (fecha === hoy) return "hoy";
  if (fecha === fechaHoraAr(ahoraMs, 1).fecha) return "ayer";
  const [anio, mes, dia] = fecha.split("-");
  const año = anio === hoy.slice(0, 4) ? "" : `/${anio}`;
  return `${nombreDia(fecha)} ${Number(dia)}/${Number(mes)}${año}`;
}

// Busca una fecha y una hora en el texto. Devuelve lo que encontró y el
// texto sin esas partes. dudosa: la persona dijo "el viernes" o "el 15" y
// conviene confirmar a qué fecha se refiere.
export function leerFechaHora(texto, ahoraMs = Date.now()) {
  let resto = String(texto || "");
  const hoy = partesHoy(ahoraMs);
  const hoyIso = fechaHoraAr(ahoraMs).fecha;
  let fecha = null;
  let dudosa = false;

  // Si cae en el futuro, es del año (o mes) pasado: no se anotan gastos que no pasaron.
  const pasado = (anio, mes, dia, retroceder) => {
    let f = armarFecha(anio, mes, dia);
    if (f && f > hoyIso) f = retroceder();
    return f;
  };

  let m = resto.match(P_NUMERICA);
  if (m) {
    const dia = Number(m[1]);
    const mes = Number(m[2]);
    let anio = m[3] ? Number(m[3]) : hoy.anio;
    if (anio < 100) anio += 2000;
    const f = m[3] ? armarFecha(anio, mes, dia) : pasado(anio, mes, dia, () => armarFecha(anio - 1, mes, dia));
    if (f) {
      fecha = f;
      resto = sacar(resto, P_NUMERICA);
    }
  }
  if (!fecha && (m = resto.match(P_DE_MES))) {
    const dia = Number(m[1]);
    const nombre = normalizar(m[2]) === "setiembre" ? "septiembre" : normalizar(m[2]);
    const mes = MESES.indexOf(nombre) + 1;
    const anio = m[3] ? Number(m[3]) : hoy.anio;
    const f = m[3] ? armarFecha(anio, mes, dia) : pasado(anio, mes, dia, () => armarFecha(anio - 1, mes, dia));
    if (f) {
      fecha = f;
      resto = sacar(resto, P_DE_MES);
    }
  }
  if (!fecha) {
    for (const [patron, dias] of P_RELATIVO) {
      if (patron.test(resto)) {
        fecha = fechaHoraAr(ahoraMs, dias).fecha;
        resto = sacar(resto, patron);
        break;
      }
    }
  }
  if (!fecha && (m = resto.match(P_SEMANA))) {
    const buscado = DIAS_SEMANA.indexOf(normalizar(m[1]));
    // El último que pasó. Si hoy es ese día, es hoy.
    const atras = (hoy.semana - buscado + 7) % 7;
    fecha = fechaHoraAr(ahoraMs, atras).fecha;
    dudosa = true;
    resto = sacar(resto, P_SEMANA);
  }

  // La hora va antes que "el 15" para que "a las 15" no se lea como día.
  let hora = null;
  for (const patron of [P_HORA_A_LAS, P_HORA_DOS_PUNTOS, P_HORA_HS]) {
    m = resto.match(patron);
    if (!m) continue;
    const h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    if (h <= 23 && min <= 59) {
      hora = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
      resto = sacar(resto, patron);
      break;
    }
  }

  if (!fecha && (m = resto.match(P_EL_DIA))) {
    const dia = Number(m[1]);
    if (dia >= 1 && dia <= 31) {
      const f = pasado(hoy.anio, hoy.mes, dia, () =>
        hoy.mes === 1 ? armarFecha(hoy.anio - 1, 12, dia) : armarFecha(hoy.anio, hoy.mes - 1, dia),
      );
      if (f) {
        fecha = f;
        dudosa = true;
        resto = sacar(resto, P_EL_DIA);
      }
    }
  }

  return { fecha, hora, dudosa, resto };
}

// ------------ Categorías y cuentas ------------

// Rubros comunes: palabras que suelen aparecer y cómo se suele llamar la
// categoría. Se elige la categoría de la persona que coincida con el nombre.
const RUBROS = [
  {
    nombres: ["comida", "comidas", "resto", "restaurant", "gastronom", "delivery", "salida", "almuerzo", "bar"],
    palabras: [
      "milanesa", "mila", "milas", "pizza", "pizzas", "empanada", "empanadas", "hamburguesa", "hamburguesas", "burger",
      "sushi", "cafe", "cafecito", "medialuna", "medialunas", "facturas", "almuerzo", "cena", "desayuno", "merienda",
      "helado", "asado", "parrilla", "lomo", "lomito", "choripan", "pancho", "panchos", "rappi", "pedidosya",
      "pedidos ya", "mcdonalds", "mc donalds", "mcdonald", "burger king", "starbucks", "cerveza", "birra", "birras",
      "fernet", "vino", "restaurant", "restaurante", "resto", "comida", "sanguche", "sandwich", "tostado", "tostados",
      "ensalada", "pasta", "pastas", "ravioles", "noquis", "tacos", "shawarma", "kebab", "panaderia", "pan",
      "alfajor", "golosinas", "gaseosa", "coca", "agua mineral", "almorce", "cene", "bar", "cafeteria", "heladeria",
    ],
  },
  {
    nombres: ["super", "supermercado", "almacen", "mercado", "compras del hogar"],
    palabras: [
      "super", "supermercado", "coto", "carrefour", "jumbo", "disco", "vea", "changomas", "chango mas", "chino",
      "verduleria", "verdura", "verduras", "fruta", "frutas", "carniceria", "carne", "pollo", "almacen", "mayorista",
      "makro", "vital", "maxiconsumo", "diarco", "yaguar", "la anonima", "walmart", "fiambreria", "dietetica",
    ],
  },
  {
    nombres: ["transporte", "viaje", "auto", "movilidad", "nafta"],
    palabras: [
      "uber", "cabify", "didi", "taxi", "remis", "colectivo", "bondi", "sube", "subte", "tren", "nafta", "combustible",
      "ypf", "shell", "axion", "peaje", "estacionamiento", "cochera", "parking", "lavadero", "gomeria",
      "mecanico", "service del auto", "vtv", "patente", "pasaje", "pasajes", "micro", "avion", "vuelo",
    ],
  },
  {
    nombres: ["servicio", "servicios", "cuentas", "facturas", "impuesto"],
    palabras: [
      "luz", "gas", "factura de agua", "internet", "wifi", "edenor", "edesur", "metrogas", "naturgy", "aysa", "telefono", "celular",
      "movistar", "fibertel", "telecentro", "flow", "directv", "expensas", "abl", "arba", "monotributo",
      "seguro", "recarga", "carga sube",
    ],
  },
  {
    nombres: ["suscrip", "subs", "streaming", "servicio"],
    palabras: [
      "netflix", "spotify", "disney", "disney plus", "hbo", "youtube premium", "youtube", "prime video",
      "amazon prime", "icloud", "google one", "chatgpt", "claude", "paramount", "star plus", "crunchyroll", "twitch",
      "suscripcion", "patreon", "deezer", "apple music", "apple tv", "xbox game pass", "game pass", "ps plus",
    ],
  },
  {
    nombres: ["salud", "farmacia", "medic"],
    palabras: [
      "farmacia", "farmacity", "remedio", "remedios", "medicamento", "medicamentos", "medico", "doctor", "dentista",
      "odontologo", "psicologo", "psicologa", "terapia", "prepaga", "osde", "swiss medical", "galeno", "analisis",
      "ibuprofeno", "paracetamol", "consulta", "kinesiologo", "oculista", "anteojos", "lentes de contacto",
    ],
  },
  {
    nombres: ["deporte", "gimnasio", "gym", "salud"],
    palabras: ["gym", "gimnasio", "smartfit", "smart fit", "megatlon", "futbol", "cancha", "padel", "natacion", "pileta", "crossfit"],
  },
  {
    nombres: ["entreten", "ocio", "diversion", "salida", "juego"],
    palabras: [
      "cine", "teatro", "recital", "show", "entrada", "entradas", "boliche", "juego", "juegos", "steam", "playstation",
      "ps5", "xbox", "nintendo", "bowling", "karaoke", "museo", "parque", "escape room", "concierto", "festival",
    ],
  },
  {
    nombres: ["ropa", "indumentaria", "vestimenta"],
    palabras: [
      "ropa", "remera", "remeras", "zapatillas", "pantalon", "jean", "jeans", "campera", "buzo", "medias", "zapatos",
      "camisa", "vestido", "pollera", "short", "malla", "gorra", "zara", "nike", "adidas", "puma",
    ],
  },
  {
    nombres: ["hogar", "casa", "alquiler", "limpieza"],
    palabras: [
      "ferreteria", "mueble", "muebles", "limpieza", "lavandina", "detergente", "alquiler", "easy", "sodimac", "pintura",
      "lampara", "foco", "plomero", "electricista", "cerrajero", "colchon", "sabanas", "toallas", "papel higienico",
    ],
  },
  {
    nombres: ["educa", "estudio", "facultad", "curso", "libro"],
    palabras: [
      "curso", "cursos", "libro", "libros", "facultad", "facu", "universidad", "colegio", "escuela", "udemy", "coursera",
      "apunte", "apuntes", "fotocopia", "fotocopias", "libreria", "cuaderno", "utiles", "matricula", "clase", "clases",
    ],
  },
  {
    nombres: ["regalo", "regalos"],
    palabras: ["regalo", "regalos", "cumple", "cumpleanos", "aniversario"],
  },
  {
    nombres: ["mascota", "mascotas", "perro", "gato"],
    palabras: ["veterinaria", "veterinario", "balanceado", "mascota", "perro", "gato", "petshop", "pet shop", "piedritas"],
  },
  {
    nombres: ["compras", "tecnolog", "electron"],
    palabras: [
      "mercadolibre", "mercado libre", "amazon", "aliexpress", "shein", "temu", "compra online", "cargador", "auriculares",
      "celu nuevo", "notebook", "teclado", "mouse", "monitor", "fravega", "garbarino", "musimundo", "cotillon",
    ],
  },
];

// Las palabras de cada rubro ya listas para buscar.
const RUBROS_LISTOS = RUBROS.map((r) => ({ nombres: r.nombres, patrones: r.palabras.map(frase) }));

// Categoría de la persona para lo que dice la descripción, o "".
// "Milanesa" → "Comida" (si tiene una categoría "Comida").
export function adivinarCategoria(descripcion, categorias = [], aprendidos = []) {
  const desc = normalizar(descripcion);
  if (!desc || categorias.length === 0) return "";
  const tiene = (c) => categorias.find((x) => x === c);

  // Lo que eligió antes para ese mismo comercio gana.
  for (const [clave, categoria] of aprendidos) {
    const k = normalizar(clave);
    if (k && (desc === k || desc.startsWith(`${k} `)) && tiene(categoria)) return categoria;
  }

  for (const rubro of RUBROS_LISTOS) {
    if (!rubro.patrones.some((p) => p && p.test(desc))) continue;
    for (const nombre of rubro.nombres) {
      const encontrada = categorias.find((c) => normalizar(c).includes(nombre));
      if (encontrada) return encontrada;
    }
  }
  return "";
}

// Cuenta que se sugiere para el comercio por lo que eligió antes, o "".
export function cuentaAprendida(descripcion, cuentas = [], aprendidos = []) {
  const desc = normalizar(descripcion);
  for (const [clave, , cuenta] of aprendidos) {
    const k = normalizar(clave);
    if (k && cuenta && (desc === k || desc.startsWith(`${k} `)) && cuentas.some((c) => c.n === cuenta)) return cuenta;
  }
  return "";
}

// Formas de decir con qué se pagó y qué nombres de cuenta suelen tener.
const ALIAS_CUENTAS = [
  { patron: /(?<![\p{L}\d])(?:efectivo|efvo|cash|billete|billetes)(?![\p{L}\d])/iu, nombres: ["efectivo", "cash", "billetera"] },
  { patron: /(?<![\p{L}\d])(?:mp|mercado\s*pago|mercadopago)(?![\p{L}\d])/iu, nombres: ["mercado pago", "mercadopago", "mp"] },
  { patron: /(?<![\p{L}\d])(?:tarjeta|cr[eé]dito|visa|master(?:card)?|amex)(?![\p{L}\d])/iu, nombres: ["credito", "tarjeta", "visa", "master", "amex"] },
  { patron: /(?<![\p{L}\d])(?:d[eé]bito)(?![\p{L}\d])/iu, nombres: ["debito", "banco", "caja de ahorro"] },
  { patron: /(?<![\p{L}\d])(?:uala|ual[aá])(?![\p{L}\d])/iu, nombres: ["uala"] },
];

// Busca un nombre de cuenta (o una forma de decirlo, como "mp") en el texto.
// Devuelve { cuenta, resto } o null. cuentas: [{ n: nombre, m: moneda }].
export function buscarCuentaEnTexto(texto, cuentas = []) {
  if (!cuentas.length) return null;
  // Primero el nombre tal cual: "Galicia", "Brubank", "Mercado Pago".
  const porLargo = [...cuentas].sort((a, b) => b.n.length - a.n.length);
  for (const c of porLargo) {
    const p = frase(c.n);
    if (p && p.test(texto)) return { cuenta: c.n, resto: sacar(texto, p) };
  }
  for (const alias of ALIAS_CUENTAS) {
    if (!alias.patron.test(texto)) continue;
    const c = cuentas.find((x) => alias.nombres.some((nombre) => normalizar(x.n).includes(nombre)));
    if (c) return { cuenta: c.n, resto: sacar(texto, alias.patron) };
  }
  return null;
}

// Busca una categoría escrita en el texto ("milanesa 2500 comida").
export function buscarCategoriaEnTexto(texto, categorias = []) {
  const porLargo = [...categorias].sort((a, b) => b.length - a.length);
  for (const c of porLargo) {
    const p = frase(c);
    if (p && p.test(texto)) return { categoria: c, resto: sacar(texto, p) };
  }
  return null;
}

// Para cuando la persona responde solo con una categoría: acepta el nombre
// exacto, el principio ("serv" → "Servicios") o un rubro ("comida" → la suya).
export function elegirCategoria(respuesta, categorias = []) {
  const r = normalizar(respuesta).replace(/^(?:en|la|de)\s+/, "");
  if (!r) return "";
  const exacta = categorias.find((c) => normalizar(c) === r);
  if (exacta) return exacta;
  if (r.length >= 3) {
    const empieza = categorias.filter((c) => normalizar(c).startsWith(r));
    if (empieza.length === 1) return empieza[0];
    const contiene = categorias.filter((c) => normalizar(c).includes(r));
    if (contiene.length === 1) return contiene[0];
  }
  return buscarCategoriaEnTexto(respuesta, categorias)?.categoria || adivinarCategoria(respuesta, categorias);
}

export function elegirCuenta(respuesta, cuentas = []) {
  const r = normalizar(respuesta).replace(/^(?:con|en|de|desde|la|el)\s+/, "");
  if (!r) return "";
  const exacta = cuentas.find((c) => normalizar(c.n) === r);
  if (exacta) return exacta.n;
  if (r.length >= 3) {
    const contiene = cuentas.filter((c) => normalizar(c.n).includes(r));
    if (contiene.length === 1) return contiene[0].n;
  }
  return buscarCuentaEnTexto(respuesta, cuentas)?.cuenta || "";
}

// ------------ Una línea de gasto ------------

const RELLENO_INICIO =
  /^(?:(?:gast[eé]|pagu[eé]|compr[eé]|puse|fueron|son|en|de|del|por|un|una|el|la|los|las|me\s+sali[oó]|sali[oó])\s+)+/iu;
const RELLENO_FIN = /\s+(?:en|de|del|por|con|a|y|pagado|pagu[eé])$/iu;

function limpiarDescripcion(texto) {
  let d = String(texto || "").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) d = d.replace(RELLENO_INICIO, "").replace(RELLENO_FIN, "").trim();
  d = d.replace(/^[\s,.;:\-–—]+|[\s,.;:\-–—]+$/g, "").trim();
  if (!d) return "";
  return (d.charAt(0).toUpperCase() + d.slice(1)).slice(0, 80);
}

export const DESCRIPCION_VACIA = "Gasto por WhatsApp";

// Una línea: "café 2500", "uber 3.800 ayer", "milanesa 2500 el viernes efectivo".
// ctx: { categorias: [nombre], cuentas: [{ n, m }], aprendidos: [[comercio, categoria, cuenta]] }
// Devuelve el gasto (monto null si no lo encontró) o null si no hay nada.
export function leerGasto(linea, ahoraMs = Date.now(), ctx = {}) {
  const { categorias = [], cuentas = [], aprendidos = [] } = ctx;
  let texto = String(linea || "").slice(0, MAX_TEXTO);

  const fh = leerFechaHora(texto, ahoraMs);
  texto = fh.resto;

  const monto = leerMonto(texto);
  if (monto) texto = monto.resto;

  let cuenta = "";
  const enTextoCuenta = buscarCuentaEnTexto(texto, cuentas);
  if (enTextoCuenta) {
    cuenta = enTextoCuenta.cuenta;
    texto = enTextoCuenta.resto;
  }

  let categoria = "";
  const enTextoCat = buscarCategoriaEnTexto(texto, categorias);
  // Si la categoría es lo único que escribió ("comida 2500"), queda también como descripción.
  if (enTextoCat) {
    categoria = enTextoCat.categoria;
    if (limpiarDescripcion(enTextoCat.resto)) texto = enTextoCat.resto;
  }

  const descripcion = limpiarDescripcion(texto);
  if (!monto && !descripcion) return null;

  if (!categoria) categoria = adivinarCategoria(descripcion, categorias, aprendidos);
  if (!cuenta) cuenta = cuentaAprendida(descripcion, cuentas, aprendidos);
  if (!cuenta && cuentas.length === 1) cuenta = cuentas[0].n;

  const hoy = fechaHoraAr(ahoraMs);
  const fecha = fh.fecha || hoy.fecha;
  // Sin hora: si es de hoy, la del mensaje; si es de otro día, el mediodía
  // (la app necesita una hora y es fácil de cambiar).
  const hora = fh.hora || (fecha === hoy.fecha ? hoy.hora : "12:00");

  return {
    monto: monto ? monto.monto : null,
    moneda: monto ? monto.moneda : "ARS",
    descripcion: descripcion || categoria || DESCRIPCION_VACIA,
    fecha,
    hora,
    conHora: !!fh.hora || fecha === hoy.fecha,
    fechaDudosa: fh.dudosa,
    categoria,
    cuenta,
  };
}

const ES_INGRESO = /^\s*(?:cobr[eé]|me pagaron|me (?:entr[oó]|entraron|depositaron|transfirieron)|ingreso|ingres[oó])(?!\p{L})/iu;
const ES_AYUDA = /^\s*(?:ayuda|help|hola|holaa+|buenas|buen d[ií]a|buenas tardes|buenas noches|\?+|men[uú]|c[oó]mo (?:funciona|se usa)|qu[eé] (?:pod[eé]s|sab[eé]s) hacer)\s*[!.?]*\s*$/i;
const ES_DESVINCULAR = /^\s*(?:desvincular|desvinculame|salir|baja)\s*[!.]*\s*$/i;
const CODIGO = /\bTAROS[-\s]?([A-Z0-9]{6})\b/i;
const MAX_LINEAS = 10;

// Qué quiso decir el mensaje entero (sin charla en curso).
export function leerMensaje(texto, ahoraMs = Date.now(), ctx = {}) {
  const t = String(texto || "").slice(0, MAX_TEXTO);
  const codigo = t.match(CODIGO);
  if (codigo) return { tipo: "vincular", codigo: codigo[1].toUpperCase() };
  if (ES_DESVINCULAR.test(t)) return { tipo: "desvincular" };
  if (ES_AYUDA.test(t)) return { tipo: "ayuda" };

  const lineas = t
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, MAX_LINEAS);
  if (lineas.length === 0) return { tipo: "ayuda" };
  if (lineas.every((l) => ES_INGRESO.test(l))) return { tipo: "ingreso" };

  const gastos = [];
  let sinMonto = 0;
  lineas.forEach((l) => {
    if (ES_INGRESO.test(l)) return;
    const g = leerGasto(l, ahoraMs, ctx);
    if (g && g.monto) gastos.push(g);
    else sinMonto++;
  });
  // Una sola línea sin monto: se pregunta cuánto fue.
  if (gastos.length === 0 && lineas.length === 1) {
    const g = leerGasto(lineas[0], ahoraMs, ctx);
    if (g && g.descripcion !== DESCRIPCION_VACIA) return { tipo: "falta_monto", gasto: g };
  }
  if (gastos.length === 0) return { tipo: "sin_monto" };
  return { tipo: "gastos", gastos, sinMonto };
}
