export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { exigirArea } from '@logisalud/auth/api';
import { AREAS_ESCRITURA } from '@/lib/autorizacion';

// Marca un valor en mano (efectivo o cheque) como depositado. Cualquiera con
// acceso al ERP puede hacer este cambio — no hay restricción de rol (no
// existe login).
export async function POST(req: NextRequest) {
  const auth = await exigirArea(AREAS_ESCRITURA);
  if (!auth.ok) return auth.respuesta;

  const { pago_id, fecha_deposito, voucher_deposito_path, referencia, cuenta_bancaria_codigo } = await req.json() as {
    pago_id: string; fecha_deposito: string; voucher_deposito_path?: string; referencia?: string;
    cuenta_bancaria_codigo?: string; // solo cheques: a qué cuenta entró (el efectivo siempre va a CF010)
  };
  if (!pago_id || !fecha_deposito)
    return NextResponse.json({ error: 'pago_id y fecha_deposito son requeridos' }, { status: 400 });

  const db = supabaseAdmin();
  const { data: pago } = await db
    .from('pagos')
    .select('id, medio_cobro, estado_efectivo, cheque_numero, cheque_fecha')
    .eq('id', pago_id)
    .single();

  if (!pago) return NextResponse.json({ error: 'Pago no encontrado' }, { status: 404 });
  if (!['efectivo', 'cheque'].includes(pago.medio_cobro) || pago.estado_efectivo !== 'cobrado_por_depositar')
    return NextResponse.json({ error: 'Este pago no está pendiente de depositar' }, { status: 400 });

  // Se avisa, no se bloquea: un cheque se puede depositar antes de su fecha si
  // el cliente lo autoriza, y bloquearlo acá dejaría trabada una operación
  // real. Pero que quede dicho, porque lo normal es que el banco lo rechace.
  let aviso: string | null = null;
  if (pago.medio_cobro === 'cheque' && pago.cheque_fecha && fecha_deposito < pago.cheque_fecha)
    aviso = `Ojo: el cheque ${pago.cheque_numero ?? ''} recién tiene fecha ${pago.cheque_fecha}. Se registró igual.`;

  if (cuenta_bancaria_codigo && pago.medio_cobro !== 'cheque')
    return NextResponse.json({ error: 'La cuenta de depósito solo aplica a cheques: el efectivo siempre va a la misma cuenta.' }, { status: 400 });

  const { error } = await db
    .from('pagos')
    .update({
      estado_efectivo: 'depositado',
      fecha_deposito,
      ...(voucher_deposito_path ? { voucher_deposito_path } : {}),
      // Mismo campo `referencia` que usa cualquier pago por transferencia —
      // acá guarda el N° de operación del depósito bancario del efectivo,
      // para que la conciliación bancaria lo pueda cruzar exacto igual que
      // a cualquier otro pago (ver app/api/conciliacion/auto/route.ts).
      ...(referencia?.trim() ? { referencia: referencia.trim() } : {}),
      // Solo cheques: a qué cuenta entró la plata. El export a Nubecont la
      // necesita para decir la cuenta financiera; el efectivo no la usa
      // porque siempre se deposita en CF010 (ver lib/nubecontExport.ts).
      ...(cuenta_bancaria_codigo ? { cuenta_bancaria_codigo } : {}),
    })
    .eq('id', pago_id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, aviso }, { headers: { 'Cache-Control': 'no-store' } });
}
