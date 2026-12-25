// La personalidad del bot: cómo se llama, cómo saluda, el menú de ayuda, las
// preguntas frecuentes y los consejos de la app. Todo el texto "con onda" está
// acá para cambiarlo sin tocar la lógica de la charla.
import { normalizar } from "./wa-texto.mjs";

// El nombre sale de acá: cambiarlo en este lugar alcanza.
export const BOT = "Tarito";

const URL_APP = process.env.URL || "https://tarosmoney.netlify.app";

// Emojis de la paleta de Taros: violeta (principal), mostaza y el brote.
export const E = { violeta: "💜", mostaza: "💛", brote: "🌱", moneda: "🪙", punto: "🟣" };

export const EJEMPLOS = "• café 2500\n• milanesa 8000 el viernes efectivo\n• uber 3.800 ayer a las 22\n• netflix usd 12";

export function saludo() {
  return (
    `¡Hola! Soy *${BOT}* ${E.brote}, el taro de Taros Money ${E.violeta}\n\n` +
    `Mandame un gasto y lo anoto. Por ejemplo:\n${EJEMPLOS}\n\n` +
    "📸 También podés mandarme el comprobante de una transferencia (captura o PDF) o la foto de un ticket.\n\n" +
    "💰 Y si me preguntás «¿cuánto tengo?», te digo la plata que hay en cada cuenta.\n\n" +
    "Si me falta algo te pregunto, y antes de anotarlo te muestro cómo queda."
  );
}

export function textoVinculado() {
  return `¡Listo, quedamos conectados! 🎉\n\n${saludo()}`;
}

// ------------ Menú ------------

export function menu(intro = `¿En qué te doy una mano? ${E.mostaza}`) {
  return {
    tipo: "lista",
    texto: intro,
    boton: "Ver opciones",
    filas: [
      { id: "ayuda:gasto", titulo: "Anotar un gasto", descripcion: "Cómo escribirlo para que lo entienda" },
      { id: "saldos", titulo: "Ver mis saldos", descripcion: "La plata que tenés en cada cuenta" },
      { id: "ayuda:entiendo", titulo: "Qué entiendo", descripcion: "Fechas, monedas, cuentas y categorías" },
      { id: "ayuda:app", titulo: "Qué más hace la app", descripcion: "Mails, tickets, servicios, metas…" },
      { id: "ayuda:taros", titulo: "Los otros Taros", descripcion: "Taros Fits (gimnasio) y Taros Tools" },
      { id: "ayuda:faq", titulo: "Preguntas frecuentes", descripcion: "Confirmar, seguridad, ingresos…" },
      { id: "ayuda:error", titulo: "Reportar un error", descripcion: "Le llega directo a quien hace la app" },
      { id: "ayuda:sugerencia", titulo: "Mandar una sugerencia", descripcion: "Ideas para mejorar Taros Money" },
    ],
  };
}

const TEXTOS_MENU = {
  "ayuda:gasto":
    `Escribime qué fue y cuánto, como se lo dirías a un amigo ${E.brote}\n\n${EJEMPLOS}\n\n` +
    "Varios juntos: uno por línea en el mismo mensaje. Si me olvido de algo, te pregunto.\n\n" +
    "📸 ¿Tenés el comprobante? Mandame la captura o el PDF de la transferencia, o la foto del ticket, y leo el monto, a quién y cuándo. Si querés, escribí abajo de la foto qué fue («alquiler»).",
  "ayuda:entiendo":
    "Esto es lo que entiendo:\n\n" +
    "📅 *Fechas:* hoy, ayer, anteayer, «el viernes», «el 15», 15/12, «5 de diciembre». Hora: «a las 22» o «14hs».\n" +
    "💵 *Monedas:* pesos por defecto; «usd 12», «12 dólares», euros, reales.\n" +
    "💳 *Cuentas:* el nombre de tu cuenta, o «efectivo», «mp», «tarjeta».\n" +
    "🏷️ *Categorías:* la adivino (milanesa → Comida, uber → Transporte) o la escribís vos.\n" +
    "📸 *Comprobantes:* capturas o PDF de transferencias y pagos (Mercado Pago, bancos, billeteras) y fotos de tickets.\n" +
    "💰 *Saldos:* «¿cuánto tengo?», «saldos» o «¿cuánto me queda en mp?».\n\n" +
    `Y cuanto más confirmás, más aprendo de tus gastos ${E.violeta}`,
  "ayuda:app":
    `Taros Money hace un montón más ${E.mostaza}\n\n` +
    "📬 *Mails:* lee los de tu banco y Mercado Pago y te deja los gastos para revisar.\n" +
    "📸 *Tickets:* sacale foto a un ticket o a tu actividad de Mercado Pago (Nuevo gasto › Ticket).\n" +
    "🔁 *Servicios y subs:* te avisa qué vence y qué se cobra.\n" +
    "🎯 *Metas:* para ahorrar de a poco.\n" +
    "📊 *Reportes:* en qué se te fue la plata este mes.\n" +
    "🔔 *Avisos:* te llegan aunque tengas la app cerrada.\n\n" +
    `Entrá y chusmeá: ${URL_APP}\n\n` +
    "¿Sabías que Taros Money tiene hermanas? Escribime «otros Taros» y te cuento 👀",
  "ayuda:taros":
    `¡Somos una familia! ${E.violeta} Además de Taros Money están:\n\n` +
    "🏋️ *Taros Fits:* tus rutinas de gimnasio o de calistenia en casa, con la técnica de cada ejercicio, historial, progreso y cronómetro.\n" +
    "https://tarosfit.netlify.app\n\n" +
    "🧰 *Taros Tools:* herramientas online que siempre necesitás: comprimir imágenes, traducir, generar un QR y más. Sin virus, sin drama.\n" +
    "https://tarotools.is-a.dev\n\n" +
    `Las hace la misma persona que Taros Money. ¡Probalas! ${E.mostaza}`,
};

