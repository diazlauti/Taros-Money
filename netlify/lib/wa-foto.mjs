// Lee la foto que mandaron por WhatsApp: la baja de Meta y saca el texto con
// el mismo lector que usa la app para los tickets (tesseract.js, en español).
// La foto queda solo en memoria mientras se lee: no se guarda en ningún lado
// ni se manda a otro servicio.
//
// El lector tarda ~0,3 s en arrancar y queda prendido mientras la función
// siga "caliente", así la próxima foto sale más rápido.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorker } from "tesseract.js";

const GRAPH = "https://graph.facebook.com/v23.0";
const MAX_BYTES = 8 * 1024 * 1024;
const TIEMPO_LECTURA_MS = 15000;

// Dónde está el diccionario en español (public/ocr/spa.traineddata.gz). En
// Netlify se copia con included_files (netlify.toml).
function carpetaIdioma() {
  const aca = path.dirname(fileURLToPath(import.meta.url));
  const candidatas = [
    path.resolve(aca, "../../public/ocr"),
    path.resolve(process.cwd(), "public/ocr"),
    process.env.LAMBDA_TASK_ROOT ? path.resolve(process.env.LAMBDA_TASK_ROOT, "public/ocr") : "",
  ].filter(Boolean);
  return candidatas.find((c) => existsSync(path.join(c, "spa.traineddata.gz"))) || candidatas[0];
}

let lector = null;
function obtenerLector() {
  if (!lector) {
    lector = createWorker("spa", 1, {
      langPath: carpetaIdioma(),
      gzip: true,
      cacheMethod: "none",
      // Sin esto, una imagen rota (o algo que no es imagen) tira abajo toda
      // la función. Con esto, solo falla esa lectura.
      errorHandler: (err) => console.warn("Lector de fotos:", String(err).slice(0, 200)),
    }).catch((err) => {
      lector = null;
      throw err;
    });
  }
  return lector;
}

// Foto (o imagen mandada como archivo) de WhatsApp → bytes.
export async function bajarFoto(mediaId) {
  const auth = { Authorization: `Bearer ${process.env.WA_TOKEN}` };
  const info = await fetch(`${GRAPH}/${encodeURIComponent(mediaId)}`, { headers: auth, signal: AbortSignal.timeout(8000) });
  if (!info.ok) throw new Error(`Meta no dio la foto (${info.status})`);
  const { url, file_size: tam } = await info.json();
  if (!url) throw new Error("Meta no dio el link de la foto");
  if (tam > MAX_BYTES) throw new Error("La foto es muy grande");
  const res = await fetch(url, { headers: auth, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`No pude bajar la foto (${res.status})`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("La foto es muy grande");
  return bytes;
}

// Bytes de la imagen → texto leído.
export async function leerTextoDeFoto(bytes) {
  const w = await obtenerLector();
  let reloj;
  const tarde = new Promise((_, no) => {
    reloj = setTimeout(() => no(new Error("La lectura tardó demasiado")), TIEMPO_LECTURA_MS);
  });
  try {
    const r = await Promise.race([w.recognize(bytes), tarde]);
    return r?.data?.text || "";
  } catch (err) {
    // Si se colgó, la próxima foto arranca con un lector nuevo.
    if (/tard[oó]/.test(err?.message || "")) {
      lector = null;
      w.terminate().catch(() => {});
    }
    throw err;
  } finally {
    clearTimeout(reloj);
  }
}
