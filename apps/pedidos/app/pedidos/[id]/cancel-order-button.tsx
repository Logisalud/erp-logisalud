"use client";

import { useState, useTransition } from "react";
import { IconSpinner } from "@/components/icons";
import { cancelarPedido } from "./actions";

/**
 * Cancelar un pedido ya enviado.
 *
 * Dos pasos y un motivo escrito a mano, igual que el borrado del borrador:
 * en el celular un `confirm()` del navegador aparece pegado arriba y se
 * acepta de rebote.
 *
 * El motivo no es burocracia. Viaja al WMS, que con él cancela su Orden de
 * Salida y libera lo reservado; y si el picking ya empezó, es lo que lee
 * quien tiene que devolver la mercadería a su sitio. El contrato DESCARTA
 * una cancelación sin motivo, así que la base lo exige y acá se avisa antes
 * de que el vendedor escriba «no».
 */
export function CancelOrderButton({ orderId }: { orderId: string }) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const motivoCorto = motivo.trim().length < 5;

  function cancelar() {
    setError(null);
    startTransition(async () => {
      const r = await cancelarPedido(orderId, motivo.trim());
      if (!r.ok) setError(r.mensaje);
      else {
        setAbierto(false);
        setMotivo("");
      }
    });
  }

  if (!abierto) {
    return (
      <button type="button" onClick={() => setAbierto(true)} className="btn-secondary text-sm text-red-700">
        Cancelar este pedido
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <label className="text-sm text-slate-700" htmlFor="motivo-cancelacion">
        ¿Por qué se cancela? Lo lee el almacén para soltar lo que ya estaba preparando.
      </label>
      <textarea
        id="motivo-cancelacion"
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        rows={2}
        placeholder="El cliente prefiere esperar al próximo mes"
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={cancelar}
          disabled={isPending || motivoCorto}
          className="btn-secondary border-red-300 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
        >
          {isPending && <IconSpinner className="h-4 w-4" />}
          Sí, cancelar el pedido
        </button>
        <button
          type="button"
          onClick={() => { setAbierto(false); setError(null); }}
          disabled={isPending}
          className="btn-secondary text-sm"
        >
          No, dejarlo como está
        </button>
      </div>
    </div>
  );
}
