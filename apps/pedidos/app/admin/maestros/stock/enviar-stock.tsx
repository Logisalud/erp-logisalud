"use client";

import { useState, useTransition } from "react";
import { enviarStockPorCorreo, type ResultadoEnvioStock } from "./actions";
import type { UltimoEnvio } from "@/services/stock-correo";

/**
 * El botón que manda el stock a la FFVV.
 *
 * **Es el único camino por el que sale ese correo.** No hay cron ni envío
 * automático al cargar el archivo: el 2026-11-30 existían los dos, más
 * una URL que mandaba un correo por cada visita, y el stock salió cuatro
 * veces en una tarde sin que nadie lo pidiera.
 *
 * Tres cosas de la pantalla salen directo de ese episodio:
 *
 * 1. **Confirmación antes de mandar a los veinte.** Un clic de más no
 *    puede costar veinte correos.
 * 2. **El botón se bloquea mientras trabaja y lo dice.** Armar el PDF y
 *    mandarlo tarda unos segundos; sin este aviso la pantalla parece
 *    colgada y la reacción natural es volver a apretar. Así se mandaron
 *    tres correos en el mismo minuto.
 * 3. **Dice cuándo salió por última vez y a cuántos**, antes de apretar.
 *    Informar es mejor que bloquear: quien aprieta decide con el dato a
 *    la vista, en vez de chocarse con un botón muerto que no explica nada.
 */
export function EnviarStock({ ultimoEnvio }: { ultimoEnvio: UltimoEnvio | null }) {
  const [pendiente, startTransition] = useTransition();
  const [resultado, setResultado] = useState<ResultadoEnvioStock | null>(null);
  const [queHace, setQueHace] = useState<"ffvv" | "prueba" | null>(null);

  function mandar(soloAMi: boolean) {
    if (!soloAMi) {
      const ok = window.confirm(
        "El stock se va a mandar por correo a TODOS los vendedores activos, con el Excel y el PDF adjuntos.\n\n¿Mandarlo ahora?",
      );
      if (!ok) return;
    }
    setResultado(null);
    setQueHace(soloAMi ? "prueba" : "ffvv");
    startTransition(async () => {
      setResultado(await enviarStockPorCorreo(soloAMi));
      setQueHace(null);
    });
  }

  return (
    <div className="card flex flex-col gap-4 p-5">
      <div>
        <h3 className="font-heading text-lg">Mandar el stock a la fuerza de ventas</h3>
        <p className="mt-1 text-sm text-slate-600">
          Manda el stock como está ahora, con el Excel y el PDF adjuntos. Sale sólo cuando
          apretás este botón: no hay ningún envío automático.
        </p>
        <p className="mt-2 text-sm text-slate-500">{textoUltimoEnvio(ultimoEnvio)}</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={() => mandar(false)}
          disabled={pendiente}
          className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pendiente && queHace === "ffvv" ? "Mandando…" : "Mandar a la fuerza de ventas"}
        </button>
        <button
          type="button"
          onClick={() => mandar(true)}
          disabled={pendiente}
          className="btn-secondary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pendiente && queHace === "prueba" ? "Mandando…" : "Mandármelo sólo a mí"}
        </button>
      </div>

      {pendiente && (
        <p className="text-sm text-slate-600">
          Armando el Excel y el PDF. Tarda unos segundos — no hace falta volver a apretar.
        </p>
      )}

      {resultado && !pendiente && <Aviso resultado={resultado} />}
    </div>
  );
}

function textoUltimoEnvio(ultimo: UltimoEnvio | null): string {
  if (!ultimo) return "Todavía no se mandó nunca.";
  const fecha = new Date(`${ultimo.dia}T12:00:00Z`).toLocaleDateString("es-PE", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
  });
  const hora = new Date(ultimo.enviadoEn).toLocaleTimeString("es-PE", {
    timeZone: "America/Lima",
    hour: "2-digit",
    minute: "2-digit",
  });
  const veces = ultimo.envios > 1 ? ` (${ultimo.envios} veces ese día)` : "";
  return `Último envío: ${fecha} a las ${hora}, a ${ultimo.destinatarios} vendedor${
    ultimo.destinatarios === 1 ? "" : "es"
  }${veces}.`;
}

function Aviso({ resultado }: { resultado: ResultadoEnvioStock }) {
  if (resultado.estado === "enviado") {
    return (
      <div className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-900">
        <p>
          📬 Enviado a{" "}
          <strong>
            {resultado.destinatarios} destinatario{resultado.destinatarios === 1 ? "" : "s"}
          </strong>
          .
        </p>
        {/* Los destinatarios a la vista, no sólo el número: el 2026-11-30
            la pregunta que no se pudo contestar fue "¿a quién le llegó?" */}
        <p className="mt-1 break-words text-xs text-green-800">
          {resultado.correos.join(", ")}
        </p>
      </div>
    );
  }
  if (resultado.estado === "omitido") {
    return (
      <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
        📭 No se mandó: {resultado.motivo}
      </p>
    );
  }
  return (
    <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
      ⚠️ No se pudo mandar: {resultado.error}
    </p>
  );
}