// ------------ Preguntas frecuentes ------------

const FAQ = [
  {
    titulo: "¿Por qué confirmar?",
    claves: ["confirm", "por que tengo que", "revisar"],
    texto: `Así nada se suma a tus saldos sin que lo veas ${E.violeta} Es un toque: abrí la app, Movimientos › A revisar, y listo.\n${URL_APP}/?ver=revisar`,
  },
  {
    titulo: "¿Puedo anotar ingresos?",
    claves: ["ingreso", "cobre", "sueldo", "me pagaron"],
    texto: "Por ahora anoto solo gastos. Los ingresos cargalos en la app con el botón ＋ (Nuevo › Ingreso).",
  },
  {
    titulo: "¿Mis datos están seguros?",
    claves: ["segur", "privacidad", "datos", "numero", "quien ve"],
    texto: `Tu número no se guarda: uso una huella que no se puede dar vuelta ${E.brote} Los gastos van a tu propia planilla de Google y nadie más los ve.`,
  },
  {
    titulo: "¿Cómo cambio algo?",
    claves: ["cambi", "corregir", "edit", "me equivoque"],
    texto: "Antes de anotarlo, en el resumen tocá «Cambiar algo». Si ya lo anoté, lo corregís en la app al confirmarlo.",
  },
  {
    titulo: "¿Gastos en dólares?",
    claves: ["dolar", "usd", "moneda", "euro", "real"],
    texto: "Sí: poné «usd 12» o «12 dólares». También euros (eur) y reales (brl). Te sugiero una cuenta en esa moneda.",
  },
  {
    titulo: "¿Varios gastos juntos?",
    claves: ["varios", "muchos", "juntos", "lista"],
    texto: "Mandalos en un solo mensaje, uno por línea. Esos los anoto directo, sin preguntarte, y los confirmás en la app.",
  },
  {
    titulo: "¿Cómo dejo de usarlo?",
    claves: ["desvincul", "dejar de", "borrar mi", "salir"],
    texto: "Escribime «desvincular», o hacelo desde la app: Configuración › Gastos › WhatsApp. ¡Te voy a extrañar! 🥲",
  },
];

export function menuFaq() {
  return {
    tipo: "lista",
    texto: `Las dudas más comunes ${E.mostaza} Tocá una:`,
    boton: "Ver preguntas",
    filas: FAQ.map((f, i) => ({ id: `faq:${i}`, titulo: f.titulo })),
  };
}

// Respuesta a un botón del menú o de las preguntas, o null.
export function respuestaMenu(id) {
  if (TEXTOS_MENU[id]) return [{ tipo: "texto", texto: TEXTOS_MENU[id] }];
  if (id === "ayuda:faq") return [menuFaq()];
  const m = /^faq:(\d+)$/.exec(id);
  if (m && FAQ[Number(m[1])]) return [{ tipo: "texto", texto: FAQ[Number(m[1])].texto }];
  return null;
}

// ------------ Charla suelta ------------

// Para entender aunque esté mal escrito: "ola", "holaaa", "eror", "sujerencia".
// Se comparan las palabras sin tildes, sin letras repetidas y sin la h del
// principio, y se aceptan 1 o 2 letras de diferencia según el largo.
function plano(palabra) {
  return normalizar(palabra).replace(/(.)\1+/g, "$1").replace(/^h/, "");
}

function distancia(a, b) {
  const fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1));
      anterior = guardado;
    }
  }
  return fila[b.length];
}

