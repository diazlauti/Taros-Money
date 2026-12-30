import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getSaldo,
  getResumen,
  getGastos,
  getCategorias,
  getIconosCategorias,
  guardarIconoCategoria,
  renombrarCategoria,
  agregarCategoria,
  borrarCategoria,
  getIngresos,
  getCuentas,
  getMetas,
  getSuscripciones,
  getServicios,
  getTendencia,
  getMonedas,
  guardarCotizacionesAuto,
  getUrlPlanilla,
  getConfigMails,
  guardarModoMails,
  activarMails,
  revisarMails,
  mailsDisponible,
  idDePlanilla,
} from "./api";
import { NAV_ITEMS, seccionDelMenu } from "./theme";
import { fmtFecha, fmtMoney, mapaMonedas } from "./format";
import { cotizacionesParaGuardar, registrarMonedasPropias, resolverCotizaciones, traerCotizaciones } from "./monedas";
import { iconoDeCategoria, registrarIconos } from "./iconos";
import { registrarCategorias } from "./movimientos";
import { notificar } from "./notificaciones";
import { ahoraArgentina, diasMailsGuardados, guardarDiasMails, ultimaRevisionMails } from "./revisionMails";
import { avisarServiciosUrgentes } from "./recordatorios";
import { serviciosConEstado } from "./servicios";
import { useSeccion } from "./hooks";
import { agregarCapturasMP, useCapturasMP } from "./capturasMP";
import {
  aplicarCola,
  aplicarColaACuentas,
  hayConexion,
  leerCola,
  limpiarSubidos,
  pendientesDeSubir,
  subirCola,
  estaSubiendo,
  reintentarCambio,
  useCola,
  useConexion,
  useSubiendo,
} from "./sinConexion";
import { useConfirmar } from "./confirmar";
import EstadoConexion from "./components/EstadoConexion";
import { useAvisos } from "./avisos";
import { playChime, playClick, playError, playSuccess, playTic, sonidoHabilitado, toggleSonido } from "./sounds";
import { Sidebar, BottomNav, Insignia } from "./components/Layout";
import NotificacionesDialog from "./components/NotificacionesDialog";
import Explicacion from "./components/Explicacion";
import { armarPendientes, leerVistas, marcarVistas } from "./bandeja";
import { NOVEDADES } from "./novedades";
import ReporteErrores from "./components/ReporteErrores";
import ResumenTab from "./components/ResumenTab";
import MovimientosTab from "./components/MovimientosTab";
import CuentasTab from "./components/CuentasTab";
import MetasTab from "./components/MetasTab";
import RecurrentesTab from "./components/RecurrentesTab";
import ServiciosTab from "./components/ServiciosTab";
import ReportesTab from "./components/ReportesTab";
import ConfiguracionTab from "./components/ConfiguracionTab";
import NuevoMovimientoDialog from "./components/NuevoMovimientoDialog";
import Tour from "./components/Tour";
import { tourVisto } from "./tour";
import { leerNuevoDeUrl, leerVerDeUrl, limpiarNuevoDeUrl } from "./cargaRapida";
import InstalarAppDialog from "./components/InstalarAppDialog";
import CalculadoraTab from "./components/CalculadoraTab";

// «jueves, 29 de octubre» debajo del título, en la compu.
const FECHA_DE_HOY = new Intl.DateTimeFormat("es-AR", { weekday: "long", day: "numeric", month: "long" });

