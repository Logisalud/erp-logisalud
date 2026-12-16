import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Cancelar un pedido. La regla vive entera en `pedidos.cancel_order`
 * (migración 1083, probada contra un Postgres local): motivo obligatorio y
 * con sentido, quién puede, y desde qué estados. Acá se fija que el
 * servicio NO la re-implemente — que llame al RPC y deje subir su mensaje,
 * que está escrito para el vendedor.
 */

const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ rpc: (n: string, a: unknown) => rpc(n, a) }) }));
vi.mock("server-only", () => ({}));

import { cancelOrder } from "@/services/orders";

const PEDIDO = "4f017e4d-3ad7-43ca-8fc9-d1e383578a8f";

describe("cancelOrder", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
  });

  it("llama al RPC con el pedido y el motivo", async () => {
    await cancelOrder(PEDIDO, "El cliente prefiere esperar al próximo mes");
    expect(rpc).toHaveBeenCalledWith("cancel_order", {
      p_order_id: PEDIDO,
      p_motivo: "El cliente prefiere esperar al próximo mes",
    });
  });

  it("no valida el motivo por su cuenta: eso lo hace la base, en un solo lugar", async () => {
    await cancelOrder(PEDIDO, "");
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("deja subir el mensaje de la base tal cual, que está escrito para el vendedor", async () => {
    rpc.mockResolvedValue({ error: { message: "Este pedido ya salió del almacén: no se cancela, se devuelve" } });
    await expect(cancelOrder(PEDIDO, "me arrepentí")).rejects.toThrow("ya salió del almacén");
  });
});
