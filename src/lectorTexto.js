// Lee el texto de una foto en el mismo celu, sin mandarla a ningún lado.
// Usa tesseract.js (reconocimiento de letras clásico, sin IA generativa).
// Sus archivos están en public/ocr/ y bajan solo la primera vez que se
// escanea (unos 5 MB); después quedan guardados y funciona sin internet.
// Si la foto trae el QR de una factura electrónica, lo lee con lo que ya
// trae el navegador (Android) y esos datos ganan, porque son exactos.
import {
  esResumenMP,
  filasDePdfMP,
  filasDeTablaMP,
  leerActividadMP,
  leerQrFactura,
  leerReporteMP,
  leerResumenMP,
  leerTicket,
} from "./escanear";
import { esCsv, esPlanilla, leerCsv, leerXlsx } from "./planillas";

const OCR = "/ocr";
// Las capturas del celu son largas: se deja más lado para que no se achique la letra.
const LADO_MAXIMO = 2400;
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
  // Una captura en modo oscuro (letra clara sobre fondo oscuro) se da vuelta:
  // el lector anda mucho mejor con letra oscura sobre fondo claro.
  let suma = 0;
  for (let i = 0; i < d.length; i += 4) suma += d[i];
  const oscura = suma / (d.length / 4) < (min + max) / 2;
  for (let i = 0; i < d.length; i += 4) {
    const normal = ((d[i] - min) * 255) / rango;
    const g = oscura ? 255 - normal : normal;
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
// Devuelve { texto, qr } (qr: datos del QR de factura, o null).
export async function leerTextoDeImagen(archivo, { onProgreso } = {}) {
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

  return { texto, qr };
}

// Devuelve { monto, fecha, hora, comercio, moneda, deQr }.
export async function escanearTicket(archivo, opciones) {
  const { texto, qr } = await leerTextoDeImagen(archivo, opciones);
  const leido = leerTicket(texto);
  if (qr) {
    return { ...leido, monto: qr.monto, fecha: qr.fecha || leido.fecha, moneda: qr.moneda, deQr: true };
  }
  return { ...leido, moneda: "", deQr: false };
}

// Captura de la Actividad de Mercado Pago → lista de gastos.
export async function escanearActividadMP(archivo, opciones) {
  const { texto } = await leerTextoDeImagen(archivo, opciones);
  return leerActividadMP(texto);
}

// --- PDFs ---
// Los PDF de facturas y resúmenes ya traen el texto adentro: pdf.js lo saca
// tal cual (sin adivinar letras). Se arma renglón por renglón según la
// altura de cada pedazo en la página.
const MAX_PAGINAS = 30;

export function esPdf(archivo) {
  return archivo?.type === "application/pdf" || /\.pdf$/i.test(archivo?.name || "");
}

export async function leerTextoDePdf(archivo, { onProgreso } = {}) {
  onProgreso?.({ etapa: "preparando", pct: 0 });
  let pdfjs;
  try {
    pdfjs = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  } catch {
    throw new Error(navigator.onLine ? "No pude abrir el lector de PDF. Probá de nuevo." : "La primera vez necesito internet para bajar el lector. Después anda sin conexión.");
  }
  pdfjs.GlobalWorkerOptions.workerSrc = `${OCR}/pdf.worker.min.mjs`;
  let doc;
  const carga = pdfjs.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()), isEvalSupported: false });
  try {
    doc = await carga.promise;
  } catch (err) {
    if (err?.name === "PasswordException") throw new Error("Ese PDF tiene contraseña. Abrilo, guardalo sin contraseña y probá de nuevo.");
    throw new Error("No pude abrir ese PDF. Probá con otro.");
  }
  const renglones = [];
  // Cada pedazo suelto con su lugar (para tablas, como el reporte de Mercado Pago).
  const piezas = [];
  const paginas = Math.min(doc.numPages, MAX_PAGINAS);
  let desplazamiento = 0;
  try {
    for (let n = 1; n <= paginas; n++) {
      const pagina = await doc.getPage(n);
      const alto = pagina.view[3];
      const { items } = await pagina.getTextContent();
      // Los pedazos a la misma altura (±2 puntos) son un renglón.
      const filas = [];
      for (const it of items) {
        if (!it.str?.trim()) continue;
        const y = alto - it.transform[5];
        const x = it.transform[4];
        const h = Math.abs(it.transform[3]) || it.height || 10;
        let fila = filas.find((f) => Math.abs(f.y - y) <= 2);
        if (!fila) filas.push((fila = { y, alto: h, partes: [] }));
        fila.partes.push({ x, fin: x + (it.width || 0), str: it.str });
        piezas.push({ x, y: desplazamiento + y, str: it.str });
      }
      filas.sort((a, b) => a.y - b.y);
      for (const f of filas) {
        f.partes.sort((a, b) => a.x - b.x);
        let texto = "";
        let finAnterior = null;
        for (const p of f.partes) {
          // Columnas separadas: dos espacios, como lo vería uno.
          if (finAnterior !== null) texto += p.x - finAnterior > f.alto ? "  " : p.x - finAnterior > 0.5 ? " " : "";
          texto += p.str;
          finAnterior = p.fin;
        }
        renglones.push({ texto: texto.trim(), y: desplazamiento + f.y, alto: f.alto });
      }
      desplazamiento += alto;
      onProgreso?.({ etapa: "leyendo", pct: Math.round((n / paginas) * 100) });
      pagina.cleanup();
    }
  } finally {
    carga.destroy();
  }
  const texto = renglones.map((r) => r.texto).join("\n");
  if (!texto.trim()) throw new Error("Ese PDF no tiene texto adentro (es una foto escaneada). Sacale una captura y subí la imagen.");
  return { texto, renglones, piezas };
}

const REPORTE_PDF = /TRANSACTION_DATE|TRANSACTION_TYPE/;

// Reporte de Mercado Pago en CSV o Excel → gastos.
async function leerPlanilla(archivo) {
  const tabla = esCsv(archivo) ? leerCsv(await archivo.text()) : await leerXlsx(archivo);
  const filas = filasDeTablaMP(tabla);
  if (!filas.length) throw new Error("No reconozco esa planilla. Subí el reporte de Mercado Pago tal cual lo bajaste.");
  return leerReporteMP(filas);
}

// Un archivo (foto, captura o PDF) → qué es y qué se leyó:
//   { clase: "movimientos", gastos }   resumen o actividad de Mercado Pago
//   { clase: "ticket", ...leerTicket } un ticket o una factura
export async function leerArchivo(archivo, { comoActividad = false, onProgreso } = {}) {
  if (esPlanilla(archivo)) return { clase: "movimientos", gastos: await leerPlanilla(archivo) };
  if (esPdf(archivo)) {
    const { texto, renglones, piezas } = await leerTextoDePdf(archivo, { onProgreso });
    if (REPORTE_PDF.test(texto)) return { clase: "movimientos", gastos: leerReporteMP(filasDePdfMP(piezas)) };
    if (esResumenMP(texto)) return { clase: "movimientos", gastos: leerResumenMP(renglones) };
    if (comoActividad) return { clase: "movimientos", gastos: leerActividadMP(texto) };
    return { clase: "ticket", ...leerTicket(texto), moneda: "", deQr: false };
  }
  if (comoActividad) return { clase: "movimientos", gastos: await escanearActividadMP(archivo, { onProgreso }) };
  return { clase: "ticket", ...(await escanearTicket(archivo, { onProgreso })) };
}