// Palabras comunes que se parecen a una clave pero no quieren decir eso.
const NO_SON = new Set(["mejor", "mejores", "ida", "idem", "terror", "era", "eras"].map(plano));

function parecida(palabra, clave) {
  const a = plano(palabra);
  const b = plano(clave);
  if (a === b) return true;
  if (NO_SON.has(a) && a !== b) return false;
  const margen = b.length >= 9 ? 2 : b.length >= 5 ? 1 : 0;
  return margen > 0 && Math.abs(a.length - b.length) <= margen && distancia(a, b) <= margen;
}

function palabras(texto) {
  return normalizar(texto).split(/[^a-z0-9]+/).filter(Boolean);
}

function dice(texto, claves) {
  return palabras(texto).some((p) => claves.some((c) => parecida(p, c)));
}

const SALUDOS = ["todo", "bien", "va", "hola", "holis", "holi", "buenas", "buen", "dia", "tardes", "noches", "hey", "alo", "que", "tal", "onda", "como", "andas", "estas", "tarito", "bot", "hi", "hello"];
const CLAVES_SALUDO = ["hola", "holis", "holi", "buenas", "hey", "hello", "alo", "onda", "andas", "tal", "bien", "va"];
const CLAVES_GRACIAS = ["gracias", "graciass", "grax", "genio", "crack", "capo", "idolo", "buenisimo", "excelente", "joya", "perfecto", "barbaro"];
const CLAVES_CHAU = ["chau", "chao", "adios", "bye"];
const CLAVES_MENU = ["menu", "ayuda", "ayudame", "opciones", "help"];
const CLAVES_ERROR = ["error", "errores", "falla", "fallo", "bug", "problema", "problemas", "roto", "rompio", "traba", "trabado", "cuelga", "reportar"];
const CLAVES_IDEA = ["sugerencia", "sugerencias", "sugerir", "sugiero", "idea", "ideas", "propuesta", "recomendacion", "agreguen", "estaria"];
const NO_ANDA = /(?<!\p{L})no\s+(?:me\s+)?(?:anda|funciona|carga|deja|abre|aparece|llega)(?!\p{L})/iu;

const ES_PREGUNTA = /\?\s*$|^\s*¿|^\s*(?:qu[eé]|c[oó]mo|por\s*qu[eé]|d[oó]nde|cu[aá]ndo|cu[aá]l|puedo|se puede|hay|sab[eé]s|ten[eé]s)\b/iu;

// Un saludo corto ("ola", "buenas tardes", "hola tarito, todo bien?").
function esSaludo(t) {
  const ps = palabras(t);
  return ps.length > 0 && ps.length <= 5 && ps.some((p) => CLAVES_SALUDO.some((c) => parecida(p, c))) && ps.every((p) => SALUDOS.some((c) => parecida(p, c)) || p.length <= 4);
}

function corta(t, claves) {
  const ps = palabras(t);
  return ps.length > 0 && ps.length <= 3 && ps.some((p) => claves.some((c) => parecida(p, c)));
}

