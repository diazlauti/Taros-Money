// Bot de WhatsApp: le mandás "milanesa 2500 el viernes" y lo anota en tu
// bandeja para confirmar (como los gastos de los mails). Si le falta algo
// (monto, categoría, cuenta) lo pregunta con botones, y antes de anotar
// muestra un resumen.
//
// Sin librerías: solo fetch y crypto de Node. Meta llama a esta función con
// cada mensaje (webhook). Acá se lee el texto (netlify/lib/wa-texto.mjs), se
// decide qué contestar (netlify/lib/wa-charla.mjs), se le pasa al Apps Script
// (que guarda la charla y el gasto en la fila de espera de esa persona) y se
// contesta por WhatsApp. El número de teléfono nunca llega al Apps Script: va
// una huella (hash) que no se puede dar vuelta.
//
// Variables de entorno en Netlify:
//   WA_VERIFY_TOKEN  la palabra que se pone en Meta al configurar el webhook
//   WA_APP_SECRET    "Clave secreta de la app" de Meta (para chequear la firma)
//   WA_TOKEN         token de acceso de WhatsApp (para contestar)
//   WA_SCRIPT_URL    URL de la implementación "Aplicación web" del Apps Script
//   WA_SECRET        clave larga inventada, la misma que en el Apps Script
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { bajarArchivo, leerTextoDeFoto, leerTextoDePdf } from "../lib/wa-foto.mjs";
import { leerMensaje } from "../lib/wa-texto.mjs";
import { textoVinculado } from "../lib/wa-tarito.mjs";
import {
  TEXTO_COLA_LLENA,
  TEXTO_ERROR,
  TEXTO_FOTO_ILEGIBLE,
  TEXTO_PDF_ILEGIBLE,
  TEXTO_NO_VINCULADO,
  decidir,
  decidirFoto,
  fmtMonto,
} from "../lib/wa-charla.mjs";
import { leerComprobante, registroDeLectura } from "../lib/wa-comprobante.mjs";

export { leerGasto, leerMensaje, leerNumero, leerFechaHora } from "../lib/wa-texto.mjs";
export { decidir, decidirFoto, fmtMonto } from "../lib/wa-charla.mjs";
export { leerComprobante } from "../lib/wa-comprobante.mjs";

const GRAPH = "https://graph.facebook.com/v23.0";

// ------------ Meta y Apps Script ------------

// Foto o PDF → lo que dice el comprobante, o null si no se pudo bajar o leer.
async function leerFoto(mediaId, esPdf, ahoraMs) {
  const inicio = Date.now();
  try {
    const bytes = await bajarArchivo(mediaId);
    const texto = esPdf ? await leerTextoDePdf(bytes) : await leerTextoDeFoto(bytes);
    const leido = { ...leerComprobante(texto, ahoraMs), pdf: esPdf };
    console.log(`WhatsApp: ${esPdf ? "PDF leído" : "foto leída"} en ${Date.now() - inicio} ms (${registroDeLectura(leido)})`);
    return leido;
  } catch (err) {
    console.error(`No pude leer ${esPdf ? "el PDF" : "la foto"}:`, err?.message || err);
    return null;
  }
}

function iguales(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function firmaValida(cuerpo, firma, secreto) {
  if (!firma || !secreto) return false;
  const esperada = "sha256=" + createHmac("sha256", secreto).update(cuerpo, "utf8").digest("hex");
  return iguales(esperada, firma);
}

function huella(telefono, secreto) {
  return createHash("sha256").update(`taros-wa:${secreto}:${telefono}`).digest("base64url").slice(0, 32);
}

async function pedirAlScript(datos) {
  try {
    const res = await fetch(process.env.WA_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ secreto: process.env.WA_SECRET, ...datos }),
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    return data && data.estado ? data : { estado: "error" };
  } catch (err) {
    console.error("El Apps Script no respondió:", err?.message || err);
    return { estado: "error" };
  }
}

// Meta entrega los números argentinos como 549… pero en la lista de prueba
// (y a veces al contestar) solo acepta 54…: si rebota por eso, reintenta sin el 9.
function sinNueveArgentino(numero) {
  return /^549\d{10}$/.test(numero) ? `54${numero.slice(3)}` : null;
}

