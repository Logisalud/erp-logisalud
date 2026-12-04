export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { exigirArea } from '@logisalud/auth/api';
import { AREAS_BORRADO } from '@/lib/autorizacion';
import { supabaseAdmin } from '@/lib/supabase';

/**
 * Anular una devolución. NO se borra.
 *
 * Mismo criterio que un canje de factoring: devolver plata y después
 * borrar la fila deja un agujero que nadie puede reconstruir. La fila
 * queda marcada, con quién la anuló y por qué, y el saldo a favor vuelve a
 * figurar como pendiente de devolver.
 *
 * Pide área de borrado (tesorería), igual que borrar un pago: las dos
 * cosas le devuelven plata a la cuenta de alguien.
 */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await exigirArea(AREAS_BORRADO);
  if (!auth.ok) return auth.respuesta;

  const { motivo, anulado_por } = await req.json().catch(() => ({}));
  if (String(motivo ?? '').trim().length < 3) {
    return NextResponse.json({ error: 'Escribí por qué se anula.' }, { status: 400 });
  }

  const { error } = await supabaseAdmin().from('devoluciones').update({
    anulado: true,
    anulado_motivo: String(motivo).trim(),
    anulado_por: String(anulado_por ?? '').trim() || null,
    anulado_en: new Date().toISOString(),
  }).eq('id', params.id).eq('anulado', false);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
