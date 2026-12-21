import { useEffect, useMemo, useRef, useState } from "react";
import { nuevoIdMovimiento } from "../api";
import { agregarMovimiento } from "../sinConexion";
import { useAvisos } from "../avisos";
import { movimientosFrecuentes } from "../cargaRapida";
import { montoParaFormulario } from "../escanear";
import { fmtMoney, parseMonto } from "../format";
import { useValidacion } from "../hooks";
import { validarMovimiento, validarTransferencia } from "../validaciones";
import { playClick, playError, playSuccess } from "../sounds";
import { avisarAccionTour } from "../tour";
import Campo from "./Campo";
import CategoriaChips from "./CategoriaChips";
import Dialog from "./Dialog";
import EscanearTicket from "./EscanearTicket";
import Explicacion from "./Explicacion";
import { Cargando, ErrorEstado, Skeleton } from "./Estado";
import PrimeraCuenta from "./PrimeraCuenta";
import MensajeError from "./MensajeError";

// Es un dato que falta, no una falla: ahí no se ofrece «Avisar del error».
const FALTA_CUENTA = "Elegí de qué cuenta sale la plata.";

function fechaHoraActual() {
  const ahora = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return {
    fecha: `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-${pad(ahora.getDate())}`,
    hora: `${pad(ahora.getHours())}:${pad(ahora.getMinutes())}`,
  };
}