// Arma el cuerpo que espera Meta para cada tipo de mensaje de wa-charla.
export function cuerpoMeta(para, m) {
  const base = { messaging_product: "whatsapp", to: para };
  if (m.tipo === "botones") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: m.texto.slice(0, 1024) },
        action: { buttons: m.botones.map((b) => ({ type: "reply", reply: { id: b.id, title: b.titulo } })) },
      },
    };
  }
  if (m.tipo === "lista") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: m.texto.slice(0, 1024) },
        action: {
          button: m.boton,
          sections: [
            {
              title: "Opciones",
              rows: m.filas.map((f) => ({ id: f.id, title: f.titulo, ...(f.descripcion ? { description: f.descripcion } : {}) })),
            },
          ],
        },
      },
    };
  }
  return { ...base, type: "text", text: { body: m.texto.slice(0, 4096), preview_url: false } };
}

async function enviar(phoneNumberId, cuerpo) {
  return fetch(`${GRAPH}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(8000),
  });
}

async function contestarUno(phoneNumberId, para, mensaje) {
  try {
    let res = await enviar(phoneNumberId, cuerpoMeta(para, mensaje));
    let cuerpo = res.ok ? "" : await res.text();
    const alternativo = sinNueveArgentino(para);
    if (!res.ok && alternativo && cuerpo.includes("131030")) {
      res = await enviar(phoneNumberId, cuerpoMeta(alternativo, mensaje));
      cuerpo = res.ok ? "" : await res.text();
    }
    if (!res.ok) console.error("WhatsApp no aceptó la respuesta:", res.status, cuerpo.slice(0, 300));
    else console.log(`WhatsApp: respuesta enviada (${mensaje.tipo})`);
    return res.ok;
  } catch (err) {
    console.error("No pude contestar por WhatsApp:", err?.message || err);
    return false;
  }
}

// En orden: si WhatsApp rechaza los botones o la lista, manda lo mismo como texto.
async function contestar(phoneNumberId, para, mensajes) {
  for (const m of [].concat(mensajes)) {
    const mensaje = typeof m === "string" ? { tipo: "texto", texto: m } : m;
    const ok = await contestarUno(phoneNumberId, para, mensaje);
    if (!ok && mensaje.tipo !== "texto") {
      const opciones = mensaje.tipo === "botones" ? mensaje.botones.map((b) => b.titulo) : mensaje.filas.map((f) => f.titulo);
      await contestarUno(phoneNumberId, para, { tipo: "texto", texto: `${mensaje.texto}\n\n(${opciones.join(" · ")})` });
    }
  }
}

// Errores y sugerencias van al mismo formulario de Netlify que usa la app
// («sugerencias»), que le manda un mail a quien hace la app.
async function mandarReporte(reporte, fin) {
  const datos = new URLSearchParams({
    "form-name": "sugerencias",
    tipo: reporte.tipo === "error" ? "Error" : "Sugerencia",
    mensaje: reporte.mensaje,
    cuenta: `WhatsApp (termina en ${fin})`,
    pantalla: "Bot de WhatsApp",
    dispositivo: "WhatsApp",
  });
  try {
    const res = await fetch(`${process.env.URL || "https://tarosmoney.netlify.app"}/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: datos.toString(),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error("No pude mandar el reporte:", res.status);
    return res.ok;
  } catch (err) {
    console.error("No pude mandar el reporte:", err?.message || err);
    return false;
  }
}

