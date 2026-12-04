export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { exigirArea } from '@logisalud/auth/api';
import { AREAS_ESCRITURA } from '@/lib/autorizacion';
import { supabaseAdmin } from '@/lib/supabase';
import { cargarSaldosAFavor } from '@/lib/saldos-a-favor';

/**
 * Devolverle plata al cliente por un saldo a su favor.
 *
 * Esto NO es un pago: es plata que SALE de la empresa. Por eso vive en su
 * propia tabla y no en `pagos` — metida ahí se colaría en el reporte
 * diario de cobranza, el ranking por vendedor, la exportación a Nubecont y
 * la conciliación, y cada uno necesitaría un filtro nuevo. El día que
 * alguien se olvide de uno, la empresa reporta cobranza que no hizo.
 *
 * Lo normal sigue siendo COMPENSAR el saldo a favor contra las compras
 * siguientes (decisión del usuario, nov-2026). Esto es la excepción: el
 * cliente pagó, se le hizo la nota de crédito y pide la plata de vuelta.
 */

/** Hasta acá es vuelto, no plata. Mismo umbral que `v_cobros`. */
const TOLERANCIA = 0.09;

export async function GET(req: NextRequest) {
  const auth = await exigirArea(AREAS_ESCRITURA);
  if (!auth.ok) return auth.respuesta;

  const ruc = new URL(req.url).searchParams.get('ruc');
  const db = supabaseAdmin();
  let q = db.from('devoluciones').select('*').order('fecha', { ascending: false }).order('id');
  if (ruc) q = q.eq('cliente_ruc', ruc);

  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ devoluciones: data ?? [] });
}

export async function POST(req: NextRequest) {
  const auth = await exigirArea(AREAS_ESCRITURA);
  if (!auth.ok) return auth.respuesta;

  const b = await req.json().catch(() => ({}));
  const monto = Number(b.monto);

  if (!b.cliente_ruc) return NextResponse.json({ error: 'Falta el cliente.' }, { status: 400 });
  if (!b.documento_id) return NextResponse.json({ error: 'Elegí la factura que generó el saldo a favor.' }, { status: 400 });
  if (!(monto > 0)) return NextResponse.json({ error: 'El monto tiene que ser mayor a 0.' }, { status: 400 });
  if (!b.fecha) return NextResponse.json({ error: 'Falta la fecha.' }, { status: 400 });
  // En seis meses nadie se acuerda de por qué se devolvió. Esta línea es
  // lo único que va a quedar.
  if (String(b.motivo ?? '').trim().length < 3) {
    return NextResponse.json({ error: 'Escribí el motivo de la devolución.' }, { status: 400 });
  }

  const db = supabaseAdmin();

  // Se recalcula del lado del servidor en vez de confiar en lo que mandó
  // la pantalla: entre que se abrió el formulario y se apretó Guardar,
  // alguien pudo registrar otra devolución, o pudo entrar un pago nuevo.
  // `as never` igual que las otras dos llamadas: el tipo estructural de
  // `Db` contra el cliente real de Supabase hace que TypeScript se pierda
  // («type instantiation is excessively deep»).
  const clientes = await cargarSaldosAFavor(db as never);
  const factura = clientes
    .find(c => c.cliente_ruc === b.cliente_ruc)
    ?.facturas.find(f => f.id === b.documento_id);

  if (!factura) {
    return NextResponse.json({ error: 'Esa factura ya no tiene saldo a favor.' }, { status: 409 });
  }
  if (monto > factura.pendiente + TOLERANCIA) {
    return NextResponse.json(
      { error: `No se puede devolver S/ ${monto.toFixed(2)}: a ${factura.comprobante} le quedan S/ ${factura.pendiente.toFixed(2)}.` },
      { status: 409 },
    );
  }

  const { data, error } = await db.from('devoluciones').insert({
    cliente_ruc: b.cliente_ruc,
    documento_id: b.documento_id,
    monto,
    fecha: b.fecha,
    medio: b.medio === 'efectivo' || b.medio === 'cheque' ? b.medio : 'transferencia',
    referencia: String(b.referencia ?? '').trim() || null,
    motivo: String(b.motivo).trim(),
    registrado_por: String(b.registrado_por ?? '').trim() || null,
  }).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ devolucion: data });
}