// "inicial" llega de un atajo o link (?nuevo=gasto&monto=…); "gastos" e
// "ingresos" son los ya cargados, para ofrecer los frecuentes de un toque.
// "cuentasEstado" ({ cargando, error, recargar }) distingue "todavía no
// llegaron" de "no tenés ninguna": sin cuentas no se puede guardar.
export default function NuevoMovimientoDialog({
  categorias,
  cuentas: cuentasProp,
  cuentasEstado,
  gastos,
  ingresos,
  inicial,
  monedaPorCuenta,
  onClose,
  onGuardado,
  onCuentaCreada,
  onMovimientos,
}) {
  const { avisar } = useAvisos();
  // La cuenta recién creada desde acá se usa ya, sin esperar la recarga.
  const [cuentaNueva, setCuentaNueva] = useState(null);
  const cuentas = cuentasProp?.length ? cuentasProp : cuentaNueva ? [cuentaNueva] : cuentasProp;
  const cuentaTarjeta = (cuentas || []).find((c) => c.esTarjeta) || null;
  const primeraNoTarjeta = (cuentas || []).find((c) => !c.esTarjeta) || null;
  const [tipo, setTipo] = useState(inicial?.tipo || "gasto");
  const [form, setForm] = useState(() => ({
    ...fechaHoraActual(),
    monto: inicial?.monto || "",
    descripcion: inicial?.descripcion || "",
    // Las categorías pueden no haber llegado todavía (el atajo abre el
    // formulario apenas carga la app): el chip se marca solo cuando llegan.
    categoria: inicial?.categoria || "",
    cuenta: (cuentaTarjeta || primeraNoTarjeta)?.nombre || "",
    cuentaDestino: "",
  }));
  const frecuentes = useMemo(
    () => movimientosFrecuentes(tipo === "gasto" ? gastos : ingresos),
    [tipo, gastos, ingresos],
  );
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  // Si falla y se toca Guardar otra vez con los mismos datos, va el mismo ID:
  // si el primer intento sí había llegado, no se carga dos veces. Si cambiaste
  // algo, es otro movimiento y lleva ID nuevo.
  const ultimoEnvio = useRef({ datos: "", id: "" });
  // Una transferencia es un gasto y un ingreso a la vez: dos IDs propios,
  // mismo mecanismo de "no lo subas dos veces" que un movimiento solo.
  const ultimoEnvioTransferencia = useRef({ datos: "", idGasto: "", idIngreso: "" });
  const esTransferencia = tipo === "transferencia";
  const monedaDeCuenta = (nombre) => cuentas?.find((c) => c.nombre === nombre)?.moneda || "ARS";
  // Para transferir hacen falta dos cuentas de la misma moneda (de dólares a
  // pesos habría que convertir, y no es lo que pidió esto).
  const cuentasDestinoPosibles = esTransferencia
    ? (cuentas || []).filter((c) => c.nombre !== form.cuenta && c.moneda === monedaDeCuenta(form.cuenta))
    : [];
  const v = useValidacion(
    form,
    (f) =>
      esTransferencia
        ? validarTransferencia({ ...f, cuentaOrigen: f.cuenta, cuentaDestino: f.cuentaDestino })
        : validarMovimiento(f, tipo === "gasto"),
  );

  // Un ingreso manual casi nunca entra directo a la tarjeta (la pensión, la
  // única plata que sí llega ahí, se carga sola por mail) — si cambiás a
  // "Ingreso" y hay otra cuenta, arrancamos ahí en vez de dejar "Cuscatlán"
  // puesto por inercia, que fue justo lo que pasó con el regalo de cumple
  // que quedó mal taggeado.
  useEffect(() => {
    const preferida = tipo === "ingreso" || tipo === "transferencia"
      ? primeraNoTarjeta || cuentaTarjeta
      : cuentaTarjeta || primeraNoTarjeta;
    if (preferida) campo("cuenta", preferida.nombre);
    if (tipo !== "transferencia") campo("cuentaDestino", "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo]);

  // Si las cuentas llegan después de abrir el formulario, se elige una.
  useEffect(() => {
    if (form.cuenta || !cuentas?.length) return;
    const preferida = tipo === "ingreso" || tipo === "transferencia" ? primeraNoTarjeta || cuentaTarjeta : cuentaTarjeta || primeraNoTarjeta;
    if (preferida) campo("cuenta", preferida.nombre);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cuentas]);

  // La cuenta a la que va la plata se elige sola (la primera distinta y de
  // la misma moneda que la de origen); si cambiás la de origen y la elegida
  // deja de servir (otra moneda, o es la misma), se vuelve a elegir.
  useEffect(() => {
    if (!esTransferencia) return;
    const sigueSirviendo = cuentasDestinoPosibles.some((c) => c.nombre === form.cuentaDestino);
    if (!sigueSirviendo) campo("cuentaDestino", cuentasDestinoPosibles[0]?.nombre || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esTransferencia, form.cuenta, cuentas]);

  function campo(nombre, valor) {
    setForm((f) => ({ ...f, [nombre]: valor }));
  }

  function cuentaCreada(cuenta) {
    setCuentaNueva(cuenta);
    campo("cuenta", cuenta.nombre);
    avisar(`Cuenta «${cuenta.nombre}» creada. Ahora anotá el movimiento.`);
    onCuentaCreada?.();
  }

  // Un toque en un frecuente completa monto, descripción, categoría y cuenta;
  // la fecha y la hora quedan en ahora. Después se toca Guardar.
  function usarFrecuente(fr) {
    playClick();
    const existeCuenta = (cuentas || []).some((c) => c.nombre === fr.cuenta);
    setForm((f) => ({
      ...f,
      monto: String(fr.monto),
      descripcion: fr.descripcion,
      categoria: fr.categoria,
      cuenta: existeCuenta ? fr.cuenta : f.cuenta,
    }));
  }

  // Lo leído de un ticket pisa solo lo que se encontró. Si ya cargaste
  // antes algo en ese comercio, se usa la misma categoría.
  function usarTicket(r) {
    const nombre = (r.comercio || "").toLowerCase();
    const anterior = nombre
      ? (gastos || [])
          .filter((g) => g.categoria && String(g.descripcion || "").trim().toLowerCase() === nombre)
          .sort((a, b) => `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`))[0]
      : null;
    setForm((f) => ({
      ...f,
      monto: r.monto ? montoParaFormulario(r.monto) : f.monto,
      descripcion: r.comercio || f.descripcion,
      fecha: r.fecha || f.fecha,
      hora: r.fecha && r.hora ? r.hora : f.hora,
      categoria: anterior?.categoria || f.categoria,
    }));
  }

  function esElegido(fr) {
    return form.descripcion === fr.descripcion && form.categoria === fr.categoria && parseMonto(form.monto) === Number(fr.monto);
  }

  // Una transferencia se carga como un gasto en la cuenta de origen y un
  // ingreso en la de destino, los dos con la misma fecha/hora/monto y la
  // categoría "Transferencia" (para no mezclarse con gastos o ingresos
  // reales en los reportes). Las dos van "de fondo", como un movimiento
  // nuevo cualquiera.
  async function enviarTransferencia() {
    const monto = parseMonto(form.monto);
    const descripcion = form.descripcion.trim();
    const comun = { fecha: form.fecha, monto, categoria: "Transferencia" };
    const datos = JSON.stringify({ ...comun, descripcion, origen: form.cuenta, destino: form.cuentaDestino });
    if (ultimoEnvioTransferencia.current.datos !== datos) {
      ultimoEnvioTransferencia.current = { datos, idGasto: nuevoIdMovimiento(), idIngreso: nuevoIdMovimiento() };
    }
    const { idGasto, idIngreso } = ultimoEnvioTransferencia.current;
    const [{ enCola: enColaGasto }, { enCola: enColaIngreso }] = await Promise.all([
      agregarMovimiento(
        "gasto",
        { ...comun, hora: form.hora, descripcion: descripcion || `Transferencia a ${form.cuentaDestino}`, cuenta: form.cuenta, id: idGasto },
        { deFondo: true },
      ),
      agregarMovimiento(
        "ingreso",
        { ...comun, descripcion: descripcion || `Transferencia de ${form.cuenta}`, cuenta: form.cuentaDestino, id: idIngreso },
        { deFondo: true },
      ),
    ]);
    return { enCola: enColaGasto || enColaIngreso };
  }

  async function submit(e) {
    e.preventDefault();
    if (!v.intentar()) return;
    if (!form.cuenta) {
      setError(FALTA_CUENTA);
      return;
    }
    setEnviando(true);
    setError("");
    try {
      let enCola = false;
      if (esTransferencia) {
        ({ enCola } = await enviarTransferencia());
      } else {
        const payload = {
          fecha: form.fecha,
          hora: form.hora,
          monto: parseMonto(form.monto),
          descripcion: form.descripcion.trim(),
          // Un link de carga rápida puede traer una categoría que no existe
          // (?cat=…): sin chip marcado, se guarda sin categoría.
          categoria: Array.isArray(categorias) && !categorias.includes(form.categoria) ? "" : form.categoria,
        };
        // El backend acredita/descuenta solo de la cuenta elegida (o la deja
        // como "Cuscatlán" si no hay otra cuenta) en la misma llamada.
        const datos = JSON.stringify({ tipo, ...payload, cuenta: form.cuenta });
        if (ultimoEnvio.current.datos !== datos) ultimoEnvio.current = { datos, id: nuevoIdMovimiento() };
        const id = ultimoEnvio.current.id;
        // Sin conexión queda en el dispositivo y se sube solo cuando vuelve.
        ({ enCola } = await agregarMovimiento(tipo, { ...payload, cuenta: form.cuenta, id }, { deFondo: true }));
      }
      playSuccess();
      const guardado = esTransferencia ? "Transferencia guardada" : tipo === "gasto" ? "Gasto guardado" : "Ingreso guardado";
      avisar(enCola ? `${guardado}. Se sube cuando vuelva internet.` : guardado);
      onGuardado?.(tipo);
      onClose();
      avisarAccionTour("movimiento-creado");
    } catch (err) {
      playError();
      setError(err.message || "No se pudo guardar el movimiento. Probá de nuevo.");
      setEnviando(false);
    }
  }

  const sucio = form.monto !== "" || form.descripcion !== "";

  if (!cuentas?.length) {
    let contenido;
    if (cuentasEstado?.cargando || (!cuentas && !cuentasEstado?.error)) {
      contenido = (
        <Cargando texto="Cargando tus cuentas…">
          <div className="pila-chica">
            <Skeleton ancho="40%" />
            <Skeleton variante="boton" />
            <Skeleton ancho="60%" />
          </div>
        </Cargando>
      );
    } else if (!cuentas) {
      contenido = <ErrorEstado mensaje={cuentasEstado.error} onReintentar={cuentasEstado.recargar} />;
    } else {
      contenido = <PrimeraCuenta onCreada={cuentaCreada} onCancelar={onClose} />;
    }
    return (
      <Dialog titulo="Nuevo movimiento" onClose={onClose}>
        {contenido}
      </Dialog>
    );
  }

  return (
    <Dialog titulo="Nuevo movimiento" onClose={onClose} sucio={sucio && !enviando}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="seg" role="radiogroup" aria-label="Tipo de movimiento">
          <label className="seg-opt">
            <input type="radio" name="tipo-mov" checked={tipo === "gasto"} onChange={() => setTipo("gasto")} />
            Gasto
          </label>
          <label className="seg-opt">
            <input type="radio" name="tipo-mov" checked={tipo === "ingreso"} onChange={() => setTipo("ingreso")} />
            Ingreso
          </label>
          <label className="seg-opt">
            <input type="radio" name="tipo-mov" checked={esTransferencia} onChange={() => setTipo("transferencia")} />
            Transferir
          </label>
        </div>

        {tipo === "gasto" && <EscanearTicket onLeido={usarTicket} onMovimientos={onMovimientos} />}

        {!esTransferencia && frecuentes.length > 0 && (
          <fieldset className="field">
            <legend className="titulo-con-info">
              {tipo === "gasto" ? "Tus gastos frecuentes" : "Tus ingresos frecuentes"}
              <Explicacion texto="Tocá uno para completar el formulario y después «Guardar»." etiqueta="Cómo usar los frecuentes" />
            </legend>
            {/* Una sola fila que se desliza: así el monto queda a la vista. */}
            <div className="chips chips-desliza">
              {frecuentes.map((fr) => (
                <button
                  type="button"
                  key={`${fr.descripcion}|${fr.categoria}`}
                  className="chip chip-frecuente"
                  aria-pressed={esElegido(fr)}
                  onClick={() => usarFrecuente(fr)}
                >
                  <i className="ph ph-lightning" aria-hidden="true" />
                  {fr.descripcion}
                  <span className="chip-frecuente-monto">{fmtMoney(fr.monto, monedaPorCuenta?.[fr.cuenta] || "ARS")}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <Campo etiqueta="Monto" error={v.visible("monto")}>
          {(p) => (
            <input
              {...p}
              data-autofocus
              className="input input-monto"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={form.monto}
              onChange={(e) => campo("monto", e.target.value)}
              onBlur={() => v.tocar("monto")}
            />
          )}
        </Campo>

        {!esTransferencia && (
          <CategoriaChips categorias={categorias} valor={form.categoria} onChange={(c) => campo("categoria", c)} />
        )}

        <Campo etiqueta="Descripción (opcional)">
          {(p) => (
            <input
              {...p}
              className="input"
              type="text"
              placeholder={esTransferencia ? "Ej: Ahorro del mes" : "Ej: Supermercado"}
              value={form.descripcion}
              onChange={(e) => campo("descripcion", e.target.value)}
            />
          )}
        </Campo>

        {cuentas.length > 0 && !esTransferencia && (
          <Campo etiqueta="Cuenta">
            {(p) => (
              <select {...p} className="input" value={form.cuenta} onChange={(e) => campo("cuenta", e.target.value)}>
                {cuentas.map((c) => (
                  <option key={c.nombre} value={c.nombre}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            )}
          </Campo>
        )}

        {esTransferencia && (
          <div className="fila-2">
            <Campo etiqueta="Desde">
              {(p) => (
                <select {...p} className="input" value={form.cuenta} onChange={(e) => campo("cuenta", e.target.value)}>
                  {cuentas.map((c) => (
                    <option key={c.nombre} value={c.nombre}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              )}
            </Campo>
            <Campo
              etiqueta="Hacia"
              error={v.visible("cuentaDestino")}
              ayuda={
                cuentasDestinoPosibles.length === 0
                  ? "No tenés otra cuenta en la misma moneda. Creá una desde Cuentas para poder transferir."
                  : undefined
              }
            >
              {(p) => (
                <select
                  {...p}
                  className="input"
                  value={form.cuentaDestino}
                  onChange={(e) => campo("cuentaDestino", e.target.value)}
                  onBlur={() => v.tocar("cuentaDestino")}
                >
                  <option value="" disabled>
                    Elegí una cuenta
                  </option>
                  {cuentasDestinoPosibles.map((c) => (
                    <option key={c.nombre} value={c.nombre}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              )}
            </Campo>
          </div>
        )}

        <div className="fila-2">
          <Campo etiqueta="Fecha" error={v.visible("fecha")}>
            {(p) => (
              <input
                {...p}
                className="input"
                type="date"
                value={form.fecha}
                onChange={(e) => campo("fecha", e.target.value)}
                onBlur={() => v.tocar("fecha")}
              />
            )}
          </Campo>
          {(tipo === "gasto" || esTransferencia) && (
            <Campo etiqueta="Hora" error={v.visible("hora")}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  type="time"
                  value={form.hora}
                  onChange={(e) => campo("hora", e.target.value)}
                  onBlur={() => v.tocar("hora")}
                />
              )}
            </Campo>
          )}
        </div>

        {error && (
          <MensajeError avisable={error !== FALTA_CUENTA}>{error}</MensajeError>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={enviando}>
            {enviando ? "Guardando…" : error ? "Reintentar" : "Guardar"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