// Apenas llega el mensaje: los dos tildes azules y «escribiendo…» (se va solo
// al contestar o a los 25 s). Así se nota al instante que Tarito lo agarró,
// mientras se le pregunta al Apps Script. Si falla no pasa nada.
async function marcarLeido(phoneNumberId, idMsg) {
  if (!idMsg) return;
  try {
    const res = await fetch(`${GRAPH}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WA_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: idMsg, typing_indicator: { type: "text" } }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) console.warn("WhatsApp: no pude mostrar «escribiendo…»:", res.status, (await res.text()).slice(0, 200));
  } catch (err) {
    console.warn("WhatsApp: no pude mostrar «escribiendo…»:", err?.message || err);
  }
}

// La respuesta sale sin esperar a que el Apps Script guarde (eso tarda ~1,5 s).
// Lo que queda guardándose se anota acá por persona: si esta misma instancia
// recibe el próximo mensaje antes de que termine, lo espera antes de leer la
// charla, para no leer una vieja.
const guardando = new Map();

function anotarGuardado(tel, promesa) {
  const seguro = promesa.catch(() => {});
  guardando.set(tel, seguro);
  seguro.then(() => {
    if (guardando.get(tel) === seguro) guardando.delete(tel);
  });
}

export function textoNoGuardado(gastos) {
  const lista = (gastos || []).map((g) => `• ${g.descripcion} · ${fmtMonto(g.monto, g.moneda)}`).join("\n");
  return `Uy, al final no pude guardar ${gastos?.length > 1 ? "estos gastos" : "este gasto"} 😓\n${lista}\n\nMandámelo de nuevo en un rato.`;
}

// Lo que tocó en un botón o en una lista.
function botonElegido(mensaje) {
  const i = mensaje.interactive || {};
  return String(i.button_reply?.id || i.list_reply?.id || mensaje.button?.payload || "").slice(0, 40);
}

async function procesar(mensaje, phoneNumberId) {
  const tel = huella(mensaje.from, process.env.WA_SECRET);
  // «Escribiendo…» sale ya; antes de contestar se espera, para que no
  // aparezca después de la respuesta.
  const leidoYa = marcarLeido(phoneNumberId, mensaje.id);
  const responder = async (mensajes) => {
    await leidoYa;
    return contestar(phoneNumberId, mensaje.from, mensajes);
  };
  const ahoraMs = Number(mensaje.timestamp) * 1000 || Date.now();
  const boton = mensaje.type === "interactive" || mensaje.type === "button" ? botonElegido(mensaje) : "";

  // Abrió el chat por primera vez (mensaje de bienvenida activado en Meta):
  // se presenta antes de que escriba nada.
  const bienvenida = mensaje.type === "request_welcome";

  // Foto o PDF de un comprobante (una imagen también puede llegar como archivo).
  const tipoDoc = mensaje.type === "document" ? String(mensaje.document?.mime_type || "") : "";
  const esPdf = /pdf/i.test(tipoDoc);
  const foto = mensaje.type === "image" ? mensaje.image : /^image\//.test(tipoDoc) || esPdf ? mensaje.document : null;
  // Se empieza a leer ya, a la par del pedido al Apps Script de más abajo.
  const lecturaFoto = foto?.id ? leerFoto(foto.id, esPdf, ahoraMs) : null;

  if (mensaje.type !== "text" && !boton && !bienvenida && !lecturaFoto) {
    const queEs = mensaje.type === "audio" ? "audios" : "eso";
    await responder(`Por ahora leo texto y comprobantes (fotos o PDF), todavía no ${queEs}. Mandame algo como «café 2500».`);
    return;
  }

  const textoMsg = boton || lecturaFoto ? "" : bienvenida ? "hola" : String(mensaje.text?.body || "");
  // Vincular y desvincular no dependen de la charla.
  if (!boton && !lecturaFoto) {
    const leido = leerMensaje(textoMsg, ahoraMs);
    if (leido.tipo === "vincular") {
      const r = await pedirAlScript({ accion: "vincular", tel, fin: String(mensaje.from).slice(-4), codigo: leido.codigo });
      const respuesta =
        r.estado === "vinculado"
          ? textoVinculado()
          : r.estado === "error"
            ? TEXTO_ERROR
            : "Ese código no sirve o ya venció (dura 15 minutos). Pedí uno nuevo en la app: Configuración › Gastos › WhatsApp › «Vincular WhatsApp».";
      await responder(respuesta);
      return;
    }
    if (leido.tipo === "desvincular") {
      const r = await pedirAlScript({ accion: "desvincular", tel });
      const respuesta =
        r.estado === "desvinculado"
          ? "Listo, desvinculé este WhatsApp. Si querés volver, vinculalo desde la app."
          : r.estado === "no_vinculado"
            ? TEXTO_NO_VINCULADO
            : TEXTO_ERROR;
      await responder(respuesta);
      return;
    }
  }

  // Qué categorías y cuentas tiene, y si había algo a medio armar.
  if (guardando.has(tel)) await guardando.get(tel);
  const estado = await pedirAlScript({ accion: "leer", tel });
  console.log(`WhatsApp: Apps Script contestó «${estado.estado}»`);
  if (estado.estado === "no_vinculado") return responder(TEXTO_NO_VINCULADO);
  if (estado.estado === "error") return responder(TEXTO_ERROR);

  const lectura = lecturaFoto ? await lecturaFoto : null;
  if (lecturaFoto && !lectura) return responder(esPdf ? TEXTO_PDF_ILEGIBLE : TEXTO_FOTO_ILEGIBLE);
  const res = (lectura ? decidirFoto : decidir)({
    texto: textoMsg,
    boton,
    lectura,
    epigrafe: String(foto?.caption || ""),
    ahoraMs,
    meta: estado.meta || null,
    charla: estado.charla || null,
    idMsg: mensaje.id,
    // El Apps Script viejo (antes de las charlas) no contesta v: 2.
    conCharla: Number(estado.v) >= 2,
    // Y el de antes de los saldos no los manda: el bot dice que abra la app.
    saldos: estado.saldos || null,
  });

  // Si corrigen algo de un comprobante, queda en los registros qué campo y de
  // qué banco parecía, para saber qué formatos lee mal (sin datos de la persona).
  const gFoto = estado.charla?.g;
  if (boton.startsWith("cambiar:") && gFoto?.deFoto) {
    console.log(`WhatsApp: corrigieron «${boton.slice(8)}» en un comprobante (${gFoto.leidoDe || "banco desconocido"})`);
  }

  if (res.reporte) {
    const ok = await mandarReporte(res.reporte, String(mensaje.from).slice(-4));
    if (!ok) return responder(TEXTO_ERROR);
  }
  // Guardar y contestar van a la vez. Si después el guardado falla, sale un
  // segundo mensaje que lo dice: nunca queda un «anotado» que no se guardó.
  let guardado = null;
  if (res.guardar) {
    const gastos = res.guardar.gastos;
    guardado = pedirAlScript({
      accion: "gastos",
      tel,
      id: res.guardar.id,
      gastos,
      ...(res.charla !== undefined ? { charla: res.charla } : {}),
    }).then((r) => (r.estado === "ok" ? null : r.estado === "cola_llena" ? TEXTO_COLA_LLENA : textoNoGuardado(gastos)));
  } else if (res.charla !== undefined) {
    guardado = pedirAlScript({ accion: "charla", tel, charla: res.charla }).then((r) => (r.estado === "ok" ? null : TEXTO_ERROR));
  }
  if (guardado) anotarGuardado(tel, guardado);

  await responder(res.mensajes);
  const aviso = guardado && (await guardado);
  if (aviso) {
    console.error("WhatsApp: el Apps Script no guardó; aviso enviado aparte");
    await responder(aviso);
  }
}

export default async (req) => {
  const url = new URL(req.url);

  // Meta confirma el webhook una vez con un GET.
  if (req.method === "GET") {
    const token = process.env.WA_VERIFY_TOKEN;
    if (token && url.searchParams.get("hub.mode") === "subscribe" && iguales(url.searchParams.get("hub.verify_token") || "", token)) {
      return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
    }
    return new Response("No", { status: 403 });
  }
  if (req.method !== "POST") return new Response("No", { status: 405 });

  const faltan = ["WA_APP_SECRET", "WA_TOKEN", "WA_SCRIPT_URL", "WA_SECRET"].filter((n) => !process.env[n]);
  if (faltan.length) {
    console.error("Faltan variables de entorno:", faltan.join(", "));
    return new Response("Sin configurar", { status: 503 });
  }

  const cuerpo = await req.text();
  if (!firmaValida(cuerpo, req.headers.get("x-hub-signature-256"), process.env.WA_APP_SECRET)) {
    // Sin datos de nadie: solo para saber si Meta llama y la clave no coincide.
    console.warn(
      `WhatsApp: firma inválida (llegó la cabecera: ${req.headers.get("x-hub-signature-256") ? "sí" : "no"}). ` +
        "Revisá que WA_APP_SECRET sea la «Clave secreta de la app» de Meta, sin espacios, y hacé un deploy nuevo.",
    );
    return new Response("Firma inválida", { status: 401 });
  }

  let datos;
  try {
    datos = JSON.parse(cuerpo);
  } catch {
    return new Response("ok", { status: 200 });
  }

  const tareas = [];
  for (const entrada of datos.entry || []) {
    for (const cambio of entrada.changes || []) {
      const valor = cambio.value || {};
      const phoneNumberId = valor.metadata?.phone_number_id;
      // Si Meta no pudo entregar una respuesta, avisa acá (llega después, aparte).
      for (const st of valor.statuses || []) {
        if (st.status === "failed") console.error("WhatsApp no entregó una respuesta:", JSON.stringify(st.errors || []).slice(0, 300));
      }
      for (const mensaje of valor.messages || []) {
        if (phoneNumberId && mensaje.from) tareas.push(procesar(mensaje, phoneNumberId));
      }
    }
  }
  console.log(`WhatsApp: llegaron ${tareas.length} mensaje(s)`);
  await Promise.all(tareas);
  // Siempre 200: si no, Meta reintenta el mismo mensaje un montón de veces.
  return new Response("ok", { status: 200 });
};
