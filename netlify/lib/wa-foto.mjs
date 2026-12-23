// Lee la foto o el PDF que mandaron por WhatsApp: lo baja de Meta y saca el
// texto. Fotos: con el mismo lector que usa la app para los tickets
// (tesseract.js, en español). PDF: el texto que trae adentro (pdf.js, como
// la app). El archivo queda solo en memoria mientras se lee: no se guarda en
// ningún lado ni se manda a otro servicio.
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

// Foto, imagen o PDF de WhatsApp → bytes.
export async function bajarArchivo(mediaId) {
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

// Bytes de un PDF → texto, renglón por renglón (como lo vería uno). Los PDF
// de comprobantes (Mercado Pago, bancos) traen el texto adentro; si es un
// escaneo sin texto devuelve "".
const MAX_PAGINAS = 3;
export async function leerTextoDePdf(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const carga = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, verbosity: 0 });
  // Si se cuelga, se corta (y la lectura falla con "No pude leer ese PDF").
  const reloj = setTimeout(() => carga.destroy(), TIEMPO_LECTURA_MS);
  try {
    const doc = await carga.promise;
    const renglones = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGINAS); n++) {
      const pagina = await doc.getPage(n);
      const { items } = await pagina.getTextContent();
      // Los pedazos a la misma altura (±2 puntos) son un renglón.
      const filas = [];
      for (const it of items) {
        if (!it.str?.trim()) continue;
        const y = -it.transform[5];
        let fila = filas.find((f) => Math.abs(f.y - y) <= 2);
        if (!fila) filas.push((fila = { y, partes: [] }));
        fila.partes.push({ x: it.transform[4], str: it.str });
      }
      filas.sort((a, b) => a.y - b.y);
      for (const f of filas) renglones.push(f.partes.sort((a, b) => a.x - b.x).map((p) => p.str.trim()).join(" "));
      pagina.cleanup();
    }
    return renglones.join("\n");
  } finally {
    clearTimeout(reloj);
    carga.destroy();
  }
}
