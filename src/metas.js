// Metas de ahorro con moneda propia y lo ahorrado separado por moneda
// (ej. US$500 + $200.000). El backend guarda "ahorrado" por moneda; acá se
// suma todo en la moneda de la meta con la cotización del día.

import { aPesos } from "./format";

// Completa lo que no traen las metas viejas (sin moneda ni "ahorrado").
export function normalizarMeta(m) {
  const moneda = m.moneda || "ARS";
  const ahorrado =
    m.ahorrado && typeof m.ahorrado === "object" ? m.ahorrado : (Number(m.actual) || 0) > 0 ? { [moneda]: Number(m.actual) } : {};
  return { ...m, moneda, cuenta: m.cuenta || "", ahorrado };
}

// Monedas con algo ahorrado: primero la de la meta, después las demás.
export function monedasAhorradas(meta) {
  return Object.keys(meta.ahorrado)
    .filter((c) => meta.ahorrado[c] > 0)
    .sort((a, b) => (a === meta.moneda ? -1 : b === meta.moneda ? 1 : a.localeCompare(b)));
}

// Total en la moneda de la meta. Si falta la cotización de alguna, usa el
// total que calculó el backend (con la cotización guardada) y lo avisa.
export function totalMeta(meta, cotizaciones) {
  const tasaMeta = aPesos(1, meta.moneda, cotizaciones);
  let total = 0;
  for (const c of Object.keys(meta.ahorrado)) {
    const monto = meta.ahorrado[c] || 0;
    if (c === meta.moneda) {
      total += monto;
      continue;
    }
    const enPesos = aPesos(monto, c, cotizaciones);
    if (enPesos === null || !tasaMeta) return { total: Number(meta.actual) || 0, aproximado: true };
    total += enPesos / tasaMeta;
  }
  return { total, aproximado: false };
}

export function porcentajeMeta(total, objetivo) {
  return Math.min(100, Math.round((total / objetivo) * 100) || 0);
}

// Cuentas desde las que se puede aportar: la tarjeta se actualiza sola.
export function cuentasParaMetas(cuentas) {
  return (cuentas || []).filter((c) => !c.esTarjeta);
}