// "otros taros", "qué otras apps hay", "taros fits", "taro tools", "tarofits"…
const OTROS_TAROS =
  /\b(?:otr[oa]s?\s+(?:taros?|apps?|aplicaciones?|proyectos?)|taro[t']?s?\s*(?:fits?|feeds?|tools?)|(?:hay|tenes|tiene)\s+mas\s+(?:taros?|apps?|aplicaciones?)|familia\s+taros?)\b/;

// Mensajes que no son gastos: saludo, gracias, preguntas, reportes.
// Devuelve { mensajes } o { pedirReporte } o null si puede ser un gasto.
export function charlaSuelta(texto, { tieneMonto }) {
  const t = String(texto || "").trim();
  if (!t) return { mensajes: [{ tipo: "texto", texto: saludo() }, menu()] };
  if (/^\s*\?+\s*$/.test(t) || corta(t, CLAVES_MENU) || /^\/(?:ayuda|menu)\b/i.test(t)) return { mensajes: [menu()] };
  // Comandos (escribiendo /) y los atajos que aparecen al abrir el chat.
  if (/^\/gasto\b/i.test(t) || /^\s*(?:quiero\s+)?(?:anotar|cargar)\s+(?:un\s+)?gastos?\s*[.!]*\s*$/iu.test(t)) {
    return { mensajes: [{ tipo: "texto", texto: TEXTOS_MENU["ayuda:gasto"] }] };
  }
  if (/^\/app\b/i.test(t) || /^\s*¿?\s*qu[eé]\s+m[aá]s\s+(?:hace|ten[eé]s|tiene|sab[eé]s)/iu.test(t)) {
    return { mensajes: [{ tipo: "texto", texto: TEXTOS_MENU["ayuda:app"] }] };
  }
  if (/^\/error\b/i.test(t)) return { pedirReporte: "error" };
  if (/^\/idea\b/i.test(t)) return { pedirReporte: "sugerencia" };
  if (/^\/taros\b/i.test(t)) return { mensajes: [{ tipo: "texto", texto: TEXTOS_MENU["ayuda:taros"] }] };
  if (tieneMonto) return null;
  if (OTROS_TAROS.test(normalizar(t))) return { mensajes: [{ tipo: "texto", texto: TEXTOS_MENU["ayuda:taros"] }] };
  if (esSaludo(t)) return { mensajes: [{ tipo: "texto", texto: saludo() }, menu()] };
  if (corta(t, CLAVES_GRACIAS)) return { mensajes: [{ tipo: "texto", texto: `¡De nada! ${E.violeta} Cuando gastes algo, mandámelo.` }] };
  if (corta(t, CLAVES_CHAU)) return { mensajes: [{ tipo: "texto", texto: `¡Nos vemos! ${E.brote} Acá estoy cuando me necesites.` }] };

  const quiereError = NO_ANDA.test(t) || dice(t, CLAVES_ERROR);
  const quiereIdea = dice(t, CLAVES_IDEA);
  // Mensaje corto ("tengo un error", "una sugerencia"): se pide que lo cuente.
  // Largo: ya es el reporte, se pregunta si lo manda así.
  const largo = palabras(t).length > 6;
  if (quiereError && !quiereIdea) return largo ? { dudaReporte: "error" } : { pedirReporte: "error" };
  if (quiereIdea) return largo ? { dudaReporte: "sugerencia" } : { pedirReporte: "sugerencia" };

  if (ES_PREGUNTA.test(t)) {
    const n = normalizar(t);
    const faq = FAQ.find((f) => f.claves.some((c) => n.includes(c)));
    if (faq) return { mensajes: [{ tipo: "texto", texto: faq.texto }] };
    return {
      mensajes: [
        menu(`Mmm, esa no me la sé todavía 🤔 Mirá si está por acá, o tocá «Mandar una sugerencia» y se la paso a quien hace la app ${E.mostaza}`),
      ],
    };
  }
  return null;
}

// ------------ Saldos ------------

// "¿cuánto tengo?", "saldos", "cuánta plata me queda en mp", "/saldo".
// No si habla de lo que gastó ("cuánta plata gasté") o trae un monto.
const PIDE_SALDO =
  /^\/saldos?\b|(?<![a-z])saldos?(?![a-z])|cuant[oa]s?\s+(?:plata|dinero|guita|tengo|me\s+queda|queda|hay)|(?:^|\s)(?:ver\s+)?(?:mis|las)\s+cuentas\s*\??$|plata\s+(?:tengo|me\s+queda|hay)/;

export function pideSaldo(texto, { tieneMonto = false } = {}) {
  const n = normalizar(texto).trim();
  if (!n || tieneMonto) return false;
  if (/gast|pague|anot/.test(n)) return false;
  return PIDE_SALDO.test(n);
}

// Cuando no está claro qué quiso: ¿era un gasto, un error o una idea?
export function preguntaQueEra(texto, sugerido) {
  const intro =
    sugerido === "error"
      ? "¿Querés que le mande esto como error a quien hace la app?"
      : sugerido === "sugerencia"
        ? "¿Querés que le mande esto como idea a quien hace la app?"
        : "No te entendí del todo 🤔 ¿Qué era?";
  return {
    tipo: "botones",
    texto: `${intro}\n\n«${texto.length > 120 ? `${texto.slice(0, 119)}…` : texto}»`,
    botones: [
      { id: "duda:error", titulo: "Es un error" },
      { id: "duda:sugerencia", titulo: "Es una idea" },
      { id: "duda:gasto", titulo: "Era un gasto" },
    ],
  };
}

export function pedidoReporte(tipo) {
  return tipo === "error"
    ? `¡Uh, perdón! 😓 Contame qué pasó en un mensaje: qué estabas haciendo y qué salió mal. Se lo mando directo a quien hace la app.\n\n(Escribí «cancelar» si te arrepentiste.)`
    : `¡Me encanta! ${E.mostaza} Contame tu idea en un mensaje y se la paso a quien hace la app.\n\n(Escribí «cancelar» si te arrepentiste.)`;
}

export function graciasReporte(tipo) {
  return tipo === "error"
    ? `¡Listo, ya le llegó! ${E.violeta} Gracias por avisar: así lo arreglamos rápido.`
    : `¡Listo, ya le llegó tu idea! ${E.violeta} Gracias por ayudar a que Taros Money sea mejor ${E.brote}`;
}