export default function PanelPrincipal({ tema, onCambiarTema, onCerrarSesion }) {
  const [sonido, setSonido] = useState(sonidoHabilitado);
  // Si se abrió tocando un aviso del celu (?ver=…), arranca en esa sección.
  const [verInicial] = useState(leerVerDeUrl);
  const [activeTab, setActiveTab] = useState(() =>
    verInicial === "revisar" ? "movimientos" : verInicial || "resumen",
  );
  // Qué grupo de Configuración abrir al llegar desde otra sección.
  const [grupoConfig, setGrupoConfig] = useState(null);
  const olvidarGrupoConfig = useCallback(() => setGrupoConfig(null), []);
  function irAConfiguracion(grupo) {
    setGrupoConfig(grupo);
    setActiveTab("configuracion");
  }
  const [dias, setDias] = useState(30);
  // Si se entró por un atajo del ícono o un link (?nuevo=gasto&monto=…), se
  // abre directo el formulario completo y el recorrido queda para otra vez.
  const [inicialNuevo, setInicialNuevo] = useState(leerNuevoDeUrl);
  const [dialogOpen, setDialogOpen] = useState(() => inicialNuevo !== null);
  // El recorrido aparece solo la primera vez; después se abre desde Configuración.
  const [tourAbierto, setTourAbierto] = useState(() => !tourVisto() && inicialNuevo === null);
  // Abierto a mano desde Configuración: ahí sí se puede saltear.
  const [tourDesdeConfig, setTourDesdeConfig] = useState(false);
  const [guiaInstalarAbierta, setGuiaInstalarAbierta] = useState(false);
  // Qué notificaciones ya se vieron en este dispositivo. Al abrir el panel se
  // guarda una copia para marcar con «Nuevo» lo que no se había visto.
  const [vistas, setVistas] = useState(leerVistas);
  const [notisAbiertas, setNotisAbiertas] = useState(null);

  useEffect(() => {
    if (inicialNuevo || verInicial) limpiarNuevoDeUrl();
  }, [inicialNuevo, verInicial]);

  // El tercer dato es con qué nombre se guarda la copia en el dispositivo
  // (para abrir al instante y sin internet).
  const saldo = useSeccion(getSaldo, [], "saldo");
  const resumen = useSeccion(() => getResumen(dias), [dias], `resumen-${dias}`);
  const gastosPlanilla = useSeccion(() => getGastos(dias), [dias], `gastos-${dias}`);
  const ingresosPlanilla = useSeccion(() => getIngresos(dias), [dias], `ingresos-${dias}`);
  const categorias = useSeccion(getCategorias, [], "categorias");
  const iconosCategorias = useSeccion(getIconosCategorias, [], "iconos");
  const cuentasPlanilla = useSeccion(getCuentas, [], "cuentas");
  const metas = useSeccion(getMetas, [], "metas");
  const suscripciones = useSeccion(getSuscripciones, [], "suscripciones");
  const servicios = useSeccion(getServicios, [], "servicios");
  const tendencia = useSeccion(() => getTendencia(6), [], "tendencia");
  const monedas = useSeccion(getMonedas, [], "monedas");
  const cotizacionesHoy = useSeccion(traerCotizaciones, [], "cotizaciones");
  const urlPlanilla = useSeccion(getUrlPlanilla, [], "planilla");
  const configMails = useSeccion(
    () => (mailsDisponible() ? getConfigMails() : Promise.resolve(null)),
    [],
    "config-mails",
  );

  // Lo cargado sin conexión (o que todavía no se subió) ya se ve en las
  // listas y en los saldos, marcado como «Sin subir».
  const cola = useCola();
  const gastosVista = useMemo(
    () => aplicarCola(gastosPlanilla.data, cola, "gasto", gastosPlanilla.pedidoEn),
    [gastosPlanilla.data, gastosPlanilla.pedidoEn, cola],
  );
  const ingresosVista = useMemo(
    () => aplicarCola(ingresosPlanilla.data, cola, "ingreso", ingresosPlanilla.pedidoEn),
    [ingresosPlanilla.data, ingresosPlanilla.pedidoEn, cola],
  );
  const cuentasVista = useMemo(
    () => aplicarColaACuentas(cuentasPlanilla.data, cola, cuentasPlanilla.pedidoEn),
    [cuentasPlanilla.data, cuentasPlanilla.pedidoEn, cola],
  );
  // Lo leído de una captura o resumen de Mercado Pago espera en «A revisar»
  // (guardado en este dispositivo hasta que lo confirmás).
  const capturasMP = useCapturasMP();
  const gastosConCapturas = useMemo(
    () => (gastosVista && capturasMP.length ? [...capturasMP, ...gastosVista] : gastosVista),
    [gastosVista, capturasMP],
  );
  const gastos = { ...gastosPlanilla, data: gastosConCapturas };
  const ingresos = { ...ingresosPlanilla, data: ingresosVista };
  const cuentas = { ...cuentasPlanilla, data: cuentasVista };

  // Lo ya subido sale de la fila cuando las listas nuevas lo traen.
  const pedidoMasViejo = Math.min(gastosPlanilla.pedidoEn, ingresosPlanilla.pedidoEn, cuentasPlanilla.pedidoEn);
  useEffect(() => {
    if (pedidoMasViejo) limpiarSubidos(pedidoMasViejo);
  }, [pedidoMasViejo]);

  // Si una recarga falla pero ya había datos en pantalla, se siguen mostrando
  // los anteriores y se avisa (antes no se enteraba nadie). Sin internet no:
  // para eso está el cartel de arriba.
  const { avisar } = useAvisos();
  const erroresConDatos = [saldo, resumen, gastos, ingresos, cuentas, metas, suscripciones, servicios, tendencia]
    .filter((s) => s.error && s.data !== null && !s.sinRed)
    .map((s) => s.error);
  const primerError = erroresConDatos[0] || "";
  useEffect(() => {
    if (primerError) avisar(`No se pudo actualizar: ${primerError}`, "error");
  }, [primerError, avisar]);

  // Al abrir la app, si dio permiso, avisa con una notificación los servicios
  // vencidos o que vencen pronto (una vez por día).
  useEffect(() => {
    if (servicios.data) avisarServiciosUrgentes(serviciosConEstado(servicios.data));
  }, [servicios.data]);

  // Única fuente de verdad para "en qué moneda está cada cuenta".
  const monedaPorCuenta = useMemo(() => mapaMonedas(cuentas.data), [cuentas.data]);

  // Con cuánto se pasa cada moneda a pesos: la automática de hoy si llegó, si
  // no la fija o la última guardada.
  const configMonedas = monedas.data?.monedas;
  // Monedas propias e íconos elegidos: se registran antes de dibujar, así
  // cualquier monto o categoría de la app los usa.
  registrarMonedasPropias(configMonedas);
  registrarIconos(iconosCategorias.data?.iconos);
  registrarCategorias(categorias.data);
  const cotizaciones = useMemo(
    () => resolverCotizaciones(configMonedas, cotizacionesHoy.data),
    [configMonedas, cotizacionesHoy.data],
  );

  // Si la cotización automática de hoy es distinta de la guardada, se la pasa
  // al backend para que el resumen por categoría y la tendencia usen la misma.
  const ultimaGuardada = useRef("");
  useEffect(() => {
    if (!configMonedas || monedas.data?.sinConfigurar || !cotizacionesHoy.data) return;
    const cambios = cotizacionesParaGuardar(configMonedas, cotizacionesHoy.data);
    const clave = JSON.stringify(cambios);
    if (clave === "{}" || clave === ultimaGuardada.current) return;
    ultimaGuardada.current = clave;
    guardarCotizacionesAuto(cambios)
      .then(() => {
        // La cotización guardada solo cambia los totales del backend si alguna
        // cuenta está en esa moneda; si no, no hace falta volver a pedir nada.
        // (Monedas no se vuelve a pedir: la app ya usa la cotización de hoy.)
        const usaAlguna = Object.values(monedaPorCuenta).some((m) => m in cambios);
        if (cuentas.data && !usaAlguna) return;
        resumen.recargar();
        tendencia.recargar();
      })
      .catch(() => {
        /* sin drama: se reintenta la próxima vez que se abra la app */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configMonedas, cotizacionesHoy.data]);

  // La cotización cambia durante el día y la app instalada queda abierta días
  // enteros: se vuelve a pedir cada 15 minutos mientras se ve la app, y al
  // volver a ella si pasaron más de 10. El efecto de arriba la guarda si cambió.
  const ultimaCotizacion = useRef(Date.now());
  const recargarCotizaciones = cotizacionesHoy.recargar;
  useEffect(() => {
    const refrescar = (minimoMs) => {
      if (document.visibilityState !== "visible" || Date.now() - ultimaCotizacion.current < minimoMs) return;
      ultimaCotizacion.current = Date.now();
      recargarCotizaciones();
    };
    const intervalo = setInterval(() => refrescar(14 * 60 * 1000), 15 * 60 * 1000);
    const alVolver = () => refrescar(10 * 60 * 1000);
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alVolver);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alVolver);
    };
  }, [recargarCotizaciones]);

  const recargarTodo = useCallback(() => {
    saldo.recargar();
    resumen.recargar();
    gastos.recargar();
    ingresos.recargar();
    cuentas.recargar();
    metas.recargar();
    suscripciones.recargar();
    servicios.recargar();
    tendencia.recargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saldo, resumen, gastos, ingresos, cuentas, metas, suscripciones, servicios, tendencia]);

  // Después de cargar, editar o borrar un movimiento: solo lo que depende de
  // los movimientos (metas, servicios y suscripciones no cambian). Con un gasto
  // nuevo no hace falta pedir los ingresos, y al revés.
  const recargarMovimientos = useCallback(
    (tipo) => {
      saldo.recargar();
      resumen.recargar();
      cuentas.recargar();
      tendencia.recargar();
      if (tipo !== "ingreso") gastos.recargar();
      if (tipo !== "gasto") ingresos.recargar();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [saldo, resumen, gastos, ingresos, cuentas, tendencia],
  );

  // --- Sin conexión: subir lo que quedó esperando ---
  const conectado = useConexion();
  const subiendo = useSubiendo();
  const confirmar = useConfirmar();
  // Lo que se está guardando de fondo (recién cargado) no cuenta como «sin
  // subir» mientras no falle.
  const sinSubir = pendientesDeSubir(cola).filter((op) => !op.deFondo || op.error);
  const conErrorAlSubir = sinSubir.filter((op) => op.error).length;

  const subirPendientes = useCallback(async () => {
    const { subidos, subidosDeFondo = 0, fallidos } = await subirCola();
    if (subidos + subidosDeFondo > 0) recargarMovimientos();
    if (subidos > 0) {
      playSuccess();
      avisar(
        subidos === 1
          ? "Se subió 1 movimiento que estaba sin subir"
          : `Se subieron ${subidos} movimientos que estaban sin subir`,
      );
    }
    // Un cambio guardado de fondo que Google rechazó ya volvió a como estaba:
    // se avisa con «Reintentar» (lo vuelve a mandar igual).
    fallidos
      .filter((f) => f.revertido)
      .forEach((f) => {
        playError();
        avisar(
          `No se pudo guardar el cambio de «${f.cambios?.descripcion || f.criterio?.descripcion || "un movimiento"}»: ${String(f.error).replace(/\.?$/, ".")} Lo dejamos como estaba.`,
          "error",
          { accion: "Reintentar", onAccion: () => reintentarCambio(f) },
        );
      });
    const trabados = fallidos.filter((f) => !f.revertido);
    if (trabados.length) {
      const f = trabados[0];
      avisar(
        `No se pudo subir «${f.datos?.descripcion || f.cambios?.descripcion || f.criterio?.descripcion || "un movimiento"}»: ${String(f.error).replace(/\.?$/, ".")} Tocalo en Movimientos para arreglarlo.`,
        "error",
      );
    }
  }, [recargarMovimientos, avisar]);

  // Lo que se guarda de fondo (un movimiento nuevo o un cambio) se sube
  // apenas entra a la fila. Si ya hay una subida en camino, esa vuelta lo
  // toma; al terminar se vuelve a mirar por si entró algo justo al final.
  const hayDeFondo = pendientesDeSubir(cola).some((op) => op.deFondo && !op.error);
  useEffect(() => {
    if (hayDeFondo && conectado && !estaSubiendo()) subirPendientes();
  }, [hayDeFondo, conectado, subiendo, cola, subirPendientes]);

  // Al abrir, al volver la conexión y al volver a la app.
  const conectadoAntes = useRef(conectado);
  useEffect(() => {
    const volvio = conectado && !conectadoAntes.current;
    conectadoAntes.current = conectado;
    if (!conectado) return;
    if (volvio) recargarTodo();
    subirPendientes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conectado]);

  // Las funciones cambian en cada render: el intervalo usa siempre la última.
  const ultimas = useRef({});
  ultimas.current = { subirPendientes, recargarSaldo: saldo.recargar };
  useEffect(() => {
    function alVolver() {
      if (document.visibilityState === "visible" && hayConexion()) ultimas.current.subirPendientes();
    }
    // Wifi sin internet (el sistema dice que hay red): cada medio minuto se
    // prueba con un pedido chico; cuando anda, el efecto de arriba recarga todo.
    // Y si algo quedó sin subir por una falla de Google, se reintenta.
    const intervalo = setInterval(() => {
      if (!hayConexion()) return;
      if (!conectado) ultimas.current.recargarSaldo();
      else if (pendientesDeSubir(leerCola()).some((op) => !op.error)) ultimas.current.subirPendientes();
    }, 30000);
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [conectado]);

  // Cerrar sesión con cosas sin subir las perdería: pregunta antes.
  async function cerrarSesionSegura() {
    if (pendientesDeSubir(cola).length) {
      const n = pendientesDeSubir(cola).length;
      const seguro = await confirmar({
        titulo: n === 1 ? "Tenés 1 movimiento sin subir" : `Tenés ${n} movimientos sin subir`,
        texto: "Si cerrás sesión ahora, se pierden. Esperá a tener internet para que se suban.",
        si: "Cerrar sesión igual",
        peligro: true,
      });
      if (!seguro) return;
    }
    onCerrarSesion();
  }

  // --- Gastos desde tus mails ---
  const [revisandoMails, setRevisandoMails] = useState(false);
  // Resultado de la última revisión hecha desde este dispositivo (incluido el
  // error), para mostrarlo fijo y no solo en un aviso que desaparece.
  const [revisionLocal, setRevisionLocal] = useState(null);
  // Cuántos días para atrás revisa el botón (7, 14 o 30).
  const [diasMails, setDiasMails] = useState(diasMailsGuardados);
  function cambiarDiasMails(d) {
    setDiasMails(d);
    guardarDiasMails(d);
  }
  // Desde la tarjeta del Resumen se puede abrir Movimientos ya filtrado.
  const [filtroMovimientos, setFiltroMovimientos] = useState(() => (verInicial === "revisar" ? "revisar" : "todos"));
  // Desde Cuentas se puede abrir Movimientos ya filtrado por una cuenta.
  const [cuentaMovimientos, setCuentaMovimientos] = useState(null);
  const modoMails = configMails.data?.modo || "apagado";
  const planillaId = idDePlanilla(urlPlanilla.data);

  // Lo que falta revisar de los mails, lo más nuevo primero. La tarjeta de
  // mails lo muestra tal cual: así, al confirmar o descartar, se actualiza sola.
  const pendientesMails = useMemo(
    () =>
      [
        ...(gastos.data || []).filter((g) => g.aRevisar).map((g) => ({ ...g, tipo: "gasto" })),
        ...(ingresos.data || []).filter((g) => g.aRevisar).map((g) => ({ ...g, tipo: "ingreso" })),
      ].sort((a, b) => `${b.fecha || ""} ${b.hora || ""}`.localeCompare(`${a.fecha || ""} ${a.hora || ""}`)),
    [gastos.data, ingresos.data],
  );
  const cantidadARevisar = pendientesMails.length;
  const cargandoPendientes = gastos.cargando || gastos.actualizando || ingresos.cargando || ingresos.actualizando;
  // Gastos leídos de Mercado Pago → «A revisar», salteando los ya anotados.
  function sumarDeMercadoPago(leidos) {
    const { agregados, repetidos } = agregarCapturasMP(leidos, { gastos: gastosVista || [], cuentas: cuentas.data || [] });
    setDialogOpen(false);
    const ya = repetidos ? ` (${repetidos} ya ${repetidos === 1 ? "estaba anotado" : "estaban anotados"})` : "";
    if (!agregados) {
      avisar(`Esos gastos ya estaban anotados${repetidos > 1 ? ` (los ${repetidos})` : ""}.`);
      return;
    }
    avisar(`${agregados === 1 ? "Encontré 1 gasto" : `Encontré ${agregados} gastos`} para revisar${ya}.`);
    verPendientesEnMovimientos();
  }

  function verPendientesEnMovimientos() {
    setFiltroMovimientos("revisar");
    setCuentaMovimientos(null);
    setActiveTab("movimientos");
  }
  const revisionMails = ultimaRevisionMails(revisionLocal, configMails.data);

  // interactivo=true solo desde un click: si hace falta, abre la ventana de
  // permisos de Google. Devuelve el resultado o tira el error.
  const revisarMisMails = useCallback(
    async ({ interactivo = false, dias } = {}) => {
      if (!planillaId) throw new Error("Todavía no se encontró tu planilla. Probá de nuevo en un momento.");
      setRevisandoMails(true);
      try {
        const resultado = await revisarMails(planillaId, dias, { interactivo });
        setRevisionLocal({
          cuando: resultado?.revisadoEl || ahoraArgentina(),
          nuevos: resultado?.nuevos || 0,
          yaEstaban: resultado?.yaEstaban || 0,
          encontrados: (resultado?.encontrados || []).slice(0, 3),
          revisados: resultado?.revisados,
          dias: resultado?.dias,
          noLeidos: resultado?.noLeidos,
          fallaron: resultado?.fallaron,
          remitentes: resultado?.remitentes,
        });
        // Lo que encontró esta revisión ya se avisa acá: que no vuelva a salir
        // como "mientras no estabas".
        marcarVistos((resultado?.encontrados || []).map(claveGasto));
        configMails.recargar();
        if (resultado?.nuevos > 0) {
          gastos.recargar();
          ingresos.recargar();
          resumen.recargar();
          cuentas.recargar();
          tendencia.recargar();
        }
        return resultado;
      } catch (err) {
        setRevisionLocal({ cuando: ahoraArgentina(), error: err.message || "No se pudieron revisar tus mails." });
        throw err;
      } finally {
        setRevisandoMails(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planillaId, gastos, ingresos, resumen, cuentas, tendencia, configMails],
  );

  // Aviso dentro de la app + notificación del sistema (si se dio permiso).
  // Con siempreAvisar=false no dice nada cuando no encontró nada (al abrir).
  const avisarResultadoMails = useCallback(
    (resultado, { siempreAvisar = true } = {}) => {
      const encontrados = resultado?.encontrados || [];
      const n = resultado?.nuevos || encontrados.length;
      if (n === 0) {
        // Al abrir también se avisa (antes no decía nada y parecía que no
        // andaba), pero sin notificación del sistema.
        avisar("Revisé tus mails: no hay movimientos nuevos.");
        if (siempreAvisar) notificar("Taros Money", "Revisé tus mails: no hay nada nuevo.");
        return;
      }
      const detalle = encontrados
        .slice(0, 3)
        .map(
          (g) =>
            `${g.descripcion || "Sin descripción"} ${g.monto == null ? "(sin monto)" : `${g.tipo === "ingreso" ? "+" : ""}${fmtMoney(g.monto, g.moneda || "ARS")}`}${g.fecha ? ` (${fmtFecha(g.fecha)})` : ""}`,
        )
        .join(", ");
      const resto = encontrados.length > 3 ? ` y ${encontrados.length - 3} más` : "";
      playChime();
      const titulo = n === 1 ? "Encontré 1 movimiento en tus mails" : `Encontré ${n} movimientos en tus mails`;
      avisar(`${titulo}: ${detalle}${resto}. Te los dejé para revisar en el Resumen.`);
      notificar(titulo, `${detalle}${resto}. Tocá para revisarlos.`);
    },
    [avisar],
  );

  // Modo "siempre": lo que se cargó solo con la app cerrada se avisa al
  // volver a abrirla. Se recuerda qué gastos "A revisar" ya se avisaron.
  useEffect(() => {
    if (modoMails !== "siempre" || !gastos.data) return;
    const claves = gastos.data.filter((g) => g.aRevisar).map(claveGasto);
    const { vistos, primeraVez } = leerVistos();
    const nuevos = claves.filter((c) => !vistos.has(c));
    marcarVistos(claves, { aunqueSeaVacio: primeraVez });
    if (primeraVez || nuevos.length === 0) return;
    const titulo =
      nuevos.length === 1
        ? "Mientras no estabas encontré 1 gasto"
        : `Mientras no estabas encontré ${nuevos.length} gastos`;
    avisar(`${titulo} en tus mails. Revisalos en Movimientos.`);
    notificar(titulo, 'Están en Movimientos con la etiqueta "A revisar".');
  }, [modoMails, gastos.data, avisar]);

  // "d" llega como número desde la tarjeta de revisión; desde otros botones
  // llega el evento del click, y ahí se usan los días elegidos.
  async function revisarMailsConBoton(d) {
    const dias = typeof d === "number" ? d : diasMails;
    if (dias !== diasMails) cambiarDiasMails(dias);
    try {
      avisarResultadoMails(await revisarMisMails({ interactivo: true, dias }));
    } catch (err) {
      avisar(err.message || "No se pudieron revisar tus mails. Probá de nuevo.", "error");
    }
  }

  // Modo "al abrir": una sola vez por apertura de la app, sin ventanas. Si
  // el permiso de Gmail venció, avisa y se puede revisar con el botón.
  const yaRevisoAlAbrir = useRef(false);
  useEffect(() => {
    // Sin internet espera: cuando vuelve, revisa.
    if (modoMails !== "al_abrir" || !planillaId || yaRevisoAlAbrir.current || !conectado) return;
    yaRevisoAlAbrir.current = true;
    revisarMisMails()
      .then((resultado) => {
        avisarResultadoMails(resultado, { siempreAvisar: false });
      })
      .catch((err) => avisar(`No se pudieron revisar tus mails: ${err.message}`, "error"));
  }, [modoMails, planillaId, revisarMisMails, avisar, avisarResultadoMails, conectado]);

  // Cambiar el modo desde Configuración. Se llama directo desde el click: la
  // primera vez, activarMails abre la ventana de permisos de Google.
  async function cambiarModoMails(modo) {
    if (modo !== "apagado" && !planillaId) {
      throw new Error("Todavía no se encontró tu planilla. Probá de nuevo en un momento.");
    }
    const anterior = modoMails;
    yaRevisoAlAbrir.current = true;
    // Para apagar no hace falta pedir permisos: si el automático estaba
    // prendido se intenta frenar, pero si no se puede igual se apaga acá.
    if (modo === "apagado") {
      if (anterior === "siempre") await activarMails(planillaId, "apagado").catch(() => {});
    } else {
      await activarMails(planillaId, modo, { interactivo: true });
    }
    await guardarModoMails(modo);
    configMails.recargar();
    if (anterior === "apagado" && modo !== "apagado") {
      // Primera vez: mira dos semanas para atrás, así ya ves algo.
      avisarResultadoMails(await revisarMisMails({ interactivo: true, dias: 14 }));
    }
  }

  // Al prenderlo suena, así se sabe que anda.
  function alternarSonido() {
    const prendido = toggleSonido();
    setSonido(prendido);
    if (prendido) playSuccess();
  }

  async function agregarCategoriaYRecargar(nombre) {
    await agregarCategoria(nombre);
    categorias.recargar();
  }

  async function borrarCategoriaYRecargar(nombre) {
    await borrarCategoria(nombre);
    categorias.recargar();
  }

  // Editar una categoría: primero el nombre, después el ícono.
  async function editarCategoria(nombre, { nombre: nuevo, icono }) {
    let actual = nombre;
    if (nuevo && nuevo !== nombre) {
      await renombrarCategoria(nombre, nuevo);
      actual = nuevo;
      categorias.recargar();
      gastos.recargar();
      ingresos.recargar();
      suscripciones.recargar();
      resumen.recargar();
    }
    // Con nombre nuevo se guarda el ícono que se ve, así no se pierde el que
    // salía por el nombre viejo (ej. «Comida» → hamburguesa).
    if (icono && (actual !== nombre || icono !== iconoDeCategoria(nombre))) await guardarIconoCategoria(actual, icono);
    iconosCategorias.recargar();
  }

  // Puntitos en el menú: lo que quedó pendiente se sigue marcando hasta que
  // se resuelve (un gasto de los mails sin revisar, un servicio por vencer).
  const serviciosUrgentes = useMemo(
    () => serviciosConEstado(servicios.data).filter((s) => s.estado === "vencido" || s.estado === "pronto").length,
    [servicios.data],
  );
  const avisosMenu = {
    movimientos: cantidadARevisar
      ? {
          cantidad: cantidadARevisar,
          texto: `${cantidadARevisar} ${cantidadARevisar === 1 ? "movimiento" : "movimientos"} para revisar`,
        }
      : null,
    servicios: serviciosUrgentes
      ? {
          cantidad: serviciosUrgentes,
          texto: `${serviciosUrgentes} ${serviciosUrgentes === 1 ? "servicio vencido o por vencer" : "servicios vencidos o por vencer"}`,
        }
      : null,
  };
  const totalAvisos = cantidadARevisar + serviciosUrgentes;

  // --- Notificaciones ---
  const pendientes = useMemo(
    () =>
      armarPendientes({
        cantidadARevisar,
        servicios: serviciosConEstado(servicios.data),
        suscripciones: suscripciones.data || [],
        monedaPorCuenta,
      }),
    [cantidadARevisar, servicios.data, suscripciones.data, monedaPorCuenta],
  );
  const idsNotis = [...pendientes.map((p) => p.id), ...NOVEDADES.map((n) => n.id)];
  const notisSinVer = idsNotis.filter((id) => !vistas.has(id)).length;
  const avisoCampana = notisSinVer ? { cantidad: notisSinVer, texto: `${notisSinVer} sin ver` } : null;
  const erroresNotis = [
    servicios.error &&
      !servicios.data && { cual: "tus servicios", mensaje: servicios.error, reintentar: servicios.recargar },
    suscripciones.error &&
      !suscripciones.data && {
        cual: "tus suscripciones",
        mensaje: suscripciones.error,
        reintentar: suscripciones.recargar,
      },
    gastos.error && !gastos.data && { cual: "tus movimientos", mensaje: gastos.error, reintentar: gastos.recargar },
  ].filter(Boolean);

  function abrirNotificaciones() {
    playClick();
    setNotisAbiertas(new Set(vistas));
  }

  // El panel marca como visto lo de la pestaña que se está mirando.
  const marcarNotisVistas = useCallback((ids) => {
    marcarVistas(ids);
    setVistas(leerVistas());
  }, []);

  // Con la app instalada, el mismo número aparece sobre el ícono (donde el
  // sistema lo permite).
  useEffect(() => {
    try {
      if (totalAvisos > 0) navigator.setAppBadge?.(totalAvisos)?.catch?.(() => {});
      else navigator.clearAppBadge?.()?.catch?.(() => {});
    } catch {
      /* el navegador no lo soporta: no pasa nada */
    }
  }, [totalAvisos]);

  // Desde los accesos rápidos del Resumen llega "gasto" o "ingreso"; desde
  // un botón común llega el evento del click (se ignora).
  const abrirNuevo = (tipo) => {
    setInicialNuevo(tipo === "gasto" || tipo === "ingreso" ? { tipo } : null);
    setDialogOpen(true);
  };
  // Navegar desde el menú abre Movimientos sin filtro.
  function irA(tab) {
    if (tab !== activeTab) playTic();
    setFiltroMovimientos("todos");
    setCuentaMovimientos(null);
    setActiveTab(tab);
  }

  const activeItem = NAV_ITEMS.find((i) => i.id === seccionDelMenu(activeTab)) || NAV_ITEMS[0];

  // Atajos de teclado (compu): N carga un movimiento y 1 a 8 cambian de
  // sección. No hacen nada mientras escribís o con un cartel abierto.
  const atajosRef = useRef(null);
  atajosRef.current = { abrirNuevo, irA, tourAbierto };
  useEffect(() => {
    function alTeclear(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const destino = e.target;
      if (destino.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (document.querySelector("[aria-modal='true']") || atajosRef.current.tourAbierto) return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        atajosRef.current.abrirNuevo();
        return;
      }
      const item = /^[1-9]$/.test(e.key) ? NAV_ITEMS[Number(e.key) - 1] : null;
      if (item) {
        e.preventDefault();
        atajosRef.current.irA(item.id);
      }
    }
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, []);

  return (
    <div className="app-shell">
      <Sidebar activeTab={activeTab} onSelect={irA} avisos={avisosMenu} />

      <main className="main">
        <header className="main-header">
          <img className="brand-icono" src="/icon-192.png" alt="Taros Money" width="32" height="32" />
          <div className="main-header-textos">
            <h1>{activeItem.label}</h1>
            <p className="main-fecha">{FECHA_DE_HOY.format(new Date())}</p>
          </div>
          <button
            type="button"
            className={"btn btn-secondary btn-encabezado btn-campana" + (notisSinVer ? " btn-campana--nuevo" : "")}
            onClick={abrirNotificaciones}
            data-tour="campana"
            aria-haspopup="dialog"
            aria-label={notisSinVer ? `Notificaciones, ${notisSinVer} sin ver` : "Notificaciones"}
            title="Notificaciones"
          >
            <span className="con-insignia">
              <i className={notisSinVer ? "ph ph-bell-ringing" : "ph ph-bell"} aria-hidden="true" />
              <Insignia aviso={avisoCampana} />
            </span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={abrirNuevo}
            data-tour="nuevo-movimiento"
            aria-label="Nuevo movimiento"
            aria-keyshortcuts="N"
          >
            <i className="ph ph-plus" aria-hidden="true" />
            {/* En celus angostos dice solo «Nuevo» para que entre el título. */}
            <span>
              Nuevo<span className="texto-si-entra"> movimiento</span>
            </span>
            <kbd className="solo-compu" aria-hidden="true">
              N
            </kbd>
          </button>
        </header>

        <EstadoConexion
          conectado={conectado}
          sinSubir={sinSubir.length}
          conError={conErrorAlSubir}
          subiendo={subiendo && sinSubir.length > 0}
          guardadoEl={saldo.sinRed || !conectado ? pedidoMasViejo : 0}
          onReintentar={subirPendientes}
          onVer={() => irA("movimientos")}
        />

        <div className="main-content">
          <div className="tab-pane" key={activeTab}>
            {activeTab === "resumen" && (
              <ResumenTab
                saldo={saldo}
                resumen={resumen}
                gastos={gastos}
                ingresos={ingresos}
                cuentas={cuentas}
                servicios={servicios}
                suscripciones={suscripciones}
                cotizaciones={cotizaciones}
                monedaPorCuenta={monedaPorCuenta}
                dias={dias}
                onCambiarDias={setDias}
                onNuevo={abrirNuevo}
                onIrA={setActiveTab}
                categorias={categorias.data}
                onCambioMovimientos={recargarMovimientos}
                mails={
                  mailsDisponible()
                    ? {
                        config: configMails,
                        revision: revisionMails,
                        revisando: revisandoMails,
                        onRevisar: revisarMailsConBoton,
                        dias: diasMails,
                        onCambiarDias: cambiarDiasMails,
                        onCambiarModo: cambiarModoMails,
                        pendientes: pendientesMails,
                        cargandoPendientes,
                        categorias: categorias.data,
                        onCambio: recargarMovimientos,
                        onVerARevisar: verPendientesEnMovimientos,
                        onActivar: () => irAConfiguracion("gastos"),
                      }
                    : null
                }
              />
            )}

            {activeTab === "movimientos" && (
              <MovimientosTab
                gastos={gastos}
                ingresos={ingresos}
                categorias={categorias.data}
                cuentas={cuentas.data}
                monedaPorCuenta={monedaPorCuenta}
                cotizaciones={cotizaciones}
                dias={dias}
                onCambiarDias={setDias}
                onNuevo={abrirNuevo}
                onCambio={() => recargarMovimientos()}
                mailsActivos={modoMails !== "apagado"}
                filtroInicial={filtroMovimientos}
                cuentaInicial={cuentaMovimientos}
                revisandoMails={revisandoMails}
                onRevisarMails={revisarMailsConBoton}
              />
            )}

            {activeTab === "cuentas" && (
              <CuentasTab
                cuentas={cuentas}
                monedasActivas={Object.keys(configMonedas || {})}
                onCambio={cuentas.recargar}
                onCambioGeneral={recargarTodo}
                onIrAMonedas={() => irAConfiguracion("monedas")}
                onVerMovimientos={(nombre) => {
                  playTic();
                  setFiltroMovimientos("todos");
                  setCuentaMovimientos(nombre);
                  setActiveTab("movimientos");
                }}
              />
            )}

            {activeTab === "metas" && <MetasTab metas={metas} onCambio={metas.recargar} />}

            {(activeTab === "servicios" || activeTab === "recurrentes") && (
              <ElegirServiciosOSubs actual={activeTab} onCambiar={setActiveTab} />
            )}

            {activeTab === "servicios" && (
              <ServiciosTab
                servicios={servicios}
                categorias={categorias.data}
                cuentas={cuentas.data}
                cotizaciones={cotizaciones}
                monedaPorCuenta={monedaPorCuenta}
                onCambio={servicios.recargar}
                onCambioConGasto={() => {
                  servicios.recargar();
                  recargarMovimientos("gasto");
                }}
              />
            )}

            {activeTab === "recurrentes" && (
              <RecurrentesTab
                suscripciones={suscripciones}
                categorias={categorias.data}
                cuentas={cuentas.data}
                cotizaciones={cotizaciones}
                monedaPorCuenta={monedaPorCuenta}
                onCambio={suscripciones.recargar}
              />
            )}

            {activeTab === "reportes" && (
              <ReportesTab
                tendencia={tendencia}
                monedaPorCuenta={monedaPorCuenta}
                cotizaciones={cotizaciones}
                onNuevo={abrirNuevo}
              />
            )}

            {activeTab === "calculadora" && (
              <CalculadoraTab
                cotizaciones={cotizaciones}
                configMonedas={configMonedas}
                cotizacionesHoy={cotizacionesHoy}
                onCargarGasto={(datos) => {
                  setInicialNuevo(datos);
                  setDialogOpen(true);
                }}
              />
            )}

            {activeTab === "configuracion" && (
              <ConfiguracionTab
                urlPlanilla={urlPlanilla}
                monedas={monedas}
                cotizacionesHoy={cotizacionesHoy}
                cuentas={cuentas.data}
                onMonedasGuardadas={() => {
                  monedas.recargar();
                  recargarTodo();
                }}
                configMails={mailsDisponible() ? configMails : null}
                onCambiarModoMails={cambiarModoMails}
                revisionMails={revisionMails}
                revisandoMails={revisandoMails}
                onRevisarMails={revisarMailsConBoton}
                pendientesMails={pendientesMails}
                cargandoPendientesMails={cargandoPendientes}
                monedaPorCuenta={monedaPorCuenta}
                onCambioMovimientos={recargarMovimientos}
                onVerPendientesMails={verPendientesEnMovimientos}
                diasMails={diasMails}
                onCambiarDiasMails={cambiarDiasMails}
                categorias={categorias}
                onAgregarCategoria={agregarCategoriaYRecargar}
                onBorrarCategoria={borrarCategoriaYRecargar}
                onEditarCategoria={editarCategoria}
                iconosSoloEsteDispositivo={!!iconosCategorias.data?.soloEsteDispositivo}
                tema={tema}
                onCambiarTema={onCambiarTema}
                sonido={sonido}
                onToggleSonido={alternarSonido}
                onCerrarSesion={cerrarSesionSegura}
                onVerTour={() => {
                  setTourDesdeConfig(true);
                  setTourAbierto(true);
                }}
                onInstalar={() => setGuiaInstalarAbierta(true)}
                abrirGrupo={grupoConfig}
                onGrupoAbierto={olvidarGrupoConfig}
              />
            )}
          </div>
        </div>
      </main>

      <BottomNav activeTab={activeTab} onSelect={irA} avisos={avisosMenu} />

      {dialogOpen && (
        <NuevoMovimientoDialog
          categorias={categorias.data}
          cuentas={cuentas.data}
          cuentasEstado={cuentas}
          gastos={gastos.data}
          ingresos={ingresos.data}
          inicial={inicialNuevo}
          monedaPorCuenta={monedaPorCuenta}
          onClose={() => setDialogOpen(false)}
          onMovimientos={sumarDeMercadoPago}
          onGuardado={subirPendientes}
          onCuentaCreada={cuentas.recargar}
        />
      )}

      {/* La primera vez espera a que lleguen las cuentas: si Google falla, el
    tutorial pediría crear una cuenta aunque ya tengas. */}
      {tourAbierto && (tourDesdeConfig || Array.isArray(cuentasPlanilla.data)) && (
        <Tour
          sePuedeSaltear={tourDesdeConfig}
          hayCuentas={(cuentas.data || []).some((c) => !c.esTarjeta)}
          onIrA={setActiveTab}
          onClose={() => setTourAbierto(false)}
          onInstalar={() => {
            setTourAbierto(false);
            setGuiaInstalarAbierta(true);
          }}
        />
      )}

      {guiaInstalarAbierta && <InstalarAppDialog onClose={() => setGuiaInstalarAbierta(false)} />}

      {notisAbiertas && (
        <NotificacionesDialog
          pendientes={pendientes}
          cargando={servicios.cargando || suscripciones.cargando || gastos.cargando}
          errores={erroresNotis}
          vistasAlAbrir={notisAbiertas}
          vistas={vistas}
          onVer={marcarNotisVistas}
          onIr={({ tab, filtro }) => {
            setNotisAbiertas(null);
            setFiltroMovimientos(filtro || "todos");
            setCuentaMovimientos(null);
            setActiveTab(tab);
          }}
          onClose={() => setNotisAbiertas(null)}
        />
      )}

      <ReporteErrores pantalla={activeItem.label} />
    </div>
  );
}

// Arriba de "Servicios y subs": cuál de las dos listas ver.
function ElegirServiciosOSubs({ actual, onCambiar }) {
  return (
    <fieldset className="field ancho-contenido">
      <legend className="visualmente-oculto">Qué ver</legend>
      <div className="seg-con-info">
        <div className="seg seg-ancho">
          {[
            ["servicios", "Servicios", "ph ph-receipt"],
            ["recurrentes", "Suscripciones", "ph ph-repeat"],
          ].map(([valor, texto, icono]) => (
            <label className="seg-opt" key={valor} data-tour={`elegir-${valor}`}>
              <input
                type="radio"
                name="servicios-o-subs"
                checked={actual === valor}
                onChange={() => onCambiar(valor)}
              />
              <i className={icono} aria-hidden="true" />
              {texto}
            </label>
          ))}
        </div>
        <Explicacion
          texto={
            actual === "servicios"
              ? "Las facturas que pagás vos (luz, agua, alquiler): vencen, te avisamos y las marcás como pagadas. Cada mes arrancan todos como pendientes. Lo que se debita solo va en Suscripciones."
              : "Lo que se cobra solo todos los meses (Netflix, Spotify, el gimnasio): ves cuánto suma y cuándo se cobra."
          }
          etiqueta={actual === "servicios" ? "Qué son los servicios" : "Qué son las suscripciones"}
        />
      </div>
    </fieldset>
  );
}

// --- Qué gastos detectados ya se avisaron (por dispositivo) ---
const VISTOS_KEY = "taros-mails-vistos";

function claveGasto(g) {
  return `${g.fecha}|${g.hora}|${Number(g.monto).toFixed(2)}`;
}

function leerVistos() {
  try {
    const crudo = localStorage.getItem(VISTOS_KEY);
    return { vistos: new Set(crudo ? JSON.parse(crudo) : []), primeraVez: crudo === null };
  } catch {
    return { vistos: new Set(), primeraVez: true };
  }
}

function marcarVistos(claves, { aunqueSeaVacio = false } = {}) {
  if (claves.length === 0 && !aunqueSeaVacio) return;
  try {
    const { vistos } = leerVistos();
    claves.forEach((c) => vistos.add(c));
    // Solo los últimos 200: alcanza para no repetir avisos.
    localStorage.setItem(VISTOS_KEY, JSON.stringify([...vistos].slice(-200)));
  } catch {
    /* sin storage: a lo sumo se repite algún aviso */
  }
}
