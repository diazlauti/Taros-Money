import { useRef, useState } from "react";
import { crearMeta, moverMeta } from "../api";
import { useAvisos } from "../avisos";
import { fmtMoney, parseMonto } from "../format";
import { useValidacion } from "../hooks";
import { cuentasParaMetas, monedasAhorradas, normalizarMeta, porcentajeMeta, totalMeta } from "../metas";
import { etiquetaMoneda } from "../monedas";
import { playChime, playError, playSuccess } from "../sounds";
import { errorMonto, errorNombreNuevo } from "../validaciones";
import Campo from "./Campo";
import Dialog from "./Dialog";
import InputMonto from "./InputMonto";
import EditarMetaDialog from "./EditarMetaDialog";
import MensajeError from "./MensajeError";
import { Cargando, ErrorEstado, Skeleton, Vacio } from "./Estado";
import MoverMetaDialog from "./MoverMetaDialog";

const VACIO = { nombre: "", objetivo: "", moneda: "ARS", cuenta: "" };

export default function MetasTab({ metas, cuentas = [], cotizaciones, monedasActivas = [], onCambio, onCambioCuentas }) {
  const { avisar } = useAvisos();
  const [form, setForm] = useState(VACIO);
  const [abierto, setAbierto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [errorForm, setErrorForm] = useState("");
  const [moviendo, setMoviendo] = useState(null); // { meta, sacar }
  const [editando, setEditando] = useState(null);
  const nombreRef = useRef(null);
  const lista = (metas.data || []).map(normalizarMeta);
  const opcionesCuenta = cuentasParaMetas(cuentas);
  const v = useValidacion(form, (f) => ({
    nombre: errorNombreNuevo(f.nombre, lista.map((m) => m.nombre), "meta"),
    objetivo: errorMonto(f.objetivo),
  }));

  function campo(nombre, valor) {
    setForm((f) => ({ ...f, [nombre]: valor }));
  }

  async function agregar(e) {
    e.preventDefault();
    if (!v.intentar()) return;
    setEnviando(true);
    setErrorForm("");
    try {
      await crearMeta({
        nombre: form.nombre.trim(),
        objetivo: parseMonto(form.objetivo),
        actual: 0,
        moneda: form.moneda,
        cuenta: form.cuenta,
      });
      playSuccess();
      avisar("Meta creada");
      setForm(VACIO);
      v.reiniciar();
      setAbierto(false);
      onCambio?.();
    } catch (err) {
      playError();
      setErrorForm(err.message || "No se pudo crear la meta. Probá de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  async function mover(mov) {
    const { meta } = moviendo;
    const antes = totalMeta(meta, cotizaciones).total;
    try {
      await moverMeta(meta.nombre, mov);
    } catch (err) {
      playError();
      if (err.noDisponible) throw new Error("Falta actualizar el Apps Script con el archivo nuevo de metas.");
      throw err;
    }
    const ahorrado = { ...meta.ahorrado, [mov.moneda]: (meta.ahorrado[mov.moneda] || 0) + (mov.sacar ? -mov.monto : mov.monto) };
    const despues = totalMeta({ ...meta, ahorrado }, cotizaciones).total;
    if (!mov.sacar && meta.objetivo > 0 && antes < meta.objetivo && despues >= meta.objetivo) {
      playChime();
      avisar(`¡Llegaste a la meta "${meta.nombre}"!`);
    } else {
      playSuccess();
      avisar(mov.sacar ? (mov.cuenta ? `Volvió a ${mov.cuenta}` : "Listo, lo sacaste") : mov.cuenta ? `Aporte guardado, salió de ${mov.cuenta}` : "Aporte guardado");
    }
    onCambio?.();
    if (mov.cuenta) onCambioCuentas?.();
  }

  let contenido;
  if (metas.cargando) {
    contenido = (
      <Cargando texto="Cargando metas…">
        <div className="grid-cards">
          {[0, 1].map((i) => (
            <div className="card" key={i}>
              <Skeleton ancho="50%" />
              <Skeleton ancho="70%" />
              <Skeleton />
              <Skeleton variante="boton" />
            </div>
          ))}
        </div>
      </Cargando>
    );
  } else if (metas.error && !metas.data) {
    contenido = (
      <div className="card">
        <ErrorEstado mensaje={metas.error} onReintentar={metas.recargar} />
      </div>
    );
  } else if (lista.length === 0) {
    contenido = (
      <div className="card">
        {/* Sin botón: el formulario para crearla ya está acá abajo. */}
        <Vacio icono="ph ph-target" texto="Todavía no tenés metas. Creá una abajo y andá sumando aportes." />
      </div>
    );
  } else {
    contenido = (
      <ul className="lista grid-cards">
        {lista.map((g) => {
          const { total, aproximado } = totalMeta(g, cotizaciones);
          const pct = porcentajeMeta(total, g.objetivo);
          const partes = monedasAhorradas(g);
          const variasMonedas = partes.length > 1 || (partes.length === 1 && partes[0] !== g.moneda);
          return (
            <li className="card" key={g.nombre}>
              <div className="fila-separada">
                <h2 className="card-title">{g.nombre}</h2>
                <button type="button" className="btn btn-icono" onClick={() => setEditando(g)} aria-label={`Editar ${g.nombre}`}>
                  <i className="ph ph-pencil-simple" aria-hidden="true" />
                </button>
              </div>
              <div className="fila-separada">
                <span className="texto-tenue">
                  {aproximado || variasMonedas ? "≈ " : ""}
                  {fmtMoney(total, g.moneda)} de {fmtMoney(g.objetivo, g.moneda)}
                </span>
                <span className="negrita">{pct}%</span>
              </div>
              <div
                className="progreso-pista"
                role="progressbar"
                aria-label={`Progreso de ${g.nombre}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
              >
                <div className="progreso-relleno" style={{ "--pct": `${pct}%` }} />
              </div>
              {(variasMonedas || g.cuenta) && (
                <p className="texto-chico texto-tenue meta-detalle">
                  {variasMonedas && <span>{partes.map((c) => fmtMoney(g.ahorrado[c], c)).join(" + ")}</span>}
                  {g.cuenta && (
                    <span>
                      <i className="ph ph-bank" aria-hidden="true" /> {g.cuenta}
                    </span>
                  )}
                </p>
              )}
              <div className="fila meta-acciones">
                <button type="button" className="btn btn-secondary" onClick={() => setMoviendo({ meta: g, sacar: false })}>
                  <i className="ph ph-plus" aria-hidden="true" />
                  Sumar aporte
                </button>
                {partes.length > 0 && (
                  <button type="button" className="btn btn-secondary" onClick={() => setMoviendo({ meta: g, sacar: true })}>
                    <i className="ph ph-minus" aria-hidden="true" />
                    Sacar
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  // El formulario de «nuevo»: directo en la pantalla si todavía no hay
  // ninguno (para arrancar); si ya hay, se abre con el botón en un diálogo.
  const formulario = (enDialogo) => (
    <form
      className={enDialogo ? "form" : "card form ancho-form"}
      onSubmit={agregar}
      noValidate
      aria-labelledby={enDialogo ? undefined : "titulo-nueva-meta"}
    >
      {!enDialogo && (
        <h2 className="card-kicker" id="titulo-nueva-meta">
          Nueva meta
        </h2>
      )}
      <Campo etiqueta="Nombre" error={v.visible("nombre")}>
        {(p) => (
          <input
            {...p}
            ref={nombreRef}
            className="input"
            value={form.nombre}
            onChange={(e) => campo("nombre", e.target.value)}
            onBlur={() => v.tocar("nombre")}
            placeholder="Ej: Vacaciones"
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
              placeholder="0"
            />
          )}
        </Campo>
        <Campo etiqueta="Moneda">
          {(p) => (
            <select {...p} className="input" value={form.moneda} onChange={(e) => campo("moneda", e.target.value)}>
              {["ARS", ...monedasActivas].map((m) => (
                <option key={m} value={m}>
                  {etiquetaMoneda(m)}
                </option>
              ))}
            </select>
          )}
        </Campo>
      </div>
      {opcionesCuenta.length > 0 && (
        <Campo etiqueta="De qué cuenta sale" ayuda="Al sumar un aporte se descuenta de esa cuenta.">
          {(p) => (
            <select {...p} className="input" value={form.cuenta} onChange={(e) => campo("cuenta", e.target.value)}>
              <option value="">La elijo al aportar</option>
              {opcionesCuenta.map((c) => (
                <option key={c.nombre} value={c.nombre}>
                  {c.nombre}
                </option>
              ))}
            </select>
          )}
        </Campo>
      )}
      {errorForm && (
        <MensajeError>{errorForm}</MensajeError>
      )}
      <button className="btn btn-primary" type="submit" disabled={enviando}>
        {enviando ? "Guardando…" : errorForm ? "Reintentar" : "Crear meta"}
      </button>
    </form>
  );

  const directo = !metas.cargando && lista.length === 0;
  const formSucio = JSON.stringify(form) !== JSON.stringify(VACIO);

  return (
    <div className="con-panel">
      {!directo && (
        <button
          type="button"
          className="btn btn-primary btn-alinear-inicio"
          onClick={() => {
            if (!formSucio) v.reiniciar();
            setAbierto(true);
          }}
        >
          <i className="ph ph-plus" aria-hidden="true" />
          Nueva meta
        </button>
      )}
      <div className="con-panel-principal">{contenido}</div>

      {directo && formulario(false)}
      {abierto && (
        <Dialog titulo="Nueva meta" onClose={() => setAbierto(false)} sucio={formSucio}>
          {formulario(true)}
        </Dialog>
      )}

      {editando && (
        <EditarMetaDialog
          meta={editando}
          otrosNombres={lista.filter((m) => m.nombre !== editando.nombre).map((m) => m.nombre)}
          cuentas={cuentas}
          monedasActivas={monedasActivas}
          onClose={() => setEditando(null)}
          onGuardado={onCambio}
        />
      )}

      {moviendo && (
        <MoverMetaDialog
          meta={moviendo.meta}
          sacar={moviendo.sacar}
          cuentas={cuentas}
          monedasActivas={monedasActivas}
          onConfirmar={mover}
          onClose={() => setMoviendo(null)}
        />
      )}
    </div>
  );
}
