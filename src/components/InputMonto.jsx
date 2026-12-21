import { forwardRef, useLayoutEffect, useRef } from "react";
import { infoMoneda } from "../monedas";

function simboloMoneda(moneda) {
  if (!moneda || moneda === "ARS") return "$";
  return infoMoneda(moneda)?.simbolo || "$";
}

// Cuenta dígitos, y también la coma decimal (la primera nomás: las demás se
// descartan en conPuntos, así que acá tampoco cuentan). Sin la coma como un
// "token" más, al acabar de escribirla el cursor quedaba calculado como si
// todavía no existiera y terminaba antes de ella — lo que seguías
// escribiendo se colaba en la parte entera en vez de ir después de la coma.
function contarTokensHasta(texto, pos) {
  const idxComa = texto.indexOf(",");
  let n = 0;
  for (let i = 0; i < pos && i < texto.length; i++) {
    if (/[0-9]/.test(texto[i]) || i === idxComa) n++;
  }
  return n;
}

function posTrasTokens(texto, n) {
  if (n <= 0) return 0;
  let contados = 0;
  for (let i = 0; i < texto.length; i++) {
    if (/[0-9]/.test(texto[i]) || texto[i] === ",") {
      contados++;
      if (contados === n) return i + 1;
    }
  }
  return texto.length;
}

// "1500000" -> "1.500.000"; "1500000,5" -> "1.500.000,5". Solo se respeta la
// primera coma como separador decimal; el resto de comas y cualquier punto
// que haya escrito la persona se descartan y se vuelven a armar solos.
function conPuntos(crudo) {
  const texto = String(crudo ?? "");
  const idxComa = texto.indexOf(",");
  const parteEntera = (idxComa === -1 ? texto : texto.slice(0, idxComa)).replace(/\D/g, "");
  const parteDecimal = idxComa === -1 ? "" : "," + texto.slice(idxComa + 1).replace(/\D/g, "");
  return parteEntera.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + parteDecimal;
}

// Input de monto que, a medida que se escribe, separa los miles con puntos
// (1.500.000) y muestra el signo de la moneda pegado adelante — para poder
// ver de un vistazo si uno se mandó de más o de menos con los ceros.
const InputMonto = forwardRef(function InputMonto(
  { value, onChange, onBlur, onKeyDown, moneda, className = "", ...props },
  refExterno,
) {
  const ref = useRef(null);
  const cursorDeseado = useRef(null);

  // El cursor se recoloca después de que React ya aplicó el valor nuevo al
  // input: hacerlo antes no sirve, el navegador lo manda al final solo.
  useLayoutEffect(() => {
    if (cursorDeseado.current != null && ref.current) {
      ref.current.setSelectionRange(cursorDeseado.current, cursorDeseado.current);
      cursorDeseado.current = null;
    }
  });

  function aplicar(crudo, posCursor) {
    const tokensAntes = contarTokensHasta(crudo, posCursor);
    const formateado = conPuntos(crudo);
    cursorDeseado.current = posTrasTokens(formateado, tokensAntes);
    onChange(formateado);
  }

  function manejarCambio(e) {
    aplicar(e.target.value, e.target.selectionStart ?? e.target.value.length);
  }

  // Backspace/Delete justo sobre un punto de los miles: sin esto no pasaba
  // nada (el punto se volvía a poner solo), como si la tecla no respondiera.
  // Acá se borra también el dígito pegado al punto.
  function manejarKeyDown(e) {
    const el = e.target;
    if (el.selectionStart === el.selectionEnd) {
      const pos = el.selectionStart;
      if (e.key === "Backspace" && pos > 0 && el.value[pos - 1] === ".") {
        e.preventDefault();
        aplicar(el.value.slice(0, pos - 2) + el.value.slice(pos), pos - 2);
        return;
      } else if (e.key === "Delete" && el.value[pos] === ".") {
        e.preventDefault();
        aplicar(el.value.slice(0, pos) + el.value.slice(pos + 2), pos);
        return;
      }
    }
    onKeyDown?.(e);
  }

  function asignarRef(nodo) {
    ref.current = nodo;
    if (typeof refExterno === "function") refExterno(nodo);
    else if (refExterno) refExterno.current = nodo;
  }

  return (
    <div className="input-monto-wrap">
      <span className="input-monto-signo" aria-hidden="true">
        {simboloMoneda(moneda)}
      </span>
      <input
        {...props}
        ref={asignarRef}
        className={`input input-monto ${className}`.trim()}
        type="text"
        inputMode="decimal"
        value={value}
        onChange={manejarCambio}
        onKeyDown={manejarKeyDown}
        onBlur={onBlur}
      />
    </div>
  );
});

export default InputMonto;
