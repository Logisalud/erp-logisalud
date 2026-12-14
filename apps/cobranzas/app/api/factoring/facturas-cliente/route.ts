export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { exigirArea } from '@logisalud/auth/api';
import { AREAS_LECTURA } from '@/lib/autorizacion';
import { claveFactoring, documentosEnFactoringActivo, documentosPendientesDeIngreso, letrasEnFactoringActivo, letrasPendientesDeIngreso } from '@/lib/factoring';

// Facturas de un cliente con saldo pendiente. Cada una trae sus LETRAS
// cuando las tiene: desde dic-2026 el factoring también funciona sobre una
// letra puntual, así que una factura canjeada por letras ya no se descarta
// —se despliega—. Los mismos dos flags valen para la factura y para cada
// letra:
// - en_canje_activo: tiene un canje a factoring activo (ingresado o no) —
//   Parte 1 (canjear) oculta/deshabilita estas, no se puede canjear dos
//   veces la misma factura.
// - en_factoring: tiene un canje activo Y TODAVÍA no tuvo su ingreso al
//   banco — Parte 2 (ingreso al banco) muestra solo estas, con
//   monto_canje (el valor acordado a factorizar, no siempre el
//   saldo_pendiente completo).
export async function GET(req: NextRequest) {
  const auth = await exigirArea(AREAS_LECTURA);
  if (!auth.ok) return auth.respuesta;

  const cliente_ruc = new URL(req.url).searchParams.get('cliente_ruc')?.trim();
  if (!cliente_ruc) return NextResponse.json({ error: 'cliente_ruc requerido' }, { status: 400 });

  const db = supabaseAdmin();
  const { data, error } = await db
    .from('v_saldos')
    .select('id, comprobante, fecha_vencimiento, saldo_pendiente, tiene_letras')
    .eq('cliente_ruc', cliente_ruc)
    .gt('saldo_pendiente', 0.005)
    .order('fecha_vencimiento');

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ids = (data ?? []).map(f => f.id);
  const [enCanjeActivo, pendientesDeIngreso, letrasEnCanje, letrasPendientes] = await Promise.all([
    documentosEnFactoringActivo(db, ids),
    documentosPendientesDeIngreso(db, ids),
    letrasEnFactoringActivo(db, ids),
    letrasPendientesDeIngreso(db, ids),
  ]);

  // Las letras de esas facturas, con lo que le queda por cobrar a cada una.
  // El saldo sale de v_cobros (ya descuenta abonos y deja fuera las pagadas);
  // el estado y el número salen de `letras`.
  const { data: cobrosLetra } = ids.length
    ? await db.from('v_cobros').select('documento_id, letra_id, importe_cobro, fecha_vencimiento').in('documento_id', ids).eq('tipo_cobro', 'letra')
    : { data: [] as { documento_id: string; letra_id: string; importe_cobro: number; fecha_vencimiento: string | null }[] };

  const letraIds = Array.from(new Set((cobrosLetra ?? []).map(c => c.letra_id as string)));
  const { data: letrasRows } = letraIds.length
    ? await db.from('letras').select('id, numero_letra, estado, banco').in('id', letraIds)
    : { data: [] as { id: string; numero_letra: string; estado: string; banco: string | null }[] };
  const letraPorId = new Map((letrasRows ?? []).map(l => [l.id, l]));

  const letrasPorDocumento = new Map<string, unknown[]>();
  for (const c of cobrosLetra ?? []) {
    const l = letraPorId.get(c.letra_id as string);
    if (!l) continue;
    const clave = claveFactoring(c.documento_id as string, c.letra_id as string);
    const arr = letrasPorDocumento.get(c.documento_id as string) ?? [];
    arr.push({
      letra_id: l.id,
      numero_letra: l.numero_letra,
      estado: l.estado,
      banco: l.banco,
      fecha_vencimiento: c.fecha_vencimiento,
      saldo_pendiente: Number(c.importe_cobro) || 0,
      en_canje_activo: letrasEnCanje.has(clave),
      en_factoring: letrasPendientes.has(clave),
      monto_canje: letrasPendientes.get(clave) ?? null,
      // Decisión de negocio: una letra protestada no se factoriza.
      factorizable: l.estado !== 'protestada' && l.estado !== 'pagada' && Number(c.importe_cobro) > 0.005,
    });
    letrasPorDocumento.set(c.documento_id as string, arr);
  }

  const facturas = (data ?? []).map(f => ({
    id: f.id,
    comprobante: f.comprobante,
    fecha_vencimiento: f.fecha_vencimiento,
    saldo_pendiente: Number(f.saldo_pendiente) || 0,
    tiene_letras: f.tiene_letras,
    en_canje_activo: enCanjeActivo.has(f.id),
    en_factoring: pendientesDeIngreso.has(f.id),
    monto_canje: pendientesDeIngreso.get(f.id) ?? null,
    letras: letrasPorDocumento.get(f.id) ?? [],
  }));

  return NextResponse.json({ facturas }, { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } });
}
