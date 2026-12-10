// Gastos leídos de una captura de la Actividad de Mercado Pago. Quedan «A
// revisar» (sin confirmar), igual que los de los mails, pero guardados en
// este dispositivo: no tocan la planilla hasta que los confirmás. Al
// confirmar se cargan como cualquier gasto (agregarMovimiento).
import { useSyncExternalStore } from "react";

// Con el prefijo de las copias: al cerrar sesión (o si entra otra cuenta)
// se borran junto con ellas (borrarDatosGuardados).
const CLAVE = "taros-copia:capturas-mp";
export const ORIGEN_CAPTURA = "Captura de Mercado Pago";

const oyentes = new Set();
let cache = [];
let crudoCache = null;

// Se relee siempre (lo puede borrar el cierre de sesión), pero devuelve la
// misma lista mientras no cambie.
function leer() {
  let crudo = "[]";
  try {
    crudo = localStorage.getItem(CLAVE) || "[]";
  } catch {
    return cache;
  }
  if (crudo === crudoCache) return cache;
  crudoCache = crudo;
  try {
    const lista = JSON.parse(crudo);
    cache = Array.isArray(lista) ? lista : [];
  } catch {
    cache = [];
  }
  return cache;
}

function guardar(lista) {
  cache = lista;
  crudoCache = JSON.stringify(lista);
  try {
    localStorage.setItem(CLAVE, crudoCache);
  } catch {
    /* storage bloqueado: quedan hasta que se cierre la app */
  }
  oyentes.forEach((f) => f());
}

function suscribir(f) {
  oyentes.add(f);
  const onStorage = (e) => {
    if (e.key === CLAVE) f();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    oyentes.delete(f);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCapturasMP() {
  return useSyncExternalStore(suscribir, leer);
}

const mismoGasto = (a, b) => a.fecha === b.fecha && Math.abs(Number(a.monto) - Number(b.monto)) < 0.01;

// La cuenta de Mercado Pago si la tenés; si no, la primera que no sea tarjeta.
export function cuentaParaMP(cuentas) {
  const lista = cuentas || [];
  return (
    lista.find((c) => /mercado\s*pago|^mp$/i.test(c.nombre))?.nombre ||
    lista.find((c) => !c.esTarjeta)?.nombre ||
    lista[0]?.nombre ||
    ""
  );
}

// Suma los gastos leídos, salteando los que ya están (anotados o pendientes):
// mismo día y mismo monto. Cada uno de los que ya están tapa a uno solo de
// los leídos: dos viajes en colectivo iguales el mismo día son dos gastos.
// Devuelve cuántos sumó y cuántos salteó.
export function agregarCapturasMP(leidos, { gastos = [], cuentas = [] } = {}) {
  const actuales = leer();
  const cuenta = cuentaParaMP(cuentas);
  const yaEstan = [...actuales, ...gastos.filter((x) => !x.idCaptura)];
  const usados = new Set();
  const nuevos = [];
  let repetidos = 0;
  for (const g of leidos) {
    const i = yaEstan.findIndex((x, j) => !usados.has(j) && mismoGasto(x, g));
    if (i >= 0) {
      usados.add(i);
      repetidos++;
      continue;
    }
    // La categoría que usaste la última vez en ese comercio.
    const anterior = gastos
      .filter((x) => x.categoria && !x.idCaptura && String(x.descripcion || "").trim().toLowerCase() === g.descripcion.toLowerCase())
      .sort((a, b) => `${b.fecha} ${b.hora || ""}`.localeCompare(`${a.fecha} ${a.hora || ""}`))[0];
    nuevos.push({
      ...g,
      idCaptura: `mp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      categoria: anterior?.categoria || "",
      cuenta,
      moneda: g.moneda || "ARS",
      aRevisar: true,
      sinConfirmar: true,
      origenMail: ORIGEN_CAPTURA,
    });
  }
  if (nuevos.length) guardar([...actuales, ...nuevos]);
  return { agregados: nuevos.length, repetidos };
}

export function quitarCapturaMP(idCaptura) {
  guardar(leer().filter((c) => c.idCaptura !== idCaptura));
}

// Varios de una (elegir varios en «A revisar»).
export function quitarCapturasMP(ids) {
  const fuera = new Set(ids);
  guardar(leer().filter((c) => !fuera.has(c.idCaptura)));
}

// Deshacer: vuelven tal cual estaban.
export function restaurarCapturasMP(capturas) {
  const ids = new Set(capturas.map((c) => c.idCaptura));
  guardar([...leer().filter((c) => !ids.has(c.idCaptura)), ...capturas]);
}
