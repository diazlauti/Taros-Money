import { useState } from "react";
import { fmtMoney, parseMonto } from "../format";
import { useValidacion } from "../hooks";
import { cuentasParaMetas } from "../metas";
import { etiquetaMoneda } from "../monedas";
import { errorMonto } from "../validaciones";
import Campo from "./Campo";
import Dialog from "./Dialog";
import InputMonto from "./InputMonto";
import MensajeError from "./MensajeError";

const SIN_CUENTA = "";

// Sumar a una meta (se descuenta de la cuenta elegida) o sacar de ella (la
// plata vuelve a la cuenta). Sin cuenta, solo se anota en la moneda elegida.
export default function MoverMetaDialog({ meta, sacar = false, cuentas, monedasActivas = [], onConfirmar, onClose }) {
  const opciones = cuentasParaMetas(cuentas);
  const ahorradas = Object.keys(meta.ahorrado).filter((c) => meta.ahorrado[c] > 0);
  // Al sacar, solo las cuentas en una moneda que la meta tenga.
  const elegibles = sacar ? opciones.filter((c) => ahorradas.includes(c.moneda)) : opciones;
  const recordada = elegibles.find((c) => c.nombre === meta.cuenta);
  const [form, setForm] = useState({
    monto: "",
    cuenta: recordada ? recordada.nombre : SIN_CUENTA,
    moneda: sacar && !ahorradas.includes(meta.moneda) ? ahorradas[0] || meta.moneda : meta.moneda,
  });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  const cuenta = elegibles.find((c) => c.nombre === form.cuenta);
  const moneda = cuenta ? cuenta.moneda : form.moneda;
  const disponible = meta.ahorrado[moneda] || 0;
  const monedasSinCuenta = sacar ? ahorradas : [...new Set([meta.moneda, ...ahorradas, "ARS", ...monedasActivas])];

  const v = useValidacion(form, (f) => {
    const e = errorMonto(f.monto);
    if (e) return { monto: e };
    if (sacar && parseMonto(f.monto) > disponible + 0.001) {
      return { monto: `No alcanza: la meta tiene ${fmtMoney(disponible, moneda)} en esta moneda.` };
    }
    return { monto: "" };
  });

  function campo(nombre, valor) {
    setForm((f) => ({ ...f, [nombre]: valor }));
  }

  let ayudaMonto;
  const monto = parseMonto(form.monto) || 0;
  if (sacar) ayudaMonto = `La meta tiene ${fmtMoney(disponible, moneda)} en esta moneda.`;
  else if (cuenta && monto > cuenta.saldo) ayudaMonto = `Ojo: ${cuenta.nombre} tiene ${fmtMoney(cuenta.saldo, cuenta.moneda)}.`;
  else if (cuenta) ayudaMonto = `${cuenta.nombre} tiene ${fmtMoney(cuenta.saldo, cuenta.moneda)}.`;

  async function enviar(e) {
    e.preventDefault();
    if (!v.intentar()) return;
    setEnviando(true);
    setError("");
    try {
      await onConfirmar({ monto: parseMonto(form.monto), cuenta: cuenta?.nombre || "", moneda, sacar });
      onClose();
    } catch (err) {
      setError(err.message || "No se pudo guardar. Probá de nuevo.");
      setEnviando(false);
    }
  }

  return (
    <Dialog titulo={sacar ? `Sacar de "${meta.nombre}"` : `Sumar a "${meta.nombre}"`} onClose={onClose} sucio={form.monto !== "" && !enviando}>
      <form className="form" onSubmit={enviar} noValidate>
        <Campo etiqueta={sacar ? "Cuánto sacás" : "Cuánto sumás"} ayuda={v.visible("monto") ? undefined : ayudaMonto} error={v.visible("monto")}>
          {(p) => (
            <InputMonto
              {...p}
              data-autofocus
              autoComplete="off"
              placeholder="0"
              moneda={moneda}
              value={form.monto}
              onChange={(valor) => campo("monto", valor)}
              onBlur={() => v.tocar("monto")}
            />
          )}
        </Campo>
        <Campo
          etiqueta={sacar ? "A qué cuenta vuelve" : "De qué cuenta sale"}
          ayuda={
            cuenta
              ? sacar
                ? `Se suma al saldo de ${cuenta.nombre}.`
                : `Se descuenta del saldo de ${cuenta.nombre}.`
              : "Solo se anota en la meta, sin tocar cuentas."
          }
        >
          {(p) => (
            <select {...p} className="input" value={form.cuenta} onChange={(e) => campo("cuenta", e.target.value)}>
              {elegibles.map((c) => (
                <option key={c.nombre} value={c.nombre}>
                  {c.nombre} · {fmtMoney(c.saldo, c.moneda)}
                </option>
              ))}
              <option value={SIN_CUENTA}>Sin cuenta, solo anotar</option>
            </select>
          )}
        </Campo>
        {!cuenta && monedasSinCuenta.length > 1 && (
          <Campo etiqueta="Moneda">
            {(p) => (
              <select {...p} className="input" value={form.moneda} onChange={(e) => campo("moneda", e.target.value)}>
                {monedasSinCuenta.map((m) => (
                  <option key={m} value={m}>
                    {etiquetaMoneda(m)}
                  </option>
                ))}
              </select>
            )}
          </Campo>
        )}
        {error && <MensajeError>{error}</MensajeError>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={enviando}>
            {enviando ? "Guardando…" : error ? "Reintentar" : sacar ? "Sacar" : "Sumar aporte"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
