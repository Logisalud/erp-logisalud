export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { exigirArea } from '@logisalud/auth/api';
import { AREAS_ESCRITURA, AREAS_LECTURA } from '@/lib/autorizacion';
import { claveFactoring, documentosPendientesDeIngreso, letrasPendientesDeIngreso } from '@/lib/factoring';

export async function GET(req: NextRequest) {
  const auth = await exigirArea(AREAS_LECTURA);
  if (!auth.ok) return auth.respuesta;

  const documento_id = new URL(req.url).searchParams.get('documento_id');
  if (!documento_id)
    return NextResponse.json({ error: 'documento_id requerido' }, { status: 400 });

  const db = supabaseAdmin();
  const { data, error } = await db
    .from('pagos')
    .select('*')
    .eq('documento_id', documento_id)
    .order('fecha_pago', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ pagos: data ?? [] }, {
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}

export async function POST(req: NextRequest) {
  const auth = await exigirArea(AREAS_ESCRITURA);
  if (!auth.ok) return auth.respuesta;

  const body = await req.json();
  const { documento_id, letra_id, monto, fecha_pago, referencia, voucher_path, retencion, solo_retencion, registrado_por, medio_cobro, cuenta_bancaria_codigo, cheque_numero, cheque_banco, cheque_fecha } = body as {
    documento_id: string;
    letra_id?: string;       // abono a una letra puntual de una factura canjeada
    monto: number;
    fecha_pago: string;
    referencia?: string;
    voucher_path?: string;
    retencion?: number;      // monto de retención de IGV (3%), opcional
    solo_retencion?: boolean; // si true, inserta SOLO la retención (el pago ya existe)
    registrado_por?: string; // quién registra el pago (sin sistema de login, es texto libre)
    medio_cobro?: 'transferencia' | 'efectivo' | 'compensacion' | 'cheque';
    cuenta_bancaria_codigo?: string; // a qué cuenta llegó (transferencia, o la cuenta donde se depositará un cheque)
    cheque_numero?: string;  // solo con medio_cobro='cheque'
    cheque_banco?: string;
    cheque_fecha?: string;   // fecha del cheque: a partir de ahí se puede depositar
  };

  if (!documento_id || !monto || !fecha_pago)
    return NextResponse.json(
      { error: 'documento_id, monto y fecha_pago son requeridos' },
      { status: 400 }
    );
  if (Number(monto) <= 0)
    return NextResponse.json({ error: 'El monto debe ser mayor a 0' }, { status: 400 });
  if (retencion !== undefined && Number(retencion) < 0)
    return NextResponse.json({ error: 'La retención no puede ser negativa' }, { status: 400 });
  if (medio_cobro !== undefined && !['transferencia', 'efectivo', 'compensacion', 'cheque'].includes(medio_cobro))
    return NextResponse.json({ error: 'medio_cobro inválido' }, { status: 400 });
  if (cuenta_bancaria_codigo && medio_cobro !== 'transferencia' && medio_cobro !== 'cheque')
    return NextResponse.json({ error: 'cuenta_bancaria_codigo solo aplica a transferencias y cheques' }, { status: 400 });

  // Un cheque sin número ni fecha no se puede buscar en el talonario ni se
  // sabe cuándo se puede depositar: los dos son obligatorios. El banco
  // girador queda opcional porque no siempre se lee claro en el papel.
  const esCheque = medio_cobro === 'cheque';
  if (esCheque) {
    if (!(cheque_numero ?? '').trim())
      return NextResponse.json({ error: 'Un cheque necesita su número.' }, { status: 400 });
    if (!cheque_fecha)
      return NextResponse.json({ error: 'Un cheque necesita su fecha: es la que dice desde cuándo se puede depositar.' }, { status: 400 });
  } else if (cheque_numero || cheque_banco || cheque_fecha) {
    return NextResponse.json({ error: 'Los datos del cheque solo aplican con medio de cobro «cheque».' }, { status: 400 });
  }
  // La referencia es obligatoria en una compensación y solo ahí. En un
  // depósito el voucher cuenta la historia; acá no hay voucher ni extracto
  // donde mirar, así que lo único que va a quedar dentro de seis meses es
  // lo que alguien escriba hoy: contra qué deuda se cruzó.
  if (medio_cobro === 'compensacion' && !(referencia ?? '').trim())
    return NextResponse.json(
      { error: 'Una compensación necesita que escribas contra qué se compensó.' },
      { status: 400 },
    );

  // Un pago en efectivo entra siempre como "cobrado, por depositar" — sin que
  // nadie tenga que marcarlo manualmente en el momento del registro.
  const esEfectivo = medio_cobro === 'efectivo';
  const esCompensacion = medio_cobro === 'compensacion';
  // Un cheque entra igual que el efectivo: «cobrado, por depositar». La
  // diferencia es CUÁNDO se puede depositar — la dice `cheque_fecha`, no el
  // día en que se recibió.
  const enMano = esEfectivo || esCheque;

  const db = supabaseAdmin();

  const { data: saldoRow } = await db
    .from('v_saldos')
    .select('tiene_letras, factorizado, factoring_entidad')
    .eq('id', documento_id)
    .single();

  // Una factura canjeada por letras solo admite pago si dice a QUÉ letra va.
  //
  // Antes se rechazaba sin más, y con razón: `v_cobros` saca esas facturas de
  // la rama de facturas, su saldo son las letras pendientes, y un pago suelto
  // no bajaba nada. Pero el cliente que paga su letra protestada en cuotas
  // existe (KORMED pagó S/ 3.400 en seis transferencias) y antes terminaba
  // cargado a otra factura. Con `letra_id`, el abono se descuenta de esa letra
  // —ver la migración 20261112— y la letra CONSERVA su estado: una letra
  // protestada que se está pagando de a poco sigue diciendo protestada.
  if (saldoRow?.tiene_letras && !letra_id)
    return NextResponse.json(
      { error: 'Esta factura tiene letras. Elegí a qué letra va el abono, o marcá la letra como pagada si se pagó entera.' },
      { status: 400 }
    );

  if (letra_id) {
    if (!saldoRow?.tiene_letras)
      return NextResponse.json({ error: 'Esta factura no tiene letras: no corresponde un abono a letra.' }, { status: 400 });

    // Dos consultas en vez de un join embebido: el embebido tipa `letras`
    // como arreglo y obliga a castear a ciegas (mismo motivo por el que
    // `lib/estado-cuenta-datos.ts` las separa).
    const { data: vinculo } = await db
      .from('letra_documento')
      .select('monto_aplicado')
      .eq('letra_id', letra_id)
      .eq('documento_id', documento_id)
      .maybeSingle();

    if (!vinculo)
      return NextResponse.json({ error: 'Esa letra no pertenece a esta factura.' }, { status: 400 });

    const { data: letra } = await db
      .from('letras')
      .select('numero_letra, estado')
      .eq('id', letra_id)
      .single();

    if (letra?.estado === 'pagada')
      return NextResponse.json({ error: `La letra ${letra.numero_letra} ya está marcada como pagada.` }, { status: 400 });

    // Se avisa, no se bloquea: igual que una factura, la letra se recorta en
    // cero y de más no puede quedar.
    const { data: previos } = await db
      .from('pagos')
      .select('monto')
      .eq('letra_id', letra_id)
      .eq('documento_id', documento_id);
    const yaAbonado = (previos ?? []).reduce((acc: number, r: { monto: number }) => acc + (Number(r.monto) || 0), 0);
    const pendiente = (Number(vinculo.monto_aplicado) || 0) - yaAbonado;
    if (Number(monto) > pendiente + 0.09)
      return NextResponse.json(
        { error: `El abono (S/ ${Number(monto).toFixed(2)}) supera lo que queda de la letra ${letra?.numero_letra ?? ''} (S/ ${pendiente.toFixed(2)}).` },
        { status: 400 },
      );
  }

  if (saldoRow?.factorizado)
    return NextResponse.json(
      { error: `Esta factura ya fue factorizada${saldoRow.factoring_entidad ? ` (${saldoRow.factoring_entidad})` : ''}. No registres un pago del cliente acá — el cobro le corresponde a la empresa de factoring.` },
      { status: 400 }
    );

  const pendienteDeIngreso = await documentosPendientesDeIngreso(db, [documento_id]);
  if (pendienteDeIngreso.has(documento_id))
    return NextResponse.json(
      { error: 'Esta factura está en factoring (canjeada, pendiente del ingreso al banco). Regístrala desde Factoring → Ingreso al banco, no acá.' },
      { status: 400 }
    );

  // Lo mismo para una LETRA vendida al factor: el cobro ya no le corresponde
  // al cliente. Se mira el par (documento, letra), no la factura entera: otra
  // letra de la misma factura puede seguir cobrándose normal.
  if (letra_id) {
    const letrasEnFactoring = await letrasPendientesDeIngreso(db, [documento_id]);
    if (letrasEnFactoring.has(claveFactoring(documento_id, letra_id)))
      return NextResponse.json(
        { error: 'Esa letra está en factoring (canjeada, pendiente del ingreso al banco). Regístrala desde Factoring → Ingreso al banco, no acá.' },
        { status: 400 }
      );
  }

  // Sin límite de monto: v_cobros ya usa GREATEST(0,...) para que el saldo no baje de cero

  // Guarda anti-duplicado: rechaza una fila idéntica (mismo documento, mismo
  // monto, mismo tipo) creada en los últimos 30 s (protege contra doble envío).
  const hace30s = new Date(Date.now() - 30_000).toISOString();
  const esDuplicadoReciente = async (montoRow: number, tipoRow: 'pago' | 'retencion') => {
    const { data } = await db
      .from('pagos')
      .select('id')
      .eq('documento_id', documento_id)
      .eq('tipo', tipoRow)
      .eq('monto', montoRow)
      .gte('created_at', hace30s)
      .limit(1);
    return !!(data && data.length);
  };

  // Caso "solo retención": el depósito ya se registró antes y solo falta el 3%.
  // Inserta UNA fila tipo='retencion' por 'monto', sin registrar ningún pago.
  if (solo_retencion) {
    if (await esDuplicadoReciente(Number(monto), 'retencion'))
      return NextResponse.json({ error: 'Retención duplicada detectada (mismo monto en los últimos segundos). No se registró de nuevo.' }, { status: 409 });
    const { data, error } = await db
      .from('pagos')
      .insert({
        documento_id,
        monto: Number(monto),
        fecha_pago,
        referencia: 'Retención IGV 3%',
        voucher_path: null,
        tipo: 'retencion',
        registrado_por: registrado_por?.trim() || null,
      })
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ pagos: [data], pago: data });
  }

  if (await esDuplicadoReciente(Number(monto), 'pago'))
    return NextResponse.json({ error: 'Pago duplicado detectado (mismo monto en los últimos segundos). No se registró de nuevo.' }, { status: 409 });

  // El pago real + (opcional) la retención de IGV se insertan juntos: ambos
  // suman en pagos y llevan la factura a saldo 0. La retención se distingue
  // por tipo='retencion' para el desglose y la trazabilidad.
  /*
    Las DOS filas tienen que llevar exactamente las mismas claves.

    PostgREST arma un solo INSERT con la UNIÓN de las claves de todas las
    filas, y la fila que no trae una clave recibe NULL EXPLÍCITO, no el
    DEFAULT de la columna. Por eso un pago en efectivo o en compensación
    con retención reventaba: el pago traía `medio_cobro` y la retención no,
    así que la retención entraba con `medio_cobro` y `estado_verificacion`
    en NULL y Postgres rechazaba el insert entero con «null value in column
    "estado_verificacion" of relation "pagos" violates not-null
    constraint». Con transferencia nunca se vio porque ninguna de las dos
    filas traía la clave y el DEFAULT hacía su trabajo: 30 pagos con
    retención entraron bien, y ni uno solo en efectivo (0 de 153).

    Así que no alcanza con confiar en el DEFAULT: hay que escribir el valor
    en las dos. Y la retención hereda el medio del pago porque es el MISMO
    cobro partido en dos filas — si quedaran con medios distintos, el
    export a Nubecont (que filtra por `medio_cobro`) dejaría una mitad
    afuera y la otra adentro.
  */
  const medioYEstado: Record<string, unknown> = {
    medio_cobro: esCheque ? 'cheque' : esEfectivo ? 'efectivo' : esCompensacion ? 'compensacion' : 'transferencia',
    // Una compensación nace confirmada: no pasó por el banco, así que no hay
    // extracto contra el cual conciliarla. Dejarla pendiente la mandaría para
    // siempre a /pagos-sin-confirmar, donde nadie podría sacarla nunca y
    // terminaría tapando los pagos que sí hay que revisar.
    estado_verificacion: esCompensacion ? 'confirmado' : 'pendiente_confirmar',
    ...(esCompensacion ? { confirmado_en: new Date().toISOString() } : {}),
    ...(enMano ? { estado_efectivo: 'cobrado_por_depositar' } : {}),
    ...(esCheque ? {
      cheque_numero: (cheque_numero ?? '').trim(),
      cheque_banco: (cheque_banco ?? '').trim() || null,
      cheque_fecha,
    } : {}),
    // La retención sigue al abono: si el pago bajó una letra, su retención
    // tiene que bajar la misma letra y no la factura entera.
    ...(letra_id ? { letra_id } : {}),
    ...(cuenta_bancaria_codigo ? { cuenta_bancaria_codigo } : {}),
  };

  const rows: Record<string, unknown>[] = [{
    documento_id,
    monto: Number(monto),
    fecha_pago,
    referencia: referencia ?? null,
    voucher_path: voucher_path ?? null,
    tipo: 'pago',
    registrado_por: registrado_por?.trim() || null,
    ...medioYEstado,
  }];
  if (retencion !== undefined && Number(retencion) > 0) {
    rows.push({
      documento_id,
      monto: Number(retencion),
      fecha_pago,
      referencia: 'Retención IGV 3%',
      voucher_path: null,
      tipo: 'retencion',
      registrado_por: registrado_por?.trim() || null,
      ...medioYEstado,
    });
  }

  const { data, error } = await db.from('pagos').insert(rows).select();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ pagos: data, pago: data?.[0] });
}
