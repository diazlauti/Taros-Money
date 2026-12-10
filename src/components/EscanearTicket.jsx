import { useEffect, useRef, useState } from "react";
import { playClick, playError, playSuccess } from "../sounds";
import MensajeError from "./MensajeError";

// Arriba de Nuevo gasto, dos botones:
// · «Escanear ticket»: foto, imagen o PDF de un ticket o factura → se
//   precargan monto, fecha y comercio.
// · «Mercado Pago»: captura de la Actividad, PDF del resumen de cuenta o
//   reporte bajado desde la compu (CSV, Excel o PDF) →
//   cada gasto va a «A revisar» (onMovimientos), sin cargarse todavía.
// Todo se lee en el celu, nada sale de ahí. Los lectores
// (src/lectorTexto.js) se cargan recién al tocar un botón, así la app no
// pesa más para nadie que no los use.
export default function EscanearTicket({ onLeido, onMovimientos }) {
  const inputRef = useRef(null);
  const modo = useRef("ticket");
  const turno = useRef(0);
  // estado: "listo" | "leyendo" | "error" | "vacio" | "hecho"
  const [estado, setEstado] = useState("listo");
  const [progreso, setProgreso] = useState({ etapa: "preparando", pct: 0 });
  const [mensaje, setMensaje] = useState("");

  // Si se cierra el formulario mientras lee, se deja de leer.
  useEffect(
    () => () => {
      turno.current++;
    },
    [],
  );

  function elegir(cual) {
    playClick();
    modo.current = cual;
    inputRef.current?.click();
  }

  async function leer(e) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    const mio = ++turno.current;
    setEstado("leyendo");
    setProgreso({ etapa: "preparando", pct: 0 });
    try {
      const { leerArchivo } = await import("../lectorTexto");
      const r = await leerArchivo(archivo, {
        comoActividad: modo.current === "mp",
        onProgreso: (p) => mio === turno.current && setProgreso(p),
      });
      if (mio !== turno.current) return;

      if (r.clase === "movimientos") {
        if (!r.gastos.length) {
          playError();
          setMensaje("No encontré gastos ahí. Fijate que se vean los montos con el «−» y probá de nuevo.");
          setEstado("vacio");
          return;
        }
        playSuccess();
        // El que llama cierra el formulario y avisa cuántos sumó.
        onMovimientos(r.gastos);
        return;
      }

      const encontrados = [r.monto && "monto", r.fecha && "fecha", r.comercio && "comercio"].filter(Boolean);
      if (!r.monto) {
        playError();
        setMensaje("No encontré el total. Probá con más luz y el ticket derecho, o completalo a mano.");
        setEstado("vacio");
        if (encontrados.length) onLeido(r);
        return;
      }
      onLeido(r);
      playSuccess();
      setMensaje(`Completé ${unir(encontrados)}${r.deQr ? " (del QR de la factura)" : ""}. Revisalo y tocá Guardar.`);
      setEstado("hecho");
    } catch (err) {
      if (mio !== turno.current) return;
      playError();
      setMensaje(err.message || "No pude leer el archivo. Probá de nuevo.");
      setEstado("error");
    }
  }

  async function cancelar() {
    turno.current++;
    setEstado("listo");
    const { cerrarLector } = await import("../lectorTexto");
    cerrarLector();
  }

  const leyendo = estado === "leyendo";

  return (
    <div className="escanear">
      <input ref={inputRef} type="file" accept="image/*,application/pdf,.csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={leer} />

      {!leyendo && (
        <div className="escanear-botones">
          <button
            type="button"
            className="btn btn-secondary btn-escanear"
            onClick={() => elegir("ticket")}
            aria-label="Escanear ticket o factura"
          >
            <i className="ph ph-scan" aria-hidden="true" />
            Ticket
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-escanear"
            onClick={() => elegir("mp")}
            aria-label="Subir captura, resumen o reporte de Mercado Pago"
          >
            <i className="ph ph-list-magnifying-glass" aria-hidden="true" />
            Mercado Pago
          </button>
        </div>
      )}

      <div role="status" aria-live="polite" className="escanear-estado">
        {leyendo && (
          <div className="escanear-progreso">
            <div className="escanear-progreso-cabeza">
              <span>
                {progreso.etapa === "leyendo"
                  ? `Leyendo… ${progreso.pct}%`
                  : "Preparando el lector… (la primera vez tarda un poco)"}
              </span>
              <button type="button" className="btn btn-texto" onClick={cancelar}>
                Cancelar
              </button>
            </div>
            <span
              className={"escanear-barra" + (progreso.etapa === "leyendo" ? "" : " escanear-barra--espera")}
              aria-hidden="true"
            >
              <span className="escanear-barra-relleno" style={{ "--pct": `${progreso.pct}%` }} />
            </span>
          </div>
        )}
        {estado === "hecho" && (
          <p className="escanear-hecho">
            <i className="ph ph-check-circle" aria-hidden="true" />
            {mensaje}
          </p>
        )}
        {estado === "vacio" && <p className="escanear-vacio">{mensaje}</p>}
      </div>

      {estado === "error" && <MensajeError>{mensaje}</MensajeError>}
    </div>
  );
}

function unir(cosas) {
  if (cosas.length <= 1) return cosas.join("");
  return cosas.slice(0, -1).join(", ") + " y " + cosas[cosas.length - 1];
}
