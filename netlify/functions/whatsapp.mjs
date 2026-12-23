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
import { leerMensaje } from "../lib/wa-texto.mjs";
import { textoVinculado } from "../lib/wa-tarito.mjs";
import { TEXTO_COLA_LLENA, TEXTO_ERROR, TEXTO_NO_VINCULADO, decidir } from "../lib/wa-charla.mjs";

export { leerGasto, leerMensaje, leerNumero, leerFechaHora } from "../lib/wa-texto.mjs";
export { decidir, fmtMonto } from "../lib/wa-charla.mjs";

const GRAPH = "https://graph.facebook.com/v23.0";

// ------------ Meta y Apps Script ------------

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

// Lo que tocó en un botón o en una lista.
function botonElegido(mensaje) {
  const i = mensaje.interactive || {};
  return String(i.button_reply?.id || i.list_reply?.id || mensaje.button?.payload || "").slice(0, 40);
}

async function procesar(mensaje, phoneNumberId) {
  const tel = huella(mensaje.from, process.env.WA_SECRET);
  const ahoraMs = Number(mensaje.timestamp) * 1000 || Date.now();
  const boton = mensaje.type === "interactive" || mensaje.type === "button" ? botonElegido(mensaje) : "";

  // Abrió el chat por primera vez (mensaje de bienvenida activado en Meta):
  // se presenta antes de que escriba nada.
  const bienvenida = mensaje.type === "request_welcome";

  if (mensaje.type !== "text" && !boton && !bienvenida) {
    const queEs = mensaje.type === "audio" ? "audios" : mensaje.type === "image" ? "fotos" : "eso";
    await contestar(phoneNumberId, mensaje.from, `Por ahora solo leo texto, todavía no ${queEs}. Mandame algo como «café 2500».`);
    return;
  }

  const textoMsg = boton ? "" : bienvenida ? "hola" : String(mensaje.text?.body || "");
  // Vincular y desvincular no dependen de la charla.
  if (!boton) {
    const leido = leerMensaje(textoMsg, ahoraMs);
    if (leido.tipo === "vincular") {
      const r = await pedirAlScript({ accion: "vincular", tel, fin: String(mensaje.from).slice(-4), codigo: leido.codigo });
      const respuesta =
        r.estado === "vinculado"
          ? textoVinculado()
          : r.estado === "error"
            ? TEXTO_ERROR
            : "Ese código no sirve o ya venció. Pedí uno nuevo en la app: Configuración › Gastos › WhatsApp.";
      await contestar(phoneNumberId, mensaje.from, respuesta);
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
      await contestar(phoneNumberId, mensaje.from, respuesta);
      return;
    }
  }

  // Qué categorías y cuentas tiene, y si había algo a medio armar.
  const estado = await pedirAlScript({ accion: "leer", tel });
  console.log(`WhatsApp: Apps Script contestó «${estado.estado}»`);
  if (estado.estado === "no_vinculado") return contestar(phoneNumberId, mensaje.from, TEXTO_NO_VINCULADO);
  if (estado.estado === "error") return contestar(phoneNumberId, mensaje.from, TEXTO_ERROR);

  const res = decidir({
    texto: textoMsg,
    boton,
    ahoraMs,
    meta: estado.meta || null,
    charla: estado.charla || null,
    idMsg: mensaje.id,
    // El Apps Script viejo (antes de las charlas) no contesta v: 2.
    conCharla: Number(estado.v) >= 2,
  });

  if (res.reporte) {
    const ok = await mandarReporte(res.reporte, String(mensaje.from).slice(-4));
    if (!ok) return contestar(phoneNumberId, mensaje.from, TEXTO_ERROR);
  }
  if (res.guardar) {
    const r = await pedirAlScript({
      accion: "gastos",
      tel,
      id: res.guardar.id,
      gastos: res.guardar.gastos,
      ...(res.charla !== undefined ? { charla: res.charla } : {}),
    });
    if (r.estado === "cola_llena") return contestar(phoneNumberId, mensaje.from, TEXTO_COLA_LLENA);
    if (r.estado !== "ok") return contestar(phoneNumberId, mensaje.from, TEXTO_ERROR);
  } else if (res.charla !== undefined) {
    const r = await pedirAlScript({ accion: "charla", tel, charla: res.charla });
    if (r.estado !== "ok") return contestar(phoneNumberId, mensaje.from, TEXTO_ERROR);
  }
  await contestar(phoneNumberId, mensaje.from, res.mensajes);
}

export default async (req) => {
  const url = new URL(req.url);

  // Meta confirma el webhook una vez con un GET.
  if (req.method === "GET") {
    const token = process.env.WA_VERIFY_TOKEN;
    if (token && url.searchParams.get("hub.mode") === "subscribe" && iguales(url.searchParams.get("hub.verify_token") || "", token)) {
      return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
    }
    // Diagnóstico: ¿el token sirve para este número? No devuelve ningún secreto.
    const diag = url.searchParams.get("diag") || "";
    if (/^\d{10,20}$/.test(diag)) {
      try {
        const r = await fetch(`${GRAPH}/${diag}?fields=display_phone_number,verified_name,name_status,status,quality_rating`, {
          headers: { Authorization: `Bearer ${process.env.WA_TOKEN}` },
          signal: AbortSignal.timeout(8000),
        });
        return new Response(JSON.stringify({ status: r.status, respuesta: await r.json() }), { status: 200 });
      } catch (err) {
        return new Response(JSON.stringify({ falla: String(err?.message || err) }), { status: 200 });
      }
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
