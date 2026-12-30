import { useId, useMemo, useState } from "react";
import { confirmarGastoDeMail, confirmarTodosLosDeMails, descartarGastoDeMail, nuevoIdMovimiento } from "../api";
import { quitarCapturaMP, quitarCapturasMP, restaurarCapturasMP } from "../capturasMP";
import { agregarMovimiento, borrarMovimiento, editarMovimiento } from "../sinConexion";
import { useAvisos } from "../avisos";
import { useConfirmar } from "../confirmar";
import { playBorrar, playClick, playDeshacer, playError, playSuccess } from "../sounds";
import { fmtMoney, fmtFecha, iconoPorCategoria, parseMonto } from "../format";
import {
  ORDENES,
  RANGOS,
  RANGO_LOCAL,
  SIN_CUENTA,
  agruparPorDia,
  categoriasPresentes,
  colorDeCategoria,
  cuentaDe,
  cuentasPresentes,
  desdeHaceDias,
  horaCorta,
  nombreDia,
  ordenar,
  pasaMonto,
  saldosPorDia,
} from "../movimientos";
import { PERIODOS } from "../theme";
import Campo from "./Campo";
import Dialog from "./Dialog";
import InputMonto from "./InputMonto";
import EditarMovimientoDialog from "./EditarMovimientoDialog";
import { EtiquetaSinSubir } from "./EstadoConexion";
import { Cargando, ErrorEstado, SkeletonFilas, Vacio } from "./Estado";
import MensajeError from "./MensajeError";

const SIN_CATEGORIA = "Sin categoría";

// Para elegir varios en «A revisar».
function claveDe(t) {
  return t.idCaptura || (t.idMail ? `mail-${t.idMail}` : `${t.tipo}-${t.id || `${t.fecha}-${t.hora || ""}-${t.monto}-${t.descripcion || ""}`}`);
}

// Con qué se identifica la fila en la planilla (igual que EditarMovimientoDialog).
function criterioDe(t) {
  return {
    ...(t.id ? { id: t.id } : {}),
    ...(t.tipo === "gasto"
      ? { fecha: t.fecha, hora: t.hora, monto: t.monto }
      : { fecha: t.fecha, monto: t.monto, descripcion: t.descripcion }),
  };
}

function datosDe(t) {
  const { fecha, hora, monto, descripcion = "", categoria = "", cuenta } = t;
  return { fecha, ...(t.tipo === "gasto" ? { hora } : {}), monto, descripcion, categoria, cuenta };
}

function sinTipo({ tipo: _tipo, ...resto }) {
  return resto;
}

