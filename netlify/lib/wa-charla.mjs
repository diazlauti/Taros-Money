// La charla con el bot: qué contestar a cada mensaje y qué guardar. Es una
// función pura (no llama a nadie) para poder probarla con node.
//
// Si el gasto viene completo, el bot muestra un resumen para confirmar. Si
// falta algo (monto, categoría, cuenta), lo pregunta con botones o una lista.
// Lo que está a medio armar se guarda como "charla" en el Apps Script y vence
// a los 30 minutos.
import {
  DESCRIPCION_VACIA,
  adivinarCategoria,
  buscarCategoriaEnTexto,
  buscarCuentaEnTexto,
  cuentaAprendida,
  elegirCategoria,
  elegirCuenta,
  fechaHoraAr,
  fechaLinda,
  leerFechaHora,
  leerGasto,
  leerMensaje,
  leerMonto,
  normalizar,
} from "./wa-texto.mjs";
import { BOT, E, charlaSuelta, graciasReporte, menu, pedidoReporte, pideSaldo, preguntaQueEra, respuestaMenu, saludo } from "./wa-tarito.mjs";

// Para saber si una descripción "suena a gasto" aunque la persona no tenga
// esa categoría: un nombre de cada rubro.
const RUBROS_TODOS = ["comida", "super", "transporte", "servicios", "suscripciones", "salud", "deporte", "entretenimiento", "ropa", "hogar", "educacion", "regalos", "mascotas", "compras"];

export const VENCE_CHARLA_MS = 30 * 60 * 1000;
const URL_APP = process.env.URL || "https://tarosmoney.netlify.app";
const LINK_REVISAR = `${URL_APP}/?ver=revisar`;
const MAX_FILAS = 10; // WhatsApp deja hasta 10 filas por lista
const MAX_BOTONES = 3;

const SIMBOLOS = { ARS: "$", USD: "US$", EUR: "€", BRL: "R$", CLP: "CLP$" };

