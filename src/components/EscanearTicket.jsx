import { useEffect, useRef, useState } from "react";
import { playClick, playError, playSuccess } from "../sounds";
import MensajeError from "./MensajeError";

// «Escanear ticket» dentro de Nuevo gasto: sacás la foto (o elegís una) y se
// precargan monto, fecha y comercio. La foto no sale del celu. El lector
// (src/lectorTexto.js) se carga recién al tocar el botón, así la app no
// pesa más para nadie que no lo use.
export default function EscanearTicket({ onLeido }) {
  const inputRef = useRef(null);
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

  function elegirFoto() {
    playClick();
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
      const { escanearTicket } = await import("../lectorTexto");
      const r = await escanearTicket(archivo, {
        onProgreso: (p) => mio === turno.current && setProgreso(p),
      });
      if (mio !== turno.current) return;
      const encontrados = [r.monto && "monto", r.fecha && "fecha", r.comercio && "comercio"].filter(Boolean);
      if (!r.monto) {
        playError();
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
      setMensaje(err.message || "No pude leer la foto. Probá de nuevo.");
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
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={leer}
      />

      {!leyendo && (
        <button type="button" className="btn btn-secondary btn-escanear" onClick={elegirFoto}>
          <i className="ph ph-scan" aria-hidden="true" />
          {estado === "listo" ? "Escanear ticket" : "Escanear otra foto"}
        </button>
      )}

      <div role="status" aria-live="polite" className="escanear-estado">
        {leyendo && (
          <div className="escanear-progreso">
            <div className="escanear-progreso-cabeza">
              <span>
                {progreso.etapa === "leyendo"
                  ? `Leyendo el ticket… ${progreso.pct}%`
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
        {estado === "vacio" && (
          <p className="escanear-vacio">
            No encontré el total. Probá con más luz y el ticket derecho, o completalo a mano.
          </p>
        )}
      </div>

      {estado === "error" && <MensajeError>{mensaje}</MensajeError>}
    </div>
  );
}

function unir(cosas) {
  if (cosas.length <= 1) return cosas.join("");
  return cosas.slice(0, -1).join(", ") + " y " + cosas[cosas.length - 1];
}