export default function MovimientosTab({
  gastos,
  ingresos,
  categorias,
  cuentas,
  monedaPorCuenta,
  cotizaciones,
  dias,
  onCambiarDias,
  onNuevo,
  onCambio,
  mailsActivos,
  revisandoMails,
  onRevisarMails,
  filtroInicial = "todos",
  cuentaInicial = null,
}) {
  const [filtro, setFiltro] = useState(filtroInicial);
  const [busqueda, setBusqueda] = useState("");
  const [categoriasElegidas, setCategoriasElegidas] = useState([]);
  const [cuentasElegidas, setCuentasElegidas] = useState(() => (cuentaInicial ? [cuentaInicial] : []));
  const [montoDesde, setMontoDesde] = useState("");
  const [montoHasta, setMontoHasta] = useState("");
  const [rangoLocal, setRangoLocal] = useState(null);
  const [orden, setOrden] = useState("recientes");
  const [viendoFiltros, setViendoFiltros] = useState(false);
  const [editando, setEditando] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [errorConfirmar, setErrorConfirmar] = useState("");
  // Elegir varios en «A revisar»: null = sin elegir; si no, las claves elegidas.
  const [elegidos, setElegidos] = useState(null);
  const [trabajando, setTrabajando] = useState("");
  const { avisar } = useAvisos();
  const confirmar = useConfirmar();
  const idOrden = useId();

  const combinados = useMemo(() => {
    const g = (gastos.data || []).map((x) => ({ ...x, tipo: "gasto" }));
    const i = (ingresos.data || []).map((x) => ({ ...x, tipo: "ingreso" }));
    return [...g, ...i];
  }, [gastos.data, ingresos.data]);

  // "3 días" se recorta acá; el resto ya viene recortado del backend.
  const rangoActivo = rangoLocal ?? dias;
  const enRango = useMemo(() => {
    if (!rangoLocal) return combinados;
    const desde = desdeHaceDias(rangoLocal);
    return combinados.filter((t) => (t.fecha || "") >= desde);
  }, [combinados, rangoLocal]);

  const cantidadARevisar = combinados.filter((t) => t.aRevisar).length;
  // Si ya no queda nada por revisar, el filtro vuelve a "Todos".
  const filtroActivo = filtro === "revisar" && cantidadARevisar === 0 ? "todos" : filtro;
  const eligiendo = filtroActivo === "revisar" && elegidos !== null;

  // Monto «desde/hasta»: vacío o mal escrito = sin límite.
  const leerMonto = (texto) => {
    const n = parseMonto(texto);
    return texto.trim() && n >= 0 ? n : null;
  };
  const desde = leerMonto(montoDesde);
  const hasta = leerMonto(montoHasta);
  const hayMonto = desde != null || hasta != null;
  // Si escribió el mismo número en los dos o los dio vuelta, igual funciona.
  const [minimo, maximo] = desde != null && hasta != null && desde > hasta ? [hasta, desde] : [desde, hasta];

  const textoBusqueda = busqueda.trim().toLowerCase();
  // La búsqueda mira descripción, categoría, cuenta y el monto (ej. «9000» o «9.000»).
  const numeroBusqueda = String(parseMonto(busqueda.trim()) || "");
  const pasaTipoYBusqueda = (t) => {
    if (filtroActivo === "revisar" && !t.aRevisar) return false;
    if (filtroActivo !== "todos" && filtroActivo !== "revisar" && t.tipo !== filtroActivo) return false;
    if (!textoBusqueda) return true;
    const textos = [t.descripcion, t.categoria, cuentaDe(t)].map((x) => (x || "").toLowerCase());
    if (textos.some((x) => x.includes(textoBusqueda))) return true;
    return !!numeroBusqueda && !t.sinMonto && String(Math.abs(Number(t.monto) || 0)).startsWith(numeroBusqueda);
  };
  const pasaCuenta = (t) => !cuentasElegidas.length || cuentasElegidas.includes(cuentaDe(t));
  const antesDeCategoria = enRango.filter((t) => pasaTipoYBusqueda(t) && pasaCuenta(t) && pasaMonto(t, minimo, maximo));
  // Las cuentas se ven siempre todas (las que tienen algo en el período), así
  // no saltan al elegir; más las elegidas aunque ya no tengan nada.
  const cuentasChips = [
    ...cuentasPresentes(enRango, cuentas),
    ...cuentasElegidas.filter((c) => !enRango.some((t) => cuentaDe(t) === c)),
  ];
  // Moneda para el «desde/hasta»: la de las cuentas elegidas si es una sola.
  const monedasElegidas = [...new Set(cuentasElegidas.map((c) => monedaPorCuenta[c] || "ARS"))];
  const monedaMonto = monedasElegidas.length === 1 ? monedasElegidas[0] : "ARS";
  // Los chips muestran las categorías que hay con los otros filtros puestos,
  // más las elegidas (para poder sacarlas aunque ya no tengan nada).
  const categoriasChips = [
    ...categoriasPresentes(antesDeCategoria),
    ...categoriasElegidas.filter((c) => !antesDeCategoria.some((t) => (t.categoria || SIN_CATEGORIA) === c)),
  ];
  const filtrados = ordenar(
    categoriasElegidas.length
      ? antesDeCategoria.filter((t) => categoriasElegidas.includes(t.categoria || SIN_CATEGORIA))
      : antesDeCategoria,
    orden,
    monedaPorCuenta,
    cotizaciones
  );
  const porFecha = orden === "recientes" || orden === "antiguos";
  // Con todos los movimientos que vinieron (no solo los filtrados): el saldo
  // de un día depende de todo lo que pasó después. Filtrando por cuentas, es
  // el saldo de esas cuentas nomás (en su moneda si son todas de la misma).
  const claveCuentas = cuentasElegidas.join("\n");
  const saldos = useMemo(() => {
    if (!claveCuentas) return saldosPorDia(combinados, cuentas, monedaPorCuenta, cotizaciones);
    const elegidas = claveCuentas.split("\n");
    const propias = (cuentas || []).filter((c) => elegidas.includes(c.nombre));
    const monedas = [...new Set(propias.map((c) => c.moneda || "ARS"))];
    return saldosPorDia(
      combinados.filter((t) => elegidas.includes(cuentaDe(t))),
      propias,
      monedaPorCuenta,
      cotizaciones,
      monedas.length === 1 ? monedas[0] : null,
    );
  }, [combinados, cuentas, monedaPorCuenta, cotizaciones, claveCuentas]);
  const monedaSaldo = (() => {
    const monedas = [...new Set((cuentas || []).filter((c) => cuentasElegidas.includes(c.nombre)).map((c) => c.moneda || "ARS"))];
    return monedas.length === 1 ? monedas[0] : "ARS";
  })();

  // Cuántos filtros hay puestos (para el número del botón «Filtros»).
  const cantidadFiltros =
    (filtroActivo !== "todos" ? 1 : 0) +
    categoriasElegidas.length +
    cuentasElegidas.length +
    (hayMonto ? 1 : 0) +
    (orden !== "recientes" ? 1 : 0) +
    (rangoLocal ? 1 : 0);

  function limpiarFiltros() {
    setFiltro("todos");
    setBusqueda("");
    setCategoriasElegidas([]);
    setCuentasElegidas([]);
    setMontoDesde("");
    setMontoHasta("");
    setOrden("recientes");
    setRangoLocal(null);
  }

  function alternarCategoria(c) {
    setCategoriasElegidas((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  }

  function alternarCuenta(c) {
    setCuentasElegidas((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  }

  function elegirRango(r) {
    if (r === RANGO_LOCAL) {
      setRangoLocal(RANGO_LOCAL);
      // El backend trae como mínimo 7 días: con eso alcanza para recortar 3.
      if (dias < RANGO_LOCAL) onCambiarDias(PERIODOS[0]);
      return;
    }
    setRangoLocal(null);
    if (r !== dias) onCambiarDias(r);
  }

  async function confirmarTodos() {
    const sinConfirmar = combinados.filter((t) => t.sinConfirmar && !t.sinMonto).length;
    const sinMonto = combinados.filter((t) => t.sinMonto).length;
    const aclaracion =
      (sinConfirmar > 0 ? ` ${sinConfirmar} sin confirmar se suman a tus gastos.` : "") +
      (sinMonto > 0 ? ` ${sinMonto === 1 ? "El que no tiene monto queda" : `Los ${sinMonto} sin monto quedan`} para que ${sinMonto === 1 ? "lo" : "los"} completes.` : "");
    if (!(await confirmar({ titulo: `¿Confirmar los ${cantidadARevisar} movimientos tal como están?`, texto: aclaracion.trim(), si: "Confirmar todos" }))) return;
    setConfirmando(true);
    setErrorConfirmar("");
    try {
      // Los de Mercado Pago esperan en este dispositivo: pasan a la fila de
      // subida (se ven al instante y se suben de fondo). Los de mails los
      // confirma la planilla de una.
      let deCapturas = 0;
      for (const t of combinados.filter((x) => x.idCaptura)) {
        const { fecha, hora, monto, descripcion, categoria, cuenta } = t;
        await agregarMovimiento("gasto", { fecha, hora, monto, descripcion, categoria, cuenta }, { deFondo: true });
        quitarCapturaMP(t.idCaptura);
        deCapturas++;
      }
      const hayDeMails = combinados.some((x) => x.aRevisar && !x.idCaptura);
      const deMails = hayDeMails ? await confirmarTodosLosDeMails() : { confirmados: 0 };
      const { sinMonto: faltan = 0, sinCuenta = 0 } = deMails;
      const confirmados = (deMails.confirmados || 0) + deCapturas;
      playSuccess();
      avisar(
        (confirmados === 1 ? "1 movimiento confirmado" : `${confirmados} movimientos confirmados`) +
          (faltan > 0 ? `. ${faltan === 1 ? "Falta el monto de 1" : `Falta el monto de ${faltan}`}` : "") +
          (sinCuenta > 0 ? `. ${sinCuenta === 1 ? "Queda 1" : `Quedan ${sinCuenta}`} para que elijas la cuenta` : "") +
          (faltan > 0 || sinCuenta > 0 ? "." : "")
      );
      setFiltro("todos");
      onCambio?.();
    } catch (err) {
      playError();
      setErrorConfirmar(err.message || "No se pudieron confirmar. Probá de nuevo.");
    } finally {
      setConfirmando(false);
    }
  }

  // --- Elegir varios en «A revisar» ---
  const elegibles = filtrados.filter((t) => t.aRevisar);
  const listaElegidos = eligiendo ? elegibles.filter((t) => elegidos.has(claveDe(t))) : [];
  const todosElegidos = eligiendo && elegibles.length > 0 && listaElegidos.length === elegibles.length;

  function empezarAElegir() {
    playClick();
    setErrorConfirmar("");
    setElegidos(new Set());
  }

  function dejarDeElegir() {
    setElegidos(null);
  }

  function alternarElegido(t) {
    const k = claveDe(t);
    setElegidos((prev) => {
      const nuevo = new Set(prev);
      if (nuevo.has(k)) nuevo.delete(k);
      else nuevo.add(k);
      return nuevo;
    });
  }

  function elegirTodos() {
    setElegidos(todosElegidos ? new Set() : new Set(elegibles.map(claveDe)));
  }

  // Cuenta para confirmar un gasto de mail sin confirmar sin abrirlo: la
  // suya si existe; si no, una de la moneda del mail o la primera
  // (igual que arranca el formulario).
  function cuentaPara(t) {
    if (cuentas?.some((c) => c.nombre === t.cuenta)) return t.cuenta;
    const moneda = t.moneda || "ARS";
    return cuentas?.find((c) => (c.moneda || "ARS") === moneda)?.nombre || cuentas?.[0]?.nombre || t.cuenta;
  }

  async function descartarElegidos() {
    const lista = listaElegidos;
    if (!lista.length) return;
    const capturas = lista.filter((t) => t.idCaptura);
    const otros = lista.filter((t) => !t.idCaptura);
    // Los de Mercado Pago se pueden deshacer; los de mails, no: ahí se pregunta.
    if (otros.length) {
      const n = lista.length;
      const seguro = await confirmar({
        titulo: n === 1 ? "¿Descartar el movimiento elegido?" : `¿Descartar los ${n} movimientos elegidos?`,
        texto: "No se van a sumar a tus gastos.",
        si: "Descartar",
        peligro: true,
      });
      if (!seguro) return;
    }
    setTrabajando("descartar");
    setErrorConfirmar("");
    let hechos = 0;
    try {
      if (capturas.length) {
        quitarCapturasMP(capturas.map((t) => t.idCaptura));
        hechos += capturas.length;
      }
      for (const t of otros) {
        if (t.sinConfirmar && t.idMail) await descartarGastoDeMail(t.idMail);
        else await borrarMovimiento(t.tipo, t, criterioDe(t));
        hechos++;
      }
      playBorrar();
      const texto = hechos === 1 ? "1 movimiento descartado" : `${hechos} movimientos descartados`;
      if (capturas.length && !otros.length) {
        const guardados = capturas.map(sinTipo);
        avisar(texto, "exito", {
          accion: "Deshacer",
          onAccion: () => {
            restaurarCapturasMP(guardados);
            playDeshacer();
            avisar(guardados.length === 1 ? "Listo, volvió" : `Listo, volvieron los ${guardados.length}`);
          },
        });
      } else avisar(texto);
      setElegidos(null);
      if (otros.length) onCambio?.();
    } catch (err) {
      playError();
      setErrorConfirmar(
        (hechos ? `Descarté ${hechos}, pero no pude con el resto. ` : "") +
          (err.message || "No se pudieron descartar. Probá de nuevo."),
      );
      setElegidos(new Set());
      if (hechos) onCambio?.();
    } finally {
      setTrabajando("");
    }
  }

  async function confirmarElegidos() {
    const lista = listaElegidos.filter((t) => !t.sinMonto);
    const sinMonto = listaElegidos.length - lista.length;
    if (!lista.length) {
      setErrorConfirmar("Los elegidos no tienen monto: tocalos de a uno para completarlo.");
      return;
    }
    setTrabajando("confirmar");
    setErrorConfirmar("");
    let hechos = 0;
    // Para deshacer los de Mercado Pago: el gasto nuevo y la captura como estaba.
    const deshacer = [];
    let soloCapturas = true;
    try {
      for (const t of lista) {
        if (t.idCaptura) {
          const datos = { ...datosDe(t), id: nuevoIdMovimiento() };
          await agregarMovimiento("gasto", datos, { deFondo: true });
          quitarCapturaMP(t.idCaptura);
          deshacer.push({ datos, captura: sinTipo(t) });
        } else {
          soloCapturas = false;
          if (t.sinConfirmar && t.idMail) await confirmarGastoDeMail(t.idMail, { ...datosDe(t), cuenta: cuentaPara(t) });
          else await editarMovimiento(t.tipo, t, criterioDe(t), datosDe(t));
        }
        hechos++;
      }
      playSuccess();
      const texto =
        (hechos === 1 ? "1 movimiento confirmado" : `${hechos} movimientos confirmados`) +
        (sinMonto ? `. ${sinMonto === 1 ? "Queda 1 sin monto" : `Quedan ${sinMonto} sin monto`} para completar.` : "");
      if (soloCapturas) {
        avisar(texto, "exito", {
          accion: "Deshacer",
          onAccion: async () => {
            try {
              for (const d of deshacer) {
                await borrarMovimiento("gasto", d.datos, criterioDe({ ...d.datos, tipo: "gasto" }));
              }
              restaurarCapturasMP(deshacer.map((d) => d.captura));
              playDeshacer();
              avisar("Listo, volvieron a «A revisar»");
              onCambio?.();
            } catch (err) {
              playError();
              avisar(err.message || "No pude deshacerlo. Borralos desde Movimientos.", "error");
            }
          },
        });
      } else avisar(texto);
      setElegidos(null);
      onCambio?.();
    } catch (err) {
      playError();
      setErrorConfirmar(
        (hechos ? `Confirmé ${hechos}, pero no pude con el resto. ` : "") +
          (err.message || "No se pudieron confirmar. Probá de nuevo."),
      );
      setElegidos(new Set());
      if (hechos) onCambio?.();
    } finally {
      setTrabajando("");
    }
  }

  const cargando = gastos.cargando || ingresos.cargando;
  const error = (gastos.error && !gastos.data) || (ingresos.error && !ingresos.data) ? gastos.error || ingresos.error : "";
  const periodoMasLargo = RANGOS[RANGOS.length - 1];

  function fila(t, esPrimera, conFecha) {
    // Gastos de mails sin confirmar: en la moneda del mail (Steam cobra en
    // dólares); sin monto si el mail no decía el precio.
    const monto = t.sinMonto ? "sin monto" : fmtMoney(t.monto, t.moneda || monedaPorCuenta[t.cuenta] || "ARS");
    const esIngreso = t.tipo === "ingreso";
    const hora = horaCorta(t.hora);
    // Lo que eligió en WhatsApp se ve ya en la fila, aunque falte confirmarlo.
    const elegidoEnWa = t.sinConfirmar && t.origenMail === "WhatsApp" ? t.sugerencia : null;
    const categoria = t.categoria || elegidoEnWa?.categoria || SIN_CATEGORIA;
    const cuentaFila = t.cuenta || elegidoEnWa?.cuenta || "";
    const cuando = conFecha ? [fmtFecha(t.fecha), hora].filter(Boolean).join(" · ") : hora;
    const elegible = eligiendo && t.aRevisar;
    const elegido = elegible && elegidos.has(claveDe(t));
    return (
      <button
        type="button"
        className={"movimiento mov-fila" + (t.guardando ? " mov-guardando" : "") + (elegible ? " mov-elegible" : "") + (elegido ? " mov-elegido" : "")}
        aria-busy={t.guardando || undefined}
        aria-pressed={elegible ? elegido : undefined}
        data-tour={esPrimera ? "primer-movimiento" : undefined}
        onClick={() => (elegible ? alternarElegido(t) : setEditando(t))}
        aria-label={`${elegible ? "Elegir" : t.aRevisar ? "Revisar" : "Editar"} ${esIngreso ? "ingreso" : "gasto"}${t.aRevisar ? (t.origenMail === "WhatsApp" ? " mandado por WhatsApp" : t.idCaptura ? " leído de Mercado Pago" : " detectado en tus mails") : ""}: ${t.descripcion || "sin descripción"}, ${categoria}, ${esIngreso ? "más" : "menos"} ${monto}, ${fmtFecha(t.fecha)}${hora ? ` a las ${hora}` : ""}${t.pendiente ? ", sin subir" : t.guardando ? ", guardando" : ""}`}
      >
        {elegible ? (
          <span className="mov-icono mov-check" aria-hidden="true">
            {elegido && <i className="ph ph-check" />}
          </span>
        ) : (
          <span className="mov-icono" style={{ "--mov-color": colorDeCategoria(categoria) }} aria-hidden="true">
            <i className={iconoPorCategoria(t.categoria)} />
          </span>
        )}
        <span className="movimiento-texto">
          <span className="movimiento-desc">{t.descripcion || "Sin descripción"}</span>
          <span className="texto-tenue texto-chico mov-detalle">
            {categoria}
            {cuentaFila ? ` · ${cuentaFila}` : ""}
          </span>
          {t.aRevisar && (
            <span className="tag tag-revisar">
              <i
                className={
                  t.origenMail === "WhatsApp"
                    ? "ph ph-whatsapp-logo"
                    : t.idCaptura
                      ? "ph ph-list-magnifying-glass"
                      : "ph ph-envelope-simple"
                }
                aria-hidden="true"
              />
              {t.sinConfirmar ? "Sin confirmar" : "A revisar"}
            </span>
          )}
          <EtiquetaSinSubir movimiento={t} />
        </span>
        <span className="mov-derecha">
          {t.sinMonto ? (
            <span className="pendiente-sin-monto">Sin monto</span>
          ) : (
            <span className={"movimiento-monto" + (esIngreso ? " es-ingreso" : "")}>
              {esIngreso ? "+" : "-"}
              {monto}
            </span>
          )}
          {cuando && <span className="texto-tenue texto-chico">{cuando}</span>}
        </span>
      </button>
    );
  }

  let contenido;
  if (cargando) {
    contenido = (
      <Cargando texto="Cargando movimientos…">
        <SkeletonFilas cantidad={6} />
      </Cargando>
    );
  } else if (error) {
    contenido = (
      <ErrorEstado
        mensaje={error}
        onReintentar={() => {
          gastos.recargar();
          ingresos.recargar();
        }}
      />
    );
  } else if (filtrados.length === 0) {
    contenido =
      textoBusqueda || categoriasElegidas.length || cuentasElegidas.length || hayMonto || filtroActivo !== "todos" ? (
        <Vacio
          icono="ph ph-funnel-x"
          texto={
            textoBusqueda
              ? `No hay movimientos con «${busqueda.trim()}».`
              : "No hay movimientos con estos filtros."
          }
        >
          <button type="button" className="btn btn-secondary" onClick={limpiarFiltros}>
            Sacar filtros
          </button>
        </Vacio>
      ) : (
        <Vacio texto={`No hay movimientos en los últimos ${rangoActivo} días.`}>
          {rangoActivo < periodoMasLargo && (
            <button type="button" className="btn btn-secondary" onClick={() => elegirRango(periodoMasLargo)}>
              Ver {periodoMasLargo} días
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onNuevo}>
            <i className="ph ph-plus" aria-hidden="true" />
            Cargar un movimiento
          </button>
        </Vacio>
      );
  } else if (porFecha) {
    contenido = (
      <div className="mov-dias">
        {agruparPorDia(filtrados).map((grupo, gi) => {
          const saldo = saldos?.[grupo.fecha];
          const idTitulo = `mov-dia-${grupo.fecha || "sin-fecha"}`;
          return (
            <section className="mov-dia" key={grupo.fecha || gi} aria-labelledby={idTitulo}>
              <header className="mov-dia-cabecera">
                <h2 className="mov-dia-titulo" id={idTitulo}>
                  {nombreDia(grupo.fecha)}
                </h2>
                {saldo !== undefined && (
                  <p className="mov-dia-saldo texto-tenue">Saldo del día {fmtMoney(saldo, monedaSaldo)}</p>
                )}
              </header>
              <ul className="lista">
                {grupo.movimientos.map((t, i) => (
                  <li key={t.id ? `${t.tipo}-${t.id}` : `${t.tipo}-${t.fecha}-${t.hora || ""}-${t.monto}-${i}`}>{fila(t, gi === 0 && i === 0, false)}</li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    );
  } else {
    contenido = (
      <ul className="lista">
        {filtrados.map((t, i) => (
          <li key={t.id ? `${t.tipo}-${t.id}` : `${t.tipo}-${t.fecha}-${t.hora || ""}-${t.monto}-${i}`}>{fila(t, i === 0, true)}</li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <div className="mov-barra">
        <Campo etiqueta="Buscar">
          {(p) => (
            <span className="mov-buscar">
              <i className="ph ph-magnifying-glass" aria-hidden="true" />
              <input
                {...p}
                className="input"
                type="search"
                placeholder="Buscar"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </span>
          )}
        </Campo>
        <button
          type="button"
          className={"btn btn-secondary mov-btn-filtros" + (cantidadFiltros ? " mov-btn-filtros--activo" : "")}
          onClick={() => setViendoFiltros(true)}
          aria-haspopup="dialog"
          aria-label={cantidadFiltros ? `Filtros, ${cantidadFiltros} puestos` : "Filtros"}
        >
          <i className="ph ph-sliders-horizontal" aria-hidden="true" />
          Filtros
          {cantidadFiltros > 0 && (
            <span className="mov-filtros-cantidad" aria-hidden="true">
              {cantidadFiltros}
            </span>
          )}
        </button>
        {mailsActivos && (
          <button
            type="button"
            className="btn btn-secondary btn-encabezado"
            onClick={onRevisarMails}
            disabled={revisandoMails}
            aria-label={revisandoMails ? "Revisando mails…" : "Revisar mails"}
            title="Revisar mails"
          >
            <i className={revisandoMails ? "ph ph-spinner mov-girando" : "ph ph-envelope-simple"} aria-hidden="true" />
          </button>
        )}
      </div>

      {filtroActivo === "revisar" && !eligiendo && (
        <div className="pila-chica">
          <div className="mov-revisar-acciones">
            <button type="button" className="btn btn-primary" onClick={confirmarTodos} disabled={confirmando}>
              <i className="ph ph-checks" aria-hidden="true" />
              {confirmando ? "Confirmando…" : `Confirmar todos (${cantidadARevisar})`}
            </button>
            <button type="button" className="btn btn-secondary" onClick={empezarAElegir} disabled={confirmando}>
              <i className="ph ph-check-square-offset" aria-hidden="true" />
              Elegir varios
            </button>
          </div>
          {errorConfirmar && <MensajeError>{errorConfirmar}</MensajeError>}
        </div>
      )}

      {eligiendo && (
        <div className="mov-eleccion" role="region" aria-label="Movimientos elegidos">
          <div className="mov-eleccion-cabeza">
            <p className="mov-eleccion-cuenta" aria-live="polite">
              {listaElegidos.length === 0
                ? "Tocá los que quieras"
                : listaElegidos.length === 1
                  ? "1 elegido"
                  : `${listaElegidos.length} elegidos`}
            </p>
            <button type="button" className="btn btn-texto" onClick={elegirTodos} disabled={!!trabajando}>
              {todosElegidos ? "Ninguno" : "Todos"}
            </button>
            <button type="button" className="btn btn-texto" onClick={dejarDeElegir} disabled={!!trabajando}>
              Listo
            </button>
          </div>
          <div className="mov-eleccion-botones">
            <button
              type="button"
              className="btn btn-secondary btn-peligro"
              onClick={descartarElegidos}
              disabled={!listaElegidos.length || !!trabajando}
            >
              <i className="ph ph-trash" aria-hidden="true" />
              {trabajando === "descartar" ? "Descartando…" : "Descartar"}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={confirmarElegidos}
              disabled={!listaElegidos.length || !!trabajando}
            >
              <i className="ph ph-check" aria-hidden="true" />
              {trabajando === "confirmar" ? "Confirmando…" : "Confirmar"}
            </button>
          </div>
          {errorConfirmar && <MensajeError>{errorConfirmar}</MensajeError>}
        </div>
      )}

      <p className="visualmente-oculto" aria-live="polite">
        {!cargando && !error ? `${filtrados.length} movimientos` : ""}
      </p>

      <section className="card mov-card" aria-label="Movimientos" aria-busy={gastos.actualizando || ingresos.actualizando || undefined}>
        {contenido}
      </section>

      {viendoFiltros && (
        <Dialog titulo="Filtros" onClose={() => setViendoFiltros(false)}>
          <div className="mov-filtros">
            <fieldset className="field mov-grupo">
              <legend>Mostrar</legend>
              <div className="chips" role="radiogroup" aria-label="Mostrar">
                {[
                  ["todos", "Todos", "ph ph-list"],
                  ["gasto", "Gastos", "ph ph-arrow-up-right"],
                  ["ingreso", "Ingresos", "ph ph-arrow-down-left"],
                  ...(cantidadARevisar > 0 ? [["revisar", `A revisar (${cantidadARevisar})`, "ph ph-envelope-simple"]] : []),
                ].map(([valor, texto, icono]) => (
                  <label className="chip-radio" key={valor}>
                    <input type="radio" name="filtro-mov" checked={filtroActivo === valor} onChange={() => {
                        setFiltro(valor);
                        setElegidos(null);
                      }} />
                    <i className={icono} aria-hidden="true" />
                    {texto}
                  </label>
                ))}
              </div>
            </fieldset>

            {cuentasChips.length > 1 && (
              <fieldset className="field mov-grupo">
                <legend>Cuentas</legend>
                <div className="chips" role="group" aria-label="Cuentas">
                  {cuentasChips.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="chip chip-cuenta"
                      aria-pressed={cuentasElegidas.includes(c)}
                      onClick={() => alternarCuenta(c)}
                    >
                      <i className={c === SIN_CUENTA ? "ph ph-question" : "ph ph-wallet"} aria-hidden="true" />
                      {c}
                      {c !== SIN_CUENTA && (monedaPorCuenta[c] || "ARS") !== "ARS" && (
                        <span className="chip-cuenta-moneda">{monedaPorCuenta[c]}</span>
                      )}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {categoriasChips.length > 0 && (
              <fieldset className="field mov-grupo">
                <legend>Categorías</legend>
                <div className="chips" role="group" aria-label="Categorías">
                  {categoriasChips.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="chip chip-categoria"
                      aria-pressed={categoriasElegidas.includes(c)}
                      onClick={() => alternarCategoria(c)}
                      style={{ "--mov-color": colorDeCategoria(c) }}
                    >
                      <i className={iconoPorCategoria(c === SIN_CATEGORIA ? "" : c)} aria-hidden="true" />
                      {c}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            <fieldset className="field mov-grupo">
              <legend>Monto</legend>
              <div className="mov-monto">
                <Campo etiqueta="Desde">
                  {(p) => (
                    <InputMonto {...p} moneda={monedaMonto} placeholder="0" value={montoDesde} onChange={setMontoDesde} />
                  )}
                </Campo>
                <Campo etiqueta="Hasta">
                  {(p) => (
                    <InputMonto {...p} moneda={monedaMonto} placeholder="Sin límite" value={montoHasta} onChange={setMontoHasta} />
                  )}
                </Campo>
              </div>
            </fieldset>

            <fieldset className="field mov-grupo">
              <legend>Período</legend>
              <div className="chips" role="group" aria-label="Período">
                {RANGOS.map((r) => (
                  <button key={r} type="button" className="chip" aria-pressed={rangoActivo === r} onClick={() => elegirRango(r)}>
                    {r} días
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="field">
              <label htmlFor={idOrden}>Ordenar</label>
              <select id={idOrden} className="input" value={orden} onChange={(e) => setOrden(e.target.value)}>
                {ORDENES.map(([valor, texto]) => (
                  <option key={valor} value={valor}>
                    {texto}
                  </option>
                ))}
              </select>
            </div>

            <div className="mov-filtros-acciones">
              {cantidadFiltros > 0 && (
                <button type="button" className="btn btn-secondary" onClick={limpiarFiltros}>
                  Sacar filtros
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={() => setViendoFiltros(false)}>
                Ver {filtrados.length === 1 ? "1 movimiento" : `${filtrados.length} movimientos`}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {editando && (
        <EditarMovimientoDialog
          movimiento={editando}
          tipo={editando.tipo}
          categorias={categorias}
          cuentas={cuentas}
          monedaPorCuenta={monedaPorCuenta}
          onClose={() => setEditando(null)}
          onGuardado={onCambio}
        />
      )}
    </>
  );
}