export function fmtMonto(monto, moneda = "ARS") {
  const conDecimales = Math.round(monto) !== monto;
  const texto = monto.toLocaleString("es-AR", {
    minimumFractionDigits: conDecimales ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${SIMBOLOS[moneda] || "$"}${texto}`;
}

const NOMBRE_MONEDA = { ARS: "pesos", USD: "dólares", EUR: "euros", BRL: "reales", CLP: "pesos chilenos" };

// Como en la app: -$2.500, -US$12.
function fmtSaldo(monto, moneda = "ARS") {
  return monto < 0 ? `-${fmtMonto(-monto, moneda)}` : fmtMonto(monto, moneda);
}

function hace(ms) {
  const min = Math.round(ms / 60000);
  if (min < 2) return "recién";
  if (min < 60) return `hace ${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.round(horas / 24);
  return dias === 1 ? "hace 1 día" : `hace ${dias} días`;
}

// "¿Cuánto tengo?": los saldos que la app dejó en el Apps Script la última vez
// que se usó. Si nombra una cuenta ("¿cuánto tengo en mp?"), solo esa.
//   saldos: { ts, c: [{ n, s, m }], cola } o null si nunca se copiaron
export function respuestaSaldos(saldos, ahoraMs = Date.now(), pedido = "") {
  const cuentas = Array.isArray(saldos?.c) ? saldos.c.filter((c) => c && typeof c.n === "string" && Number.isFinite(c.s)) : [];
  if (!cuentas.length) {
    return texto(
      `Todavía no tengo tus saldos ${E.mostaza} Abrí la app una vez (${URL_APP}) y después preguntame de nuevo: desde ahí me los paso.`,
    );
  }
  const una = pedido ? buscarCuentaEnTexto(pedido, cuentas) : null;
  const elegidas = una ? cuentas.filter((c) => c.n === una.cuenta) : cuentas;
  const lineas = elegidas.map((c) => `• ${c.n}: *${fmtSaldo(c.s, c.m || "ARS")}*`);

  // Total por moneda, solo si hay más de una cuenta en esa moneda.
  const totales = [];
  if (!una) {
    const porMoneda = new Map();
    for (const c of cuentas) {
      const m = c.m || "ARS";
      const t = porMoneda.get(m) || { suma: 0, cant: 0 };
      porMoneda.set(m, { suma: t.suma + c.s, cant: t.cant + 1 });
    }
    for (const [m, t] of porMoneda) {
      if (t.cant > 1) totales.push(`Total en ${NOMBRE_MONEDA[m] || m}: *${fmtSaldo(Math.round(t.suma * 100) / 100, m)}*`);
    }
  }

  const edad = Number(saldos.ts) > 0 ? ahoraMs - Number(saldos.ts) : null;
  const cuando = edad === null ? "" : ` (actualizado ${hace(Math.max(0, edad))})`;
  const titulo = una ? `💰 Saldo${cuando}:` : `💰 Tus saldos${cuando}:`;
  const partes = [`${titulo}\n\n${lineas.join("\n")}`];
  if (totales.length) partes.push(totales.join("\n"));
  const cola = Number(saldos.cola) || 0;
  if (cola > 0) {
    partes.push(
      `Ojo: ${cola === 1 ? "tenés 1 gasto" : `tenés ${cola} gastos`} de WhatsApp sin confirmar que todavía no ${cola === 1 ? "se restó" : "se restaron"}: ${LINK_REVISAR}`,
    );
  }
  if (edad !== null && edad > 60 * 60 * 1000) partes.push("Si cambiaste algo hace poco, abrí la app y se actualiza solo.");
  return texto(partes.join("\n\n"));
}

export const AYUDA = saludo();

const SI = /^\s*(?:s[ií]+|sip|dale|ok|okey|oka|listo|joya|perfecto|anotalo|anot[aá]|confirmo|confirmar|de una|va|bueno|genial|👍|✅)\s*[!.]*\s*$/iu;
const CANCELAR = /^\s*(?:no|nop|cancelar|cancel[aá]|cancela|olvidalo|olvid[aá]te|dej[aá]|dejalo|borrar|borr[aá]lo|nada)\s*[!.]*\s*$/iu;
const SALTEAR = /^\s*(?:saltear|salte[aá]|siguiente|despu[eé]s|ninguna|ninguno|no s[eé]|sin categor[ií]a|sin cuenta|la elijo despu[eé]s|-)\s*[!.]*\s*$/iu;
const SOLO_AYUDA = /^\s*(?:ayuda|help|men[uú]|\?+|c[oó]mo era)\s*[!.?]*\s*$/iu;

// ------------ Mensajes de salida ------------

const texto = (t) => ({ tipo: "texto", texto: t });
const corto = (t, max) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

function botones(t, lista) {
  return { tipo: "botones", texto: t, botones: lista.slice(0, MAX_BOTONES).map((b) => ({ id: b.id, titulo: corto(b.titulo, 20) })) };
}

function lista(t, boton, filas) {
  return {
    tipo: "lista",
    texto: t,
    boton: corto(boton, 20),
    filas: filas.slice(0, MAX_FILAS).map((f) => ({
      id: f.id,
      titulo: corto(f.titulo, 24),
      ...(f.descripcion ? { descripcion: corto(f.descripcion, 72) } : {}),
    })),
  };
}

function nombreGasto(g) {
  return g.descripcion && g.descripcion !== DESCRIPCION_VACIA ? `*${g.descripcion}*` : "eso";
}

function lineaGasto(g) {
  const monto = g.monto ? fmtMonto(g.monto, g.moneda) : "sin monto";
  return `${g.descripcion} · ${monto}`;
}

// ------------ Preguntas ------------

function preguntaMonto(g) {
  return texto(`¿Cuánto gastaste en ${nombreGasto(g)}? Escribí el número, por ejemplo 2500.`);
}

function preguntaCategoria(g, ctx) {
  const cats = ctx.categorias;
  const entran = cats.slice(0, MAX_FILAS - 1);
  const extra = cats.length > entran.length ? "\n\nSi no está en la lista, escribila." : "";
  const filas = entran.map((c, i) => ({ id: `cat:${i}`, titulo: c }));
  filas.push({ id: "cat:-", titulo: "Sin categoría", descripcion: "La elegís después en la app" });
  return lista(`¿En qué categoría va ${nombreGasto(g)} (${fmtMonto(g.monto, g.moneda)})?${extra}`, "Ver categorías", filas);
}

function preguntaCuenta(g, ctx) {
  // Primero las cuentas en la moneda del gasto.
  const orden = ctx.cuentas
    .map((c, i) => ({ ...c, i }))
    .sort((a, b) => Number((b.m || "ARS") === g.moneda) - Number((a.m || "ARS") === g.moneda));
  const pregunta = `¿Con qué pagaste ${nombreGasto(g)}?`;
  if (orden.length <= MAX_BOTONES) {
    return botones(
      `${pregunta}\n\n(O escribí «saltear» y la elegís en la app.)`,
      orden.map((c) => ({ id: `cta:${c.i}`, titulo: c.n })),
    );
  }
  const filas = orden.slice(0, MAX_FILAS - 1).map((c) => ({ id: `cta:${c.i}`, titulo: c.n, descripcion: c.m && c.m !== "ARS" ? c.m : "" }));
  filas.push({ id: "cta:-", titulo: "La elijo después", descripcion: "En la app, al confirmarlo" });
  const extra = ctx.cuentas.length > MAX_FILAS - 1 ? "\n\nSi no está en la lista, escribila." : "";
  return lista(`${pregunta}${extra}`, "Ver cuentas", filas);
}

function preguntaFecha() {
  return texto("¿Qué día fue? Escribí «hoy», «ayer», «el viernes» o «15/12». Si querés, sumá la hora: «ayer a las 21».");
}

function resumen(g, ahoraMs, ctx, intro = `¿Lo anoto así? ${E.brote}`) {
  const cuando = `${fechaLinda(g.fecha, ahoraMs)}${g.conHora ? ` · ${g.hora}` : " (sin hora, queda a las 12:00)"}`;
  const lineas = [`*${g.descripcion}* · ${fmtMonto(g.monto, g.moneda)}`];
  if (ctx.categorias.length) lineas.push(`🏷️ ${g.categoria || "Sin categoría"}`);
  if (ctx.cuentas.length) lineas.push(`💳 ${g.cuenta || "La elegís en la app"}`);
  lineas.push(`📅 ${cuando}`);
  const ojo = g.fechaDudosa ? `\n\nTomé la fecha como ${fechaLinda(g.fecha, ahoraMs)}. Si no es, tocá «Cambiar algo».` : "";
  return botones(`${intro}\n\n${lineas.join("\n")}${ojo}`, [
    { id: "ok", titulo: "Anotar ✓" },
    { id: "cambiar", titulo: "Cambiar algo" },
    { id: "cancelar", titulo: "Cancelar" },
  ]);
}

function menuCambiar(ctx) {
  const filas = [
    { id: "cambiar:monto", titulo: "Monto" },
    { id: "cambiar:desc", titulo: "Descripción" },
  ];
  if (ctx.categorias.length) filas.push({ id: "cambiar:cat", titulo: "Categoría" });
  if (ctx.cuentas.length > 1) filas.push({ id: "cambiar:cta", titulo: "Cuenta" });
  filas.push({ id: "cambiar:fecha", titulo: "Fecha y hora" });
  return lista("¿Qué querés cambiar?", "Elegir", filas);
}

// ------------ Pasos ------------

// Lo próximo que falta, o el resumen si ya está todo.
function siguiente(charla, ahoraMs, ctx, antes = []) {
  const g = charla.g;
  let paso;
  let mensaje;
  if (!(g.monto > 0)) {
    paso = "monto";
    mensaje = preguntaMonto(g);
  } else if (!g.categoria && !charla.yaCat && ctx.categorias.length) {
    paso = "categoria";
    mensaje = preguntaCategoria(g, ctx);
  } else if (!g.cuenta && !charla.yaCta && ctx.cuentas.length > 1) {
    paso = "cuenta";
    mensaje = preguntaCuenta(g, ctx);
  } else {
    paso = "confirmar";
    mensaje = resumen(g, ahoraMs, ctx, g.deFoto ? `Esto leí del comprobante ${E.brote} ¿Lo anoto así?` : undefined);
  }
  return { mensajes: [...antes, mensaje], charla: { ...charla, paso, vence: ahoraMs + VENCE_CHARLA_MS } };
}

function gastoFinal(g) {
  return {
    monto: g.monto,
    moneda: g.moneda,
    descripcion: g.descripcion,
    fecha: g.fecha,
    hora: g.hora,
    categoria: g.categoria || "",
    cuenta: g.cuenta || "",
  };
}

function guardar(charla) {
  const g = charla.g;
  return {
    mensajes: [texto(`¡Anotado! ${E.violeta} ${lineaGasto(g)}\n\nConfirmalo en la app con un toque: ${LINK_REVISAR}`)],
    charla: null,
    guardar: { id: charla.id, gastos: [gastoFinal(g)] },
  };
}

function cancelar() {
  return { mensajes: [texto(`Listo, no lo anoto ${E.mostaza}`)], charla: null };
}

function nuevaCharla(g, id) {
  return { g, id, paso: "", yaCat: false, yaCta: false };
}

// La persona mandó otro gasto sin terminar el anterior: el anterior se
// guarda como estaba (así no se pierde) y se arranca con el nuevo.
function guardarYEmpezar(charla, nuevo, idMsg, ahoraMs, ctx) {
  const anterior = charla.g;
  // Si lo volvió a mandar igual, es el mismo gasto: no se guarda dos veces.
  const repetido = anterior.monto === nuevo.monto && normalizar(anterior.descripcion) === normalizar(nuevo.descripcion);
  if (!(anterior.monto > 0) || repetido) {
    return siguiente(nuevaCharla(nuevo, idMsg), ahoraMs, ctx);
  }
  const sigue = siguiente(nuevaCharla(nuevo, idMsg), ahoraMs, ctx, [
    texto(`Guardé el anterior así como estaba (${lineaGasto(anterior)}) y sigo con este.`),
  ]);
  return { ...sigue, guardar: { id: charla.id, gastos: [gastoFinal(anterior)] } };
}

function actualizarFecha(g, fh, ahoraMs) {
  const hoy = fechaHoraAr(ahoraMs);
  const fecha = fh.fecha || g.fecha;
  let hora = g.hora;
  let conHora = g.conHora;
  if (fh.hora) {
    hora = fh.hora;
    conHora = true;
  } else if (fh.fecha && fh.fecha !== g.fecha) {
    // Cambió el día y no dijo la hora.
    hora = fecha === hoy.fecha ? hoy.hora : "12:00";
    conHora = fecha === hoy.fecha;
  }
  return { ...g, fecha, hora, conHora, fechaDudosa: false };
}

// Un gasto nuevo y completo en el texto ("café 2500"), o null.
function gastoNuevo(t, ahoraMs, ctx) {
  const g = leerGasto(t, ahoraMs, ctx);
  return g && g.monto > 0 && g.descripcion !== DESCRIPCION_VACIA ? g : null;
}

function porTexto(t, charla, idMsg, ahoraMs, ctx) {
  const g = charla.g;

  if (charla.paso === "monto") {
    const fh = leerFechaHora(t, ahoraMs);
    const m = leerMonto(fh.resto);
    // Algo largo y sin número es otra cosa: se lee como un mensaje nuevo.
    if (!m && t.split(/\s+/).length > 3) return { charla: null, ...sinCharla(t, idMsg, ahoraMs, ctx, true) };
    if (!m) return { mensajes: [texto("No entendí cuánto fue. Escribí solo el número, por ejemplo 2500 (o «cancelar»).")] };
    const conFecha = fh.fecha || fh.hora ? actualizarFecha(g, fh, ahoraMs) : g;
    return siguiente({ ...charla, g: { ...conFecha, monto: m.monto, moneda: m.moneda !== "ARS" ? m.moneda : g.moneda } }, ahoraMs, ctx);
  }

  if (charla.paso === "categoria") {
    if (SALTEAR.test(t)) return siguiente({ ...charla, yaCat: true }, ahoraMs, ctx);
    const c = elegirCategoria(t, ctx.categorias);
    if (c) return siguiente({ ...charla, g: { ...g, categoria: c }, yaCat: true }, ahoraMs, ctx);
    const nuevo = gastoNuevo(t, ahoraMs, ctx);
    if (nuevo) return guardarYEmpezar(charla, nuevo, idMsg, ahoraMs, ctx);
    return {
      mensajes: [texto(`No encontré «${corto(t, 30)}» en tus categorías. Elegí una de la lista o escribí «saltear».`), preguntaCategoria(g, ctx)],
    };
  }

  if (charla.paso === "cuenta") {
    if (SALTEAR.test(t)) return siguiente({ ...charla, yaCta: true }, ahoraMs, ctx);
    const c = elegirCuenta(t, ctx.cuentas);
    if (c) return siguiente({ ...charla, g: { ...g, cuenta: c }, yaCta: true }, ahoraMs, ctx);
    const nuevo = gastoNuevo(t, ahoraMs, ctx);
    if (nuevo) return guardarYEmpezar(charla, nuevo, idMsg, ahoraMs, ctx);
    return {
      mensajes: [texto(`No encontré «${corto(t, 30)}» en tus cuentas. Elegí una o escribí «saltear».`), preguntaCuenta(g, ctx)],
    };
  }

  if (charla.paso === "fecha") {
    const fh = leerFechaHora(t, ahoraMs);
    if (!fh.fecha && !fh.hora) return { mensajes: [texto("No entendí la fecha. Probá con «ayer», «el viernes», «15/12» o «hoy a las 14».")] };
    return siguiente({ ...charla, g: actualizarFecha(g, fh, ahoraMs) }, ahoraMs, ctx);
  }

  if (charla.paso === "descripcion") {
    const d = t.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!d) return { mensajes: [texto("Escribí qué fue, por ejemplo «almuerzo con amigos».")] };
    return siguiente({ ...charla, g: { ...g, descripcion: d.charAt(0).toUpperCase() + d.slice(1) } }, ahoraMs, ctx);
  }

  // Paso "confirmar": sí, o un cambio escrito ("el jueves", "efectivo", "3000").
  if (SI.test(t)) return guardar(charla);

  const fh = leerFechaHora(t, ahoraMs);
  if ((fh.fecha || fh.hora) && !normalizar(fh.resto)) {
    return siguiente({ ...charla, g: actualizarFecha(g, fh, ahoraMs) }, ahoraMs, ctx);
  }
  const soloNumero = /^\s*\$?\s*[\d.,]+\s*(?:k|mil|lucas?)?\s*$/iu.test(t) ? leerMonto(t) : null;
  if (soloNumero) return siguiente({ ...charla, g: { ...g, monto: soloNumero.monto } }, ahoraMs, ctx);
  const cuenta = buscarCuentaEnTexto(t, ctx.cuentas);
  if (cuenta && !normalizar(cuenta.resto).replace(/^(?:con|en|de|desde)$/, "")) {
    return siguiente({ ...charla, g: { ...g, cuenta: cuenta.cuenta } }, ahoraMs, ctx);
  }
  const cat = buscarCategoriaEnTexto(t, ctx.categorias);
  if (cat && !normalizar(cat.resto).replace(/^(?:en|a|la)$/, "")) {
    return siguiente({ ...charla, g: { ...g, categoria: cat.categoria } }, ahoraMs, ctx);
  }
  const nuevo = gastoNuevo(t, ahoraMs, ctx);
  if (nuevo) return guardarYEmpezar(charla, nuevo, idMsg, ahoraMs, ctx);
  return { mensajes: [texto("No te entendí. Tocá un botón, o respondé «sí» para anotarlo o «no» para cancelar."), resumen(g, ahoraMs, ctx, "Así está:")] };
}

function empezarReporte(tipo, ahoraMs) {
  return { mensajes: [texto(pedidoReporte(tipo))], charla: { paso: "reporte", tipo, vence: ahoraMs + VENCE_CHARLA_MS } };
}

function porBoton(id, charla, ahoraMs, ctx) {
  // "¿Qué era?": lo que escribió se manda como error o idea, o se sigue como gasto.
  if (id === "duda:error" || id === "duda:sugerencia") {
    const tipo = id === "duda:error" ? "error" : "sugerencia";
    if (charla?.paso === "duda" && charla.texto) {
      return { mensajes: [texto(graciasReporte(tipo))], charla: null, reporte: { tipo, mensaje: charla.texto } };
    }
    return empezarReporte(tipo, ahoraMs);
  }
  if (id === "duda:gasto") {
    if (charla?.paso === "duda" && charla.g) {
      const g = { ...charla.g, monto: null };
      return siguiente({ ...nuevaCharla(g, charla.id), g }, ahoraMs, ctx);
    }
    return { mensajes: [texto(`¡Dale! Mandámelo con el monto, por ejemplo «café 2500» ${E.brote}`)], charla: null };
  }
  if (id === "ayuda:error") return empezarReporte("error", ahoraMs);
  if (id === "ayuda:sugerencia") return empezarReporte("sugerencia", ahoraMs);
  if (id === "saldos") {
    const resp = respuestaSaldos(ctx.saldos, ahoraMs);
    if (!charla?.g || charla.paso === "duda") return { mensajes: [resp] };
    const sigue = siguiente(charla, ahoraMs, ctx);
    return { mensajes: [resp, ...sigue.mensajes], charla: sigue.charla };
  }
  const delMenu = respuestaMenu(id);
  if (delMenu) return { mensajes: delMenu };
  if (!charla || !charla.g) return { mensajes: [texto("Ese botón ya venció (pasó más de media hora). Mandame el gasto de nuevo.")] };
  const g = charla.g;
  if (id === "ok") return g.monto > 0 ? guardar(charla) : siguiente(charla, ahoraMs, ctx);
  if (id === "cancelar") return cancelar();
  if (id === "cambiar") return { mensajes: [menuCambiar(ctx)], charla: { ...charla, vence: ahoraMs + VENCE_CHARLA_MS } };

  const conPaso = (paso, mensaje, cambios = {}) => ({
    mensajes: [mensaje],
    charla: { ...charla, ...cambios, paso, vence: ahoraMs + VENCE_CHARLA_MS },
  });
  if (id === "cambiar:monto") return conPaso("monto", texto("¿Cuánto fue? Escribí el número."));
  if (id === "cambiar:desc") return conPaso("descripcion", texto("¿Qué fue? Escribí la descripción."));
  if (id === "cambiar:cat") return conPaso("categoria", preguntaCategoria(g, ctx));
  if (id === "cambiar:cta") return conPaso("cuenta", preguntaCuenta(g, ctx));
  if (id === "cambiar:fecha") return conPaso("fecha", preguntaFecha());

  const [tipo, valor] = id.split(":");
  if (tipo === "cat") {
    const c = valor === "-" ? "" : ctx.categorias[Number(valor)] || "";
    return siguiente({ ...charla, g: { ...g, categoria: c }, yaCat: true }, ahoraMs, ctx);
  }
  if (tipo === "cta") {
    const c = valor === "-" ? "" : ctx.cuentas[Number(valor)]?.n || "";
    return siguiente({ ...charla, g: { ...g, cuenta: c }, yaCta: true }, ahoraMs, ctx);
  }
  return siguiente(charla, ahoraMs, ctx);
}

// Categorías, cuentas y lo aprendido de la persona.
function contexto(meta, conCharla, saldos) {
  const ctx = {
    saldos: saldos || null,
    categorias: Array.isArray(meta?.cats) ? meta.cats.filter((c) => typeof c === "string" && c) : [],
    cuentas: Array.isArray(meta?.cuentas) ? meta.cuentas.filter((c) => c && typeof c.n === "string" && c.n) : [],
    aprendidos: Array.isArray(meta?.apr) ? meta.apr.filter(Array.isArray) : [],
  };
  if (!conCharla) {
    ctx.categorias = [];
    ctx.cuentas = [];
  }
  return ctx;
}

// Respuesta a un mensaje de alguien ya vinculado.
//   texto / boton: lo que mandó (boton = id del botón o de la fila elegida)
//   meta: { cats, cuentas: [{ n, m }], apr } que la app dejó en el Apps Script
//   charla: lo que estaba a medio armar (o null)
//   conCharla: el Apps Script sabe guardar charlas (si no, se anota directo)
//   saldos: { ts, c: [{ n, s, m }], cola } para contestar "¿cuánto tengo?"
// Devuelve { mensajes, charla (undefined = no cambia), guardar: { id, gastos } }.
export function decidir({ texto: t = "", boton = "", ahoraMs = Date.now(), meta = null, charla = null, idMsg = "", conCharla = true, saldos = null }) {
  const ctx = contexto(meta, conCharla, saldos);
  // "¿Qué era?" solo espera un botón: si escribe otra cosa, se arranca de cero.
  const vigente =
    charla && charla.paso !== "duda" && (charla.g || charla.paso === "reporte") && charla.vence > ahoraMs ? charla : null;
  const limpiar = charla && !vigente ? { charla: null } : {};

  if (boton) {
    const conDuda = charla?.paso === "duda" && charla.vence > ahoraMs ? charla : null;
    return { ...limpiar, ...porBoton(boton, vigente || conDuda, ahoraMs, ctx) };
  }

  const escrito = String(t || "").trim();
  if (vigente && vigente.paso === "reporte") {
    if (CANCELAR.test(escrito)) return { mensajes: [texto(`Listo, no mando nada ${E.mostaza}`)], charla: null };
    if (escrito.length < 3) return { mensajes: [texto("Contame un poco más, así se entiende 🙏")] };
    // "tengo una idea" cuando le había pedido el error: cambia de tipo.
    const otro = charlaSuelta(escrito, { tieneMonto: false });
    if (otro?.pedirReporte) return empezarReporte(otro.pedirReporte, ahoraMs);
    const tipo = otro?.dudaReporte || vigente.tipo;
    return {
      mensajes: [texto(graciasReporte(tipo))],
      charla: null,
      reporte: { tipo, mensaje: escrito.slice(0, 2000) },
    };
  }
  if (vigente) {
    if (CANCELAR.test(escrito)) return cancelar();
    if (SOLO_AYUDA.test(escrito)) return { mensajes: [menu(), ...siguiente(vigente, ahoraMs, ctx).mensajes] };
    // Pregunta el saldo en medio de un gasto: se contesta y se repite lo pendiente.
    if (pideSaldo(escrito, { tieneMonto: !!leerMonto(escrito) })) {
      return { mensajes: [respuestaSaldos(ctx.saldos, ahoraMs, escrito), ...siguiente(vigente, ahoraMs, ctx).mensajes] };
    }
    return porTexto(escrito, vigente, idMsg, ahoraMs, ctx);
  }

  // Sin charla en curso (o la anterior se descarta).
  return { ...(charla ? { charla: null } : {}), ...sinCharla(escrito, idMsg, ahoraMs, ctx, conCharla) };
}

// Un mensaje sin nada pendiente: saludo, pregunta, reporte o gasto nuevo.
function sinCharla(escrito, idMsg, ahoraMs, ctx, conCharla) {
  if (CANCELAR.test(escrito)) return { mensajes: [texto(`No había nada para cancelar ${E.mostaza}`)] };
  if (pideSaldo(escrito, { tieneMonto: !!leerMonto(escrito) })) return { mensajes: [respuestaSaldos(ctx.saldos, ahoraMs, escrito)] };
  // Saludo, gracias, preguntas o reportes: no son gastos.
  const suelta = charlaSuelta(escrito, { tieneMonto: !!leerMonto(escrito) });
  if (suelta?.pedirReporte) return empezarReporte(suelta.pedirReporte, ahoraMs);
  if (suelta?.dudaReporte) {
    return {
      mensajes: [preguntaQueEra(escrito, suelta.dudaReporte)],
      charla: { paso: "duda", texto: escrito.slice(0, 2000), vence: ahoraMs + VENCE_CHARLA_MS },
    };
  }
  if (suelta) return { mensajes: suelta.mensajes };

  const leido = leerMensaje(escrito, ahoraMs, ctx);
  const responder = (m) => ({ mensajes: [texto(m)] });
  if (leido.tipo === "ayuda" || leido.tipo === "vincular" || leido.tipo === "desvincular") {
    return { mensajes: [texto(saludo()), menu()] };
  }
  if (leido.tipo === "ingreso") return responder("Por ahora anoto solo gastos. Los ingresos cargalos en la app.");
  if (leido.tipo === "sin_monto") return responder(`No encontré el monto 🤔 Escribilo con números, por ejemplo:\n• café 2500`);

  if (leido.tipo === "falta_monto") {
    if (!conCharla) return responder(`No encontré el monto 🤔 Escribilo con números, por ejemplo:\n• café 2500`);
    // "milanesa" o "uber al centro" parecen gastos: se pregunta cuánto. Algo
    // más largo y sin rubro conocido puede ser otra cosa: se pregunta qué era.
    const pareceGasto = !!adivinarCategoria(leido.gasto.descripcion, RUBROS_TODOS) || escrito.split(/\s+/).length <= 3;
    if (pareceGasto) return siguiente(nuevaCharla(leido.gasto, idMsg), ahoraMs, ctx);
    return {
      mensajes: [preguntaQueEra(escrito)],
      charla: { paso: "duda", texto: escrito.slice(0, 2000), g: leido.gasto, id: idMsg, vence: ahoraMs + VENCE_CHARLA_MS },
    };
  }

  // Varios de una (uno por línea) o un Apps Script viejo: se anotan directo.
  if (leido.gastos.length > 1 || !conCharla) {
    const listaTxt = leido.gastos.map((g) => `• ${fmtMonto(g.monto, g.moneda)} · ${g.descripcion}${g.categoria ? ` (${g.categoria})` : ""}`).join("\n");
    const titulo = leido.gastos.length === 1 ? `¡Anotado! ${E.violeta}` : `¡Anoté ${leido.gastos.length}! ${E.violeta}`;
    const aviso = leido.sinMonto
      ? `\n\n${leido.sinMonto === 1 ? "Una línea no tenía" : `${leido.sinMonto} líneas no tenían`} monto y la salteé.`
      : "";
    const confirmar = leido.gastos.length === 1 ? "Confirmalo" : "Confirmalos";
    return {
      mensajes: [texto(`${titulo}\n${listaTxt}${aviso}\n\n${confirmar} en la app: ${LINK_REVISAR}`)],
      guardar: { id: idMsg, gastos: leido.gastos.map(gastoFinal) },
    };
  }

  return siguiente(nuevaCharla(leido.gastos[0], idMsg), ahoraMs, ctx);
}

// ------------ Fotos de comprobantes ------------

export const TEXTO_FOTO_ILEGIBLE = `No pude leer nada en la foto 🤔 Probá con una captura del comprobante (mejor que una foto de la pantalla) o escribime el gasto, por ejemplo «café 2500».`;
export const TEXTO_PDF_ILEGIBLE = "No pude leer ese PDF 🤔 Si es un escaneo o tiene contraseña, mandame una captura del comprobante o escribime el gasto, por ejemplo «café 2500».";

// Lo leído del comprobante (wa-comprobante.mjs) + lo que escribió abajo de la
// foto ("alquiler", "con galicia") → gasto para la charla.
function gastoDeFoto(lectura, epigrafe, ahoraMs, ctx) {
  const escrito = epigrafe ? leerGasto(epigrafe, ahoraMs, ctx) : null;
  const descEscrita = escrito && escrito.descripcion !== DESCRIPCION_VACIA ? escrito.descripcion : "";
  const descripcion = descEscrita || lectura.descripcion || DESCRIPCION_VACIA;
  const monto = lectura.monto > 0 ? lectura.monto : escrito?.monto > 0 ? escrito.monto : null;
  // Una transferencia va a la categoría "Transferencias" si la tiene (y no aprendió otra).
  const deTransferencias = lectura.tipo === "transferencia" ? ctx.categorias.find((c) => normalizar(c).startsWith("transferencia")) : "";
  // La que trae el comprobante ("Suscripciones" en Mercado Pago) solo si la persona tiene una parecida.
  const delComprobante = lectura.categoria ? elegirCategoria(lectura.categoria, ctx.categorias) : "";
  const categoria =
    escrito?.categoria || adivinarCategoria(descripcion, ctx.categorias, ctx.aprendidos) || delComprobante || deTransferencias || "";
  const cuenta =
    escrito?.cuenta ||
    (lectura.origen ? elegirCuenta(lectura.origen, ctx.cuentas) : "") ||
    cuentaAprendida(descripcion, ctx.cuentas, ctx.aprendidos) ||
    (ctx.cuentas.length === 1 ? ctx.cuentas[0].n : "");
  const hoy = fechaHoraAr(ahoraMs);
  const fecha = lectura.fecha || hoy.fecha;
  const hora = lectura.hora || (fecha === hoy.fecha ? hoy.hora : "12:00");
  return {
    monto,
    moneda: lectura.moneda || "ARS",
    descripcion,
    fecha,
    hora,
    conHora: !!lectura.hora || fecha === hoy.fecha,
    // Si la foto no traía fecha se toma la de hoy y se avisa en el resumen.
    // También si es de hace más de un mes (¿la leyó bien?).
    fechaDudosa: !lectura.fecha || fecha < fechaHoraAr(ahoraMs, 31).fecha,
    categoria,
    cuenta,
    deFoto: true,
    // Solo para los registros: de qué banco parecía (sin datos de la persona).
    leidoDe: lectura.origen || "",
  };
}

// Respuesta a una foto. lectura = leerComprobante(texto de la foto);
// epigrafe = lo que escribió junto con la foto. Mismo resultado que decidir().
export function decidirFoto({ lectura, epigrafe = "", ahoraMs = Date.now(), meta = null, charla = null, idMsg = "", conCharla = true }) {
  const ctx = contexto(meta, conCharla);
  if (!lectura || lectura.tipo === "vacio") return { mensajes: [texto(lectura?.pdf ? TEXTO_PDF_ILEGIBLE : TEXTO_FOTO_ILEGIBLE)] };
  if (lectura.tipo === "ingreso") {
    const cuanto = lectura.monto ? ` de ${fmtMonto(lectura.monto, lectura.moneda)}` : "";
    return { mensajes: [texto(`Esto parece plata que te entró${cuanto} 💸 Por ahora anoto solo gastos: los ingresos cargalos en la app.`)] };
  }

  const g = gastoDeFoto(lectura, epigrafe, ahoraMs, ctx);
  const sinMonto = !(g.monto > 0);

  // Apps Script viejo (sin charlas): se anota directo si tiene monto.
  if (!conCharla) {
    if (sinMonto) return { mensajes: [texto(`No encontré el monto en la foto 🤔 Escribime el gasto, por ejemplo «${g.descripcion === DESCRIPCION_VACIA ? "café" : g.descripcion} 2500».`)] };
    return {
      mensajes: [texto(`¡Anotado! ${E.violeta} ${lineaGasto(g)}\n\nConfirmalo en la app: ${LINK_REVISAR}`)],
      guardar: { id: idMsg, gastos: [gastoFinal(g)] },
    };
  }

  const antes = sinMonto ? [texto("Leí el comprobante pero no encontré el monto 🤔")] : [];
  const vigente = charla && charla.g && charla.paso !== "duda" && charla.vence > ahoraMs ? charla : null;
  if (vigente) {
    const sigue = guardarYEmpezar(vigente, g, idMsg, ahoraMs, ctx);
    return { ...sigue, mensajes: [...antes, ...sigue.mensajes] };
  }
  return siguiente(nuevaCharla(g, idMsg), ahoraMs, ctx, antes);
}

export const TEXTO_COLA_LLENA = `Tenés muchos gastos esperando. Abrí la app para que entren y después seguí mandando.\n${LINK_REVISAR}`;
export const TEXTO_ERROR = "Uy, ahora no pude 😓 Probá de nuevo en un rato.";
// Escribió alguien cuyo WhatsApp no está conectado a ninguna cuenta (no se
// puede saber si tiene cuenta en la app: el número no se guarda).
export const TEXTO_NO_VINCULADO =
  `¡Hola! Soy *${BOT}* ${E.brote}, el taro de Taros Money ${E.violeta}\n\n` +
  "Todavía no conozco este WhatsApp, así que no puedo anotar nada 😅 Para usarme:\n\n" +
  `1️⃣ Si no tenés cuenta, creala gratis (entrás con Google): ${URL_APP}\n` +
  "2️⃣ En la app, andá a Configuración › Gastos › WhatsApp y tocá «Vincular WhatsApp».\n" +
  "3️⃣ Mandame el mensaje con el código que te arma la app, y listo.\n\n" +
  "Si ya lo habías vinculado, puede que se haya desconectado: hacé el paso 2 de nuevo.";
