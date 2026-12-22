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
      { id: "ayuda:entiendo", titulo: "Qué entiendo", descripcion: "Fechas, monedas, cuentas y categorías" },
      { id: "ayuda:app", titulo: "Qué más hace la app", descripcion: "Mails, tickets, servicios, metas…" },
      { id: "ayuda:faq", titulo: "Preguntas frecuentes", descripcion: "Confirmar, seguridad, ingresos…" },
      { id: "ayuda:error", titulo: "Reportar un error", descripcion: "Le llega directo a quien hace la app" },
      { id: "ayuda:sugerencia", titulo: "Mandar una sugerencia", descripcion: "Ideas para mejorar Taros Money" },
    ],
  };
}

const TEXTOS_MENU = {
  "ayuda:gasto":
    `Escribime qué fue y cuánto, como se lo dirías a un amigo ${E.brote}\n\n${EJEMPLOS}\n\n` +
    "Varios juntos: uno por línea en el mismo mensaje. Si me olvido de algo, te pregunto.",
  "ayuda:entiendo":
    "Esto es lo que entiendo:\n\n" +
    "📅 *Fechas:* hoy, ayer, anteayer, «el viernes», «el 15», 15/12, «5 de diciembre». Hora: «a las 22» o «14hs».\n" +
    "💵 *Monedas:* pesos por defecto; «usd 12», «12 dólares», euros, reales.\n" +
    "💳 *Cuentas:* el nombre de tu cuenta, o «efectivo», «mp», «tarjeta».\n" +
    "🏷️ *Categorías:* la adivino (milanesa → Comida, uber → Transporte) o la escribís vos.\n\n" +
    `Y cuanto más confirmás, más aprendo de tus gastos ${E.violeta}`,
  "ayuda:app":
    `Taros Money hace un montón más ${E.mostaza}\n\n` +
    "📬 *Mails:* lee los de tu banco y Mercado Pago y te deja los gastos para revisar.\n" +
    "📸 *Tickets:* sacale foto a un ticket o a tu actividad de Mercado Pago (Nuevo gasto › Ticket).\n" +
    "🔁 *Servicios y subs:* te avisa qué vence y qué se cobra.\n" +
    "🎯 *Metas:* para ahorrar de a poco.\n" +
    "📊 *Reportes:* en qué se te fue la plata este mes.\n" +
    "🔔 *Avisos:* te llegan aunque tengas la app cerrada.\n\n" +
    `Entrá y chusmeá: ${URL_APP}`,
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

const ES_PREGUNTA = /\?\s*$|^\s*¿|^\s*(?:qu[eé]|c[oó]mo|por\s*qu[eé]|d[oó]nde|cu[aá]ndo|cu[aá]l|puedo|se puede|hay|sab[eé]s|ten[eé]s)\b/iu;
const GRACIAS = /^\s*(?:gracias|grax|graciass+|mil gracias|genio|crack|capo|ídolo|idolo|buen[ií]simo|excelente|joya|de diez|10\/10)\s*[!.👍💜🙌]*\s*$/iu;
const CHAU = /^\s*(?:chau|chao|adi[oó]s|nos vemos|hasta luego|bye)\s*[!.👋]*\s*$/iu;
const MENU = /^\s*(?:men[uú]|opciones|ayuda|help|\?+)\s*[!.?]*\s*$/iu;
const QUIERO_ERROR = /(?<!\p{L})(?:error|errores|bug|falla|fall[oó]|no anda|no funciona|se rompi[oó]|reportar|un problema)(?!\p{L})/iu;
const QUIERO_IDEA = /(?<!\p{L})(?:sugerencia|sugerir|sugiero|una idea|tengo una idea|estar[ií]a bueno|mejora|propuesta)(?!\p{L})/iu;

// Mensajes que no son gastos: saludo, gracias, preguntas, reportes.
// Devuelve { mensajes, reporte? } o null si parece un gasto.
export function charlaSuelta(texto, { tieneMonto }) {
  const t = String(texto || "").trim();
  if (!t) return { mensajes: [{ tipo: "texto", texto: saludo() }, menu()] };
  if (MENU.test(t)) return { mensajes: [menu()] };
  if (GRACIAS.test(t)) return { mensajes: [{ tipo: "texto", texto: `¡De nada! ${E.violeta} Cuando gastes algo, mandámelo.` }] };
  if (CHAU.test(t)) return { mensajes: [{ tipo: "texto", texto: `¡Nos vemos! ${E.brote} Acá estoy cuando me necesites.` }] };
  if (tieneMonto) return null;

  if (QUIERO_ERROR.test(t)) return { pedirReporte: "error" };
  if (QUIERO_IDEA.test(t)) return { pedirReporte: "sugerencia" };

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
