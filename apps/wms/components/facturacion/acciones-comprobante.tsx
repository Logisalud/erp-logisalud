'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { AlertCircle, CheckCircle2, Loader2, Send } from 'lucide-react'
import { crearFacturaAccion, crearNotaCreditoAccion, descartarComprobanteAccion, emitirComprobanteAccion } from '@/app/acciones-facturacion'
import { CAUSAS_NOTA_CREDITO, MOTIVOS_NOTA_CREDITO, calcularTotales, formatoSoles, motivoEsTotal, sustentoDeNota, validarCausaNota, type CausaNotaCredito, type ComprobanteVista, type LineaComprobante, type MotivoNotaCredito, type BorradorFactura } from '@/domain/facturacion'
import { DocumentoComprobante, TablaItems } from './documento-comprobante'
import { usePreciosEditables } from './precios-editables'

type Aviso = { tipo: 'error' | 'ok'; texto: string } | null

function MensajeAviso({ aviso }: { aviso: Aviso }) {
  if (!aviso) return null
  const ok = aviso.tipo === 'ok'
  const Icono = ok ? CheckCircle2 : AlertCircle
  return (
    <p role={ok ? 'status' : 'alert'} className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${ok ? 'border-green-200 bg-green-50 text-green-900' : 'border-red-200 bg-red-50 text-red-900'}`} data-testid={ok ? 'aviso-ok' : 'aviso-error'}>
      <Icono className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{aviso.texto}
    </p>
  )
}

/** «Crear factura» desde la vista previa: guarda el borrador y lleva al comprobante. */
export function BotonCrearFactura({ salidaId }: { salidaId: string }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [aviso, setAviso] = useState<Aviso>(null)
  return (
    <div className="space-y-2">
      <button type="button" className="btn-primary" disabled={pend} data-testid="crear-factura"
        onClick={() => start(async () => { const r = await crearFacturaAccion(salidaId); if (r.ok) router.push(`/facturacion/${r.id}`); else setAviso({ tipo: 'error', texto: r.mensaje }) })}>
        {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{pend ? 'Guardando…' : 'Crear factura (borrador)'}
      </button>
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** La vista previa de la factura y «Crear factura». Facturación (Arlette y Marycielo) puede cambiar el V/U con su motivo. */
export function FacturaConPrecios({ borrador, puedeCambiar }: { borrador: BorradorFactura; puedeCambiar: boolean }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [aviso, setAviso] = useState<Aviso>(null)
  const p = usePreciosEditables(borrador.lineas, { activo: puedeCambiar })
  const crear = () => start(async () => {
    if (p.errores.length) { setAviso({ tipo: 'error', texto: p.errores.join('. ') }); return }
    const r = await crearFacturaAccion(borrador.salidaId, p.cambios)
    if (r.ok) router.push(`/facturacion/${r.id}`); else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return (
    <div className="space-y-4">
      <DocumentoComprobante d={{ ...borrador, tipo: 'FACTURA', salidaNumero: undefined, lineas: p.lineas, totales: calcularTotales(p.lineas) }} extra={p.columna} />
      {puedeCambiar && !p.campoMotivo && <p className="text-sm text-gray-600" data-testid="ayuda-vu">¿Otro precio? Escribe el nuevo V/U (sin IGV) en la columna «Nuevo V/U».</p>}
      {p.campoMotivo && <div className="max-w-xl">{p.campoMotivo}</div>}
      <div className="space-y-2">
        <button type="button" className="btn-primary" disabled={pend} data-testid="crear-factura" onClick={crear}>
          {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{pend ? 'Guardando…' : 'Crear factura (borrador)'}
        </button>
        <MensajeAviso aviso={aviso} />
      </div>
    </div>
  )
}

/** Emitir / reintentar / descartar un comprobante que todavía no está emitido. */
export function AccionesComprobante({ c, entorno }: { c: Pick<ComprobanteVista, 'id' | 'estado' | 'tipo'>; entorno: string }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [aviso, setAviso] = useState<Aviso>(null)
  const [descartando, setDescartando] = useState(false)
  const [motivo, setMotivo] = useState('')
  if (c.estado === 'EMITIDO' || c.estado === 'DESCARTADO') return null

  const emitir = () => start(async () => {
    setAviso(null)
    const r = await emitirComprobanteAccion(c.id)
    setAviso(r.ok ? { tipo: 'ok', texto: `Emitido: ${r.numero}` } : { tipo: 'error', texto: r.mensaje })
    router.refresh()
  })
  const descartar = () => start(async () => {
    const r = await descartarComprobanteAccion(c.id, motivo)
    if (r.ok) { setDescartando(false); router.refresh() } else setAviso({ tipo: 'error', texto: r.mensaje })
  })

  return (
    <div className="space-y-3" data-testid="acciones-comprobante">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary" disabled={pend} onClick={emitir} data-testid="emitir-comprobante">
          {pend ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
          {c.estado === 'ENVIANDO' ? 'Reintentar envío' : `Emitir en ${entorno}`}
        </button>
        {c.estado === 'BORRADOR' && !descartando && <button type="button" className="btn-secondary" disabled={pend} onClick={() => setDescartando(true)} data-testid="descartar-comprobante">Descartar</button>}
      </div>
      {descartando && (
        <div className="max-w-lg space-y-2 rounded-md border border-gray-200 p-3">
          <label htmlFor="motivo-descarte" className="etiqueta">¿Por qué se descarta?</label>
          <input id="motivo-descarte" className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: el cliente pidió otra razón social" aria-describedby="ayuda-descarte" data-testid="motivo-descarte" />
          <p id="ayuda-descarte" className="text-xs text-gray-600">Escribe al menos 5 letras: queda en el historial del comprobante.</p>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" disabled={pend || motivo.trim().length < 5} onClick={descartar} data-testid="confirmar-descarte">Descartar borrador</button>
            <button type="button" className="btn-secondary" onClick={() => setDescartando(false)}>Volver</button>
          </div>
        </div>
      )}
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** Nota de crédito de una factura emitida: 01 y 06 toman todo lo que queda; 07 deja elegir cantidades por ítem. */
export function FormularioNotaCredito({ factura, devuelto, puedeCambiar = false }: { factura: ComprobanteVista; devuelto: Record<number, number>; puedeCambiar?: boolean }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState<MotivoNotaCredito>('07')
  const [causa, setCausa] = useState<CausaNotaCredito | ''>('')
  const [detalle, setDetalle] = useState('')
  const [cant, setCant] = useState<Record<number, string>>({})
  const [aviso, setAviso] = useState<Aviso>(null)

  const yaDevuelto = (l: LineaComprobante) => devuelto[l.item] ?? 0
  const queda = (l: LineaComprobante) => Math.max(0, l.cantidad - yaDevuelto(l))
  const precios = usePreciosEditables(factura.lineas, { activo: puedeCambiar, tope: true, filtro: (l) => queda(l) > 0 })
  const total = precios.lineas.reduce((s, l) => {
    const n = motivoEsTotal(motivo) ? queda(l) : Number(cant[l.item] || 0)
    return s + (l.bonificacion ? 0 : (l.total / l.cantidad) * Math.min(n, queda(l)))
  }, 0)

  if (!abierto) return <button type="button" className="btn-secondary" onClick={() => setAbierto(true)} data-testid="abrir-nota-credito">Nueva nota de crédito</button>

  const crear = () => start(async () => {
    const cantidades: Record<number, number> = {}
    for (const [k, v] of Object.entries(cant)) if (Number(v) > 0) cantidades[Number(k)] = Number(v)
    const falta = validarCausaNota(causa, detalle)
    if (falta || !causa) { setAviso({ tipo: 'error', texto: falta ?? 'Elige por qué se hace la nota de crédito' }); return }
    if (precios.errores.length) { setAviso({ tipo: 'error', texto: precios.errores.join('. ') }); return }
    const r = await crearNotaCreditoAccion(factura.id, motivo, causa, sustentoDeNota(causa, detalle), cantidades, precios.cambios)
    if (r.ok) router.push(`/facturacion/${r.id}`); else setAviso({ tipo: 'error', texto: r.mensaje })
  })

  return (
    <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-4" aria-labelledby="titulo-nc" data-testid="formulario-nota-credito">
      <h2 id="titulo-nc" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Nueva nota de crédito</h2>
      <div className="grid gap-3 md:grid-cols-2">
        <div><label htmlFor="causa-nc" className="etiqueta">¿Por qué se hace la nota?</label>
          <select id="causa-nc" className="campo" value={causa} onChange={(e) => setCausa(e.target.value as CausaNotaCredito | '')} aria-describedby="ayuda-causa" data-testid="causa-nc">
            <option value="">Elige el motivo</option>
            {(Object.keys(CAUSAS_NOTA_CREDITO) as CausaNotaCredito[]).map((c) => <option key={c} value={c}>{CAUSAS_NOTA_CREDITO[c]}</option>)}
          </select>
          <p id="ayuda-causa" className="mt-1 text-xs text-gray-600">Sirve para medir por qué salen notas de crédito.</p></div>
        <div><label htmlFor="motivo-nc" className="etiqueta">Motivo SUNAT</label>
          <select id="motivo-nc" className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value as MotivoNotaCredito)} data-testid="motivo-nc">
            {(Object.keys(MOTIVOS_NOTA_CREDITO) as MotivoNotaCredito[]).map((m) => <option key={m} value={m}>{m} · {MOTIVOS_NOTA_CREDITO[m]}</option>)}
          </select></div>
        <div className="md:col-span-2"><label htmlFor="sustento-nc" className="etiqueta">{causa === 'OTRO' ? '¿Cuál es el motivo?' : 'Detalle (opcional)'}</label>
          <input id="sustento-nc" className="campo" value={detalle} onChange={(e) => setDetalle(e.target.value)} required={causa === 'OTRO'} aria-invalid={causa === 'OTRO' && detalle.trim().length > 0 && detalle.trim().length < 5 ? true : undefined}
            placeholder={causa === 'OTRO' ? 'Ej.: el cliente cambió de sede y no recibió' : 'Ej.: 2 cajas con el empaque roto'} aria-describedby="ayuda-sustento" data-testid="sustento-nc" />
          <p id="ayuda-sustento" className="mt-1 text-xs text-gray-600" data-testid="sustento-vista">{causa
            ? <>Sale impreso en la nota: <span className="font-medium text-gray-900">«{sustentoDeNota(causa, detalle) || '…'}»</span></>
            : 'Elige primero el motivo; el detalle se agrega al texto impreso.'}</p></div>
      </div>
      <TablaItems lineas={precios.lineas} extra={[...(precios.columna ? [precios.columna] : []), {
        titulo: motivoEsTotal(motivo) ? 'Se devuelve' : 'Devolver',
        celda: (l) => motivoEsTotal(motivo) || queda(l) === 0
          ? <span className="tabular text-gray-700">{queda(l) === 0 ? 'ya devuelto' : queda(l).toLocaleString('es-PE')}</span>
          : <span className="inline-flex items-center gap-1"><label htmlFor={`nc-${l.item}`} className="sr-only">Cantidad a devolver del ítem {l.item}</label>
              <input id={`nc-${l.item}`} type="number" inputMode="decimal" min={0} max={queda(l)} step="any" className="campo !w-24 text-right tabular" value={cant[l.item] ?? ''} placeholder="0"
                onChange={(e) => setCant((x) => ({ ...x, [l.item]: e.target.value }))} data-testid="cantidad-nc" /><span className="text-xs text-gray-600">/ {queda(l).toLocaleString('es-PE')}</span></span>,
      }]} />
      {precios.campoMotivo && <div className="max-w-xl">{precios.campoMotivo}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-700">Total aproximado de la nota: <span className="tabular font-semibold text-gray-900" data-testid="total-nc">S/ {formatoSoles(total)}</span></p>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary" onClick={() => setAbierto(false)}>Cancelar</button>
          <button type="button" className="btn-primary" disabled={pend || !!validarCausaNota(causa, detalle) || total <= 0} onClick={crear} data-testid="crear-nota-credito">{pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Crear nota (borrador)</button>
        </div>
      </div>
      <MensajeAviso aviso={aviso} />
    </section>
  )
}
