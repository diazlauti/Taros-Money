// Lee el texto de una foto en el mismo celu, sin mandarla a ningún lado.
// Usa tesseract.js (reconocimiento de letras clásico, sin IA generativa).
// Sus archivos están en public/ocr/ y bajan solo la primera vez que se
// escanea (unos 5 MB); después quedan guardados y funciona sin internet.
// Si la foto trae el QR de una factura electrónica, lo lee con lo que ya
// trae el navegador (Android) y esos datos ganan, porque son exactos.
import { leerQrFactura, leerTicket } from "./escanear";

const OCR = "/ocr";
const LADO_MAXIMO = 1800;
// Si no se vuelve a escanear en un rato, se libera la memoria del lector.
const DESCANSO_MS = 60 * 1000;

let lector = null;
let temporizador = null;
let avisarProgreso = null;

function soltarLuego() {
  clearTimeout(temporizador);
  temporizador = setTimeout(cerrarLector, DESCANSO_MS);
}

export function cerrarLector() {
  clearTimeout(temporizador);
  const anterior = lector;
  lector = null;
  anterior?.then((w) => w.terminate()).catch(() => {});
}

function obtenerLector() {
  if (!lector) {
    lector = import("tesseract.js")
      .then(({ createWorker }) =>
        createWorker("spa", 1, {
          workerPath: `${OCR}/worker.min.js`,
          corePath: OCR,
          langPath: OCR,
          // Worker desde /ocr/ y no desde un blob: la CSP solo deja
          // workers de la propia app.
          workerBlobURL: false,
          logger: (m) => avisarProgreso?.(m),
        }),
      )
      .catch((err) => {
        lector = null;
        throw err;
      });
  }
  return lector;
}

// Achica la foto, la pasa a grises y estira el contraste: el lector anda
// mejor y más rápido así que con la foto original de 12 MP.
async function prepararImagen(archivo) {
  const bitmap = await createImageBitmap(archivo, { imageOrientation: "from-image" });
  const escala = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  const rango = Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const g = ((d[i] - min) * 255) / rango;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(img, 0, 0);
  return { bitmap, canvas };
}

async function buscarQr(bitmap) {
  if (!("BarcodeDetector" in window)) return null;
  try {
    const formatos = await window.BarcodeDetector.getSupportedFormats();
    if (!formatos.includes("qr_code")) return null;
    const codigos = await new window.BarcodeDetector({ formats: ["qr_code"] }).detect(bitmap);
    for (const c of codigos) {
      const factura = leerQrFactura(c.rawValue);
      if (factura) return factura;
    }
  } catch {
    // Sin QR no pasa nada: queda lo que se lea del texto.
  }
  return null;
}

// onProgreso({ etapa: "preparando" | "leyendo", pct }) para mostrar cómo va.
// Devuelve { monto, fecha, hora, comercio, moneda, deQr }.
export async function escanearTicket(archivo, { onProgreso } = {}) {
  clearTimeout(temporizador);
  onProgreso?.({ etapa: "preparando", pct: 0 });
  let imagen;
  try {
    imagen = await prepararImagen(archivo);
  } catch {
    throw new Error("No pude abrir esa imagen. Probá con otra foto.");
  }
  const qr = await buscarQr(imagen.bitmap);
  imagen.bitmap.close?.();

  avisarProgreso = (m) => {
    if (m.status === "recognizing text") onProgreso?.({ etapa: "leyendo", pct: Math.round(m.progress * 100) });
    else onProgreso?.({ etapa: "preparando", pct: 0 });
  };
  let texto;
  try {
    const w = await obtenerLector();
    const { data } = await w.recognize(imagen.canvas);
    texto = data.text || "";
  } catch (err) {
    if (!navigator.onLine) throw new Error("La primera vez necesito internet para bajar el lector. Después anda sin conexión.");
    throw new Error(err?.message?.includes("fetch") ? "No pude bajar el lector. Revisá la conexión y probá de nuevo." : "No pude leer la foto. Probá de nuevo.");
  } finally {
    avisarProgreso = null;
    soltarLuego();
  }

  const leido = leerTicket(texto);
  if (qr) {
    return { ...leido, monto: qr.monto, fecha: qr.fecha || leido.fecha, moneda: qr.moneda, deQr: true };
  }
  return { ...leido, moneda: "", deQr: false };
}
