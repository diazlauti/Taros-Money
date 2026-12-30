import { useState } from "react";
import { borrarMeta, editarMeta } from "../api";
import { useAvisos } from "../avisos";
import { useConfirmar } from "../confirmar";
import { parseMonto } from "../format";
import { useValidacion } from "../hooks";
import { cuentasParaMetas, monedasAhorradas } from "../metas";
import { etiquetaMoneda } from "../monedas";
import { playBorrar, playError, playSuccess } from "../sounds";
import { errorMonto, errorNombreNuevo } from "../validaciones";
import Campo from "./Campo";
import Dialog from "./Dialog";
import InputMonto from "./InputMonto";
import MensajeError from "./MensajeError";

const aTexto = (n) => (n ? String(n).replace(".", ",") : "0");

// Cambiar nombre, objetivo, moneda, cuenta o lo ahorrado (por moneda) de
// una meta, o borrarla. Corregir lo ahorrado acá no toca las cuentas.
export default function EditarMetaDialog({ meta, otrosNombres, cuentas = [], monedasActivas = [], onClose, onGuardado }) {
  const { avisar } = useAvisos();
  const confirmar = useConfirmar();
  const monedasFila = monedasAhorradas(meta);
  if (!monedasFila.includes(meta.moneda)) monedasFila.unshift(meta.moneda);
  const opcionesCuenta = cuentasParaMetas(cuentas);
  const inicial = {
    nombre: meta.nombre,
    objetivo: aTexto(meta.objetivo),
    moneda: meta.moneda,
    cuenta: meta.cuenta,
    ...Object.fromEntries(monedasFila.map((c) => ["ah_" + c, aTexto(meta.ahorrado[c])])),
  };
  const [form, setForm] = useState(inicial);
  const [enviando, setEnviando] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const [error, setError] = useState("");
  const v = useValidacion(form, (f) => ({
    nombre: errorNombreNuevo(f.nombre, otrosNombres, "meta"),
    objetivo: errorMonto(f.objetivo),
    ...Object.fromEntries(
      monedasFila.map((c) => [
        "ah_" + c,
        String(f["ah_" + c]).trim() && !(parseMonto(f["ah_" + c]) >= 0) ? "Escribí solo números, por ejemplo 15000." : "",
      ]),
    ),
  }));
  const sucio = Object.keys(inicial).some((k) => inicial[k] !== form[k]);

  function campo(nombre, valor) {
    setForm((f) => ({ ...f, [nombre]: valor }));
  }

  async function guardar(e) {
    e.preventDefault();
    if (!sucio) return onClose();
    if (!v.intentar()) return;
    setEnviando(true);
    setError("");
    try {
      const ahorrado = Object.fromEntries(monedasFila.map((c) => [c, parseMonto(form["ah_" + c]) || 0]));
      await editarMeta(meta.nombre, {
        nombre: form.nombre.trim(),
        objetivo: parseMonto(form.objetivo),
        moneda: form.moneda,
        cuenta: form.cuenta,
        ahorrado,
        // Para el Apps Script de antes (sin el archivo de metas): solo entiende "actual".
        actual: ahorrado[meta.moneda] || 0,
      });
      playSuccess();
      avisar("Meta guardada");
      onGuardado?.();
      onClose();
    } catch (err) {
      playError();
      setError(err.message || "No se pudo guardar. Probá de nuevo.");
      setEnviando(false);
    }
  }

  async function borrar() {
    if (!(await confirmar({ titulo: `¿Borrar la meta "${meta.nombre}"?`, texto: "No se puede deshacer.", si: "Borrar", peligro: true }))) return;
    setBorrando(true);
    setError("");
    try {
      await borrarMeta(meta.nombre);
      playBorrar();
      avisar("Meta borrada");
      onGuardado?.();
      onClose();
    } catch (err) {
      playError();
      setError(err.message || "No se pudo borrar. Probá de nuevo.");
      setBorrando(false);
    }
  }

  return (
    <Dialog titulo="Editar meta" onClose={onClose} sucio={sucio && !enviando}>
      <form className="form" onSubmit={guardar} noValidate>
        <Campo etiqueta="Nombre" error={v.visible("nombre")}>
          {(p) => (
            <input
              {...p}
              data-autofocus
              className="input"
              value={form.nombre}
              onChange={(e) => campo("nombre", e.target.value)}
              onBlur={() => v.tocar("nombre")}
            />
          )}
        </Campo>
        <div className="fila-2">
          <Campo etiqueta="Cuánto querés juntar" error={v.visible("objetivo")}>
            {(p) => (
              <InputMonto
                {...p}
                autoComplete="off"
                moneda={form.moneda}
                value={form.objetivo}
                onChange={(valor) => campo("objetivo", valor)}
                onBlur={() => v.tocar("objetivo")}
              />
            )}
          </Campo>
          <Campo etiqueta="Moneda">
            {(p) => (
              <select {...p} className="input" value={form.moneda} onChange={(e) => campo("moneda", e.target.value)}>
                {[...new Set(["ARS", ...monedasActivas, meta.moneda])].map((m) => (
                  <option key={m} value={m}>
                    {etiquetaMoneda(m)}
                  </option>
                ))}
              </select>
            )}
          </Campo>
        </div>
        {opcionesCuenta.length > 0 && (
          <Campo etiqueta="De qué cuenta sale">
            {(p) => (
              <select {...p} className="input" value={form.cuenta} onChange={(e) => campo("cuenta", e.target.value)}>
                <option value="">La elijo al aportar</option>
                {opcionesCuenta.map((c) => (
                  <option key={c.nombre} value={c.nombre}>
                    {c.nombre}
                  </option>
                ))}
                {form.cuenta && !opcionesCuenta.some((c) => c.nombre === form.cuenta) && (
                  <option value={form.cuenta}>{form.cuenta}</option>
                )}
              </select>
            )}
          </Campo>
        )}
        <fieldset className="field meta-ahorrado">
          <legend>Lo que llevás</legend>
          <p className="field-ayuda">Corrige lo anotado, no toca el saldo de las cuentas.</p>
          <div className="fila-2">
            {monedasFila.map((c) => (
              <Campo key={c} etiqueta={etiquetaMoneda(c)} error={v.visible("ah_" + c)}>
                {(p) => (
                  <InputMonto
                    {...p}
                    autoComplete="off"
                    moneda={c}
                    value={form["ah_" + c]}
                    onChange={(valor) => campo("ah_" + c, valor)}
                    onBlur={() => v.tocar("ah_" + c)}
                  />
                )}
              </Campo>
            ))}
          </div>
        </fieldset>
        {error && (
          <MensajeError>{error}</MensajeError>
        )}
        <div className="dialog-actions dialog-actions--separadas">
          <button type="button" className="btn btn-secondary btn-peligro" onClick={borrar} disabled={borrando || enviando}>
            <i className="ph ph-trash" aria-hidden="true" />
            {borrando ? "Borrando…" : "Borrar"}
          </button>
          <div className="fila">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={enviando || borrando}>
              {enviando ? "Guardando…" : error ? "Reintentar" : "Guardar"}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
