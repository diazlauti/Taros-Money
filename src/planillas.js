// Leer planillas (CSV y Excel .xlsx) en el navegador, sin librerías: el
// CSV es texto y el .xlsx es un zip con XML adentro, que se abre con lo
// que ya trae el navegador (DecompressionStream). Devuelven la planilla
// como filas de celdas: [["TRANSACTION_DATE", …], ["2026-12-09T…", …]].

export function esPlanilla(archivo) {
  return esCsv(archivo) || esXlsx(archivo);
}

export function esCsv(archivo) {
  return /csv/.test(archivo?.type || "") || /\.(csv|txt)$/i.test(archivo?.name || "");
}

export function esXlsx(archivo) {
  return /spreadsheetml/.test(archivo?.type || "") || /\.xlsx$/i.test(archivo?.name || "");
}

// CSV con «;» o «,» (el que más aparezca en el encabezado), comillas incluidas.
export function leerCsv(texto) {
  const t = String(texto || "").replace(/^﻿/, "");
  const primera = t.split(/\r?\n/, 1)[0] || "";
  const sep = (primera.match(/;/g) || []).length >= (primera.match(/,/g) || []).length ? ";" : ",";
  const filas = [];
  let fila = [];
  let celda = "";
  let comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (c === '"') comillas = false;
      else celda += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) {
      fila.push(celda);
      celda = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      fila.push(celda);
      if (fila.some((x) => x !== "")) filas.push(fila);
      fila = [];
      celda = "";
    } else celda += c;
  }
  fila.push(celda);
  if (fila.some((x) => x !== "")) filas.push(fila);
  return filas;
}

// --- .xlsx ---
async function inflar(bytes) {
  const flujo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

// Los archivos del zip: { "xl/worksheets/sheet1.xml": () => Promise<string> }.
function archivosDelZip(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let fin = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new Error("zip");
  const cantidad = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const archivos = {};
  const dec = new TextDecoder();
  for (let n = 0; n < cantidad; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("zip");
    const metodo = v.getUint16(p + 10, true);
    const comprimido = v.getUint32(p + 20, true);
    const largoNombre = v.getUint16(p + 28, true);
    const largoExtra = v.getUint16(p + 30, true);
    const largoComentario = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nombre = dec.decode(buf.subarray(p + 46, p + 46 + largoNombre));
    archivos[nombre] = async () => {
      const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const datos = buf.subarray(inicio, inicio + comprimido);
      return dec.decode(metodo === 8 ? await inflar(datos) : datos);
    };
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  return archivos;
}

function columnaDe(ref) {
  let n = 0;
  for (const c of String(ref).replace(/\d+$/, "")) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

// La primera hoja del Excel → filas de celdas (texto o número).
export async function leerXlsx(archivo) {
  let archivos;
  try {
    archivos = archivosDelZip(new Uint8Array(await archivo.arrayBuffer()));
  } catch {
    throw new Error("No pude abrir ese Excel. Bajalo de nuevo o probá con el CSV.");
  }
  const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
  const hoja = Object.keys(archivos)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  if (!hoja) throw new Error("Ese Excel no tiene ninguna hoja.");
  const textos = archivos["xl/sharedStrings.xml"]
    ? [...xml(await archivos["xl/sharedStrings.xml"]()).getElementsByTagName("si")].map((si) =>
        [...si.getElementsByTagName("t")].map((t) => t.textContent).join(""),
      )
    : [];
  const filas = [];
  for (const r of xml(await archivos[hoja]()).getElementsByTagName("row")) {
    const fila = [];
    for (const c of r.getElementsByTagName("c")) {
      const tipo = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      let valor;
      if (tipo === "s") valor = textos[Number(v)] ?? "";
      else if (tipo === "inlineStr") valor = [...c.getElementsByTagName("t")].map((t) => t.textContent).join("");
      else if (tipo === "str" || tipo === "b" || tipo === "e") valor = v;
      else valor = v === "" ? "" : Number(v);
      const ref = c.getAttribute("r");
      fila[ref ? columnaDe(ref) : fila.length] = valor;
    }
    for (let i = 0; i < fila.length; i++) if (fila[i] === undefined) fila[i] = "";
    if (fila.some((x) => x !== "")) filas.push(fila);
  }
  return filas;
}
