export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { crearClienteServidor } from '@logisalud/auth/server';
import { exigirArea } from '@logisalud/auth/api';
import { AREAS_LECTURA } from '@/lib/autorizacion';

interface PagoRow {
  id: string;
  documento_id: string;
  monto: number;
  fecha_pago: string;
  created_at: string;
  registrado_por: string | null;
  voucher_path: string | null;
  voucher_deposito_path: string | null;
  estado_efectivo: 'cobrado_por_depositar' | 'depositado';
  fecha_deposito: string | null;
  referencia: string | null;
  medio_cobro: 'efectivo' | 'cheque';
  cheque_numero: string | null;
  cheque_banco: string | null;
  cheque_fecha: string | null;
  documentos: {
    serie: string;
    numero: number;
    cliente_ruc: string;
    clientes: { razon_social: string } | null;
  } | null;
}

// Valores en mano: efectivo Y cheques diferidos. Por defecto solo los que faltan llevar al banco; con
// ?depositados=1 también incluye los ya depositados (para ver su historial
// y voucher de depósito, no solo mientras están pendientes). No toca
// conciliación ni saldos: el pago ya está registrado y la factura ya bajó
// de saldo — esto es solo trazabilidad de dónde está físicamente esa plata.
export async function GET(req: NextRequest) {
  const auth = await exigirArea(AREAS_LECTURA);
  if (!auth.ok) return auth.respuesta;

  const incluirDepositados = new URL(req.url).searchParams.get('depositados') === '1';
  const db = crearClienteServidor();

  let query = db
    .from('pagos')
    .select(`
      id, documento_id, monto, fecha_pago, created_at, registrado_por,
      voucher_path, voucher_deposito_path, estado_efectivo, fecha_deposito, referencia,
      medio_cobro, cheque_numero, cheque_banco, cheque_fecha,
      documentos:documento_id ( serie, numero, cliente_ruc, clientes:cliente_ruc ( razon_social ) )
    `)
    .in('medio_cobro', ['efectivo', 'cheque'])
    .order('fecha_pago', { ascending: true });

  query = incluirDepositados
    ? query.in('estado_efectivo', ['cobrado_por_depositar', 'depositado'])
    : query.eq('estado_efectivo', 'cobrado_por_depositar');

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const hoyMs = Date.now();
  const DIA = 86_400_000;

  const filas = ((data ?? []) as unknown as PagoRow[]).map(p => {
    const esCheque = p.medio_cobro === 'cheque';
    const pendiente = p.estado_efectivo === 'cobrado_por_depositar';

    // Un cheque NO se puede depositar hasta su fecha, así que contar "días sin
    // depositar" desde que se recibió sería una alarma falsa: el cheque a 60
    // días aparecería con 59 días de atraso el día antes de poder cobrarse.
    // Para un cheque el reloj arranca en `cheque_fecha`; antes de esa fecha no
    // hay atraso, hay espera, y se informa aparte en `dias_para_depositar`.
    const desde = esCheque && p.cheque_fecha ? new Date(p.cheque_fecha).getTime() : new Date(p.fecha_pago).getTime();
    const diasDesde = Math.floor((hoyMs - desde) / DIA);

    return {
    id: p.id,
    documento_id: p.documento_id,
    medio_cobro: p.medio_cobro,
    cheque_numero: p.cheque_numero,
    cheque_banco: p.cheque_banco,
    cheque_fecha: p.cheque_fecha,
    comprobante: p.documentos ? `${p.documentos.serie}-${p.documentos.numero}` : '—',
    cliente_ruc: p.documentos?.cliente_ruc ?? null,
    razon_social: p.documentos?.clientes?.razon_social ?? '—',
    monto: p.monto,
    fecha_pago: p.fecha_pago,
    registrado_por: p.registrado_por,
    voucher_path: p.voucher_path,
    voucher_deposito_path: p.voucher_deposito_path,
    estado_efectivo: p.estado_efectivo,
    fecha_deposito: p.fecha_deposito,
    referencia: p.referencia,
    // Días de atraso: solo cuenta a partir de cuando ya SE PODÍA depositar.
    dias_sin_depositar: pendiente && diasDesde > 0 ? diasDesde : null,
    // Días que faltan para que el cheque se pueda depositar (null si ya se puede).
    dias_para_depositar: pendiente && esCheque && diasDesde < 0 ? -diasDesde : null,
    };
  });

  const pendientes = filas.filter(f => f.estado_efectivo === 'cobrado_por_depositar');
  const sumar = (fs: typeof pendientes) => fs.reduce((s, f) => s + Number(f.monto), 0);

  return NextResponse.json(
    {
      filas,
      total: sumar(pendientes),
      total_efectivo: sumar(pendientes.filter(f => f.medio_cobro === 'efectivo')),
      total_cheques: sumar(pendientes.filter(f => f.medio_cobro === 'cheque')),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
