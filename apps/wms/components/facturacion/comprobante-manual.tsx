'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import { AlertCircle, Info, Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { buscarClientesFacturaAccion, crearComprobanteManualAccion, productosFacturaAccion } from '@/app/acciones-facturacion'
import {
  armarComprobanteManual, CAUSAS_NOTA_CREDITO, formatoSoles, MOTIVOS_NOTA_CREDITO, precioCambiado, sustentoDeNota, type Afectacion, type CausaNotaCredito,
  type ClienteParaFactura, type LineaManual, type MotivoNotaCredito, type ProductoParaFactura, type TipoComprobante,
} from '@/domain/facturacion'

type Resultado<T> = { ok: true; items: T[] } | { ok: false; mensaje: string }

/** Campo que busca mientras se escribe (desde 2 letras) y muestra una lista para elegir; teclado: flechas, Enter y Escape. */
function Buscador<T>({ id, etiqueta, placeholder, buscar, render, clave, onElegir, deshabilitado, testid, ayuda }: {
  id: string; etiqueta: string; placeholder: string; buscar: (q: string) => Promise<Resultado<T>>; render: (x: T) => React.ReactNode; clave: (x: T) => string
  onElegir: (x: T) => void; deshabilitado?: boolean; testid: string; ayuda?: string
}) {
  const lista = useId()
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const [res, setRes] = useState<T[]>([])
  const [aviso, setAviso] = useState('')
  const [activo, setActivo] = useState(-1)
  const vez = useRef(0)

  useEffect(() => {
    const t0 = q.trim()
    if (t0.length < 2) { setRes([]); setAviso(''); setBuscando(false); return }
    const n = ++vez.current
    setBuscando(true)
    const t = setTimeout(async () => {
      const r = await buscar(t0).catch((): Resultado<T> => ({ ok: false, mensaje: 'No se pudo buscar ahora. Puedes escribir los datos a mano.' }))
      if (n !== vez.current) return
      setBuscando(false); setActivo(-1)
      if (r.ok) { setRes(r.items); setAviso(r.items.length ? '' : 'Nada coincide en Pedidos. Revisa lo que escribiste.') } else { setRes([]); setAviso(r.mensaje) }
    }, 300)
    return () => clearTimeout(t)
  }, [q, buscar])

  const elegir = (x: T) => { onElegir(x); setQ(''); setAbierto(false); setRes([]) }
  const visible = abierto && q.trim().length >= 2 && (buscando || res.length > 0 || !!aviso)
  return (
    <div className="relative">
      <label htmlFor={id} className="etiqueta">{etiqueta}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden />
        <input id={id} className="campo pl-10 pr-9" value={q} autoComplete="off" placeholder={placeholder} disabled={deshabilitado} data-testid={testid}
          role="combobox" aria-expanded={visible} aria-controls={lista} aria-autocomplete="list" aria-activedescendant={activo >= 0 ? `${lista}-${activo}` : undefined}
          aria-describedby={ayuda ? `${id}-ayuda` : undefined}
          onChange={(e) => { setQ(e.target.value); setAbierto(true) }} onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 150)}
          onKeyDown={(e) => {
            if (!visible) return
            if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((a) => Math.min(res.length - 1, a + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(0, a - 1)) }
            else if (e.key === 'Enter' && activo >= 0 && res[activo]) { e.preventDefault(); elegir(res[activo]) }
            else if (e.key === 'Escape') setAbierto(false)
          }} />
        {buscando && <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-500" aria-hidden />}
      </div>
      {ayuda && <p id={`${id}-ayuda`} className="mt-1 text-xs text-gray-600">{ayuda}</p>}
      {visible && (
        <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-md" data-testid={`${testid}-resultados`}>
          {buscando && res.length === 0 ? <p className="px-3 py-2 text-sm text-gray-600" role="status">Buscando en Pedidos…</p>
            : aviso ? <p className="px-3 py-2 text-sm text-gray-700" role="status" data-testid={`${testid}-aviso`}>{aviso}</p>
            : (
              <ul id={lista} role="listbox" aria-label={etiqueta} className="max-h-72 overflow-y-auto">
                {res.map((x, i) => (
                  <li key={clave(x)} id={`${lista}-${i}`} role="option" aria-selected={i === activo} data-testid={`${testid}-opcion`}
                    onMouseDown={(e) => { e.preventDefault(); elegir(x) }}
                    className={`cursor-pointer border-b border-gray-100 px-3 py-2 last:border-0 ${i === activo ? 'bg-logisalud-green/10' : 'hover:bg-gray-50'}`}>
                    {render(x)}
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  )
}

const lineaVacia = (): LineaManual => ({ productoCodigo: '', descripcion: '', unidad: 'UND', cantidad: 1, precioUnitario: 0, afectacion: 'GRAVADO', tasaIgv: 18, precioLista: null })
const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')))

/**
 * 0090: «Nueva factura» de cero (sin orden del WMS: no mueve stock) y «Nueva nota de crédito» de una factura que no está en el WMS.
 * El cliente y los productos se buscan en Pedidos: se llenan solos el RUC, la razón social, la dirección, la vendedora, la condición de pago y el precio
 * de la lista del cliente (que se puede cambiar). Todo se puede escribir a mano si Pedidos no lo tiene.
 */
export function FormularioComprobanteManual({ tipo, hoy, observaciones, referencial }: { tipo: TipoComprobante; hoy: string; observaciones: string; referencial: number }) {
  const router = useRouter()
  const nota = tipo === 'NOTA_CREDITO'
  const [pend, start] = useTransition()
  const [clienteId, setClienteId] = useState('')
  const [avisoCliente, setAvisoCliente] = useState('')
  const [cliente, setCliente] = useState({ nombre: '', documento: '', direccion: '' })
  const [vendedorCodigo, setVendedorCodigo] = useState('')
  const [vendedorNombre, setVendedorNombre] = useState('')
  const [dias, setDias] = useState('0')
  const [condicion, setCondicion] = useState('')
  const [fecha, setFecha] = useState(hoy)
  const [pedido, setPedido] = useState('')
  const [guia, setGuia] = useState('')
  const [refNumero, setRefNumero] = useState('')
  const [refFecha, setRefFecha] = useState('')
  const [motivo, setMotivo] = useState<MotivoNotaCredito | ''>('')
  const [causa, setCausa] = useState<CausaNotaCredito | ''>('')
  const [detalle, setDetalle] = useState('')
  const [lineas, setLineas] = useState<(LineaManual & { _k: number; _cant: string; _precio: string })[]>([])
  const [errores, setErrores] = useState<string[]>([])
  const k = useRef(0)

  const datos = useMemo(() => ({
    tipo, cliente, vendedorCodigo, vendedorNombre, diasCredito: Number(dias) || 0, condicionPago: condicion || undefined, fechaEmision: nota ? hoy : fecha,
    pedidoNumero: pedido, guia, referencia: nota ? { numero: refNumero, fecha: refFecha } : undefined, motivo: motivo || undefined, causa, detalle,
    lineas: lineas.map(({ _k, _cant, _precio, ...l }) => ({ ...l, cantidad: num(_cant), precioUnitario: num(_precio) })),
  }), [tipo, cliente, vendedorCodigo, vendedorNombre, dias, condicion, nota, hoy, fecha, pedido, guia, refNumero, refFecha, motivo, causa, detalle, lineas])
  const armado = useMemo(() => armarComprobanteManual(datos, { hoy, textoObservaciones: nota ? '' : observaciones, referencial }), [datos, hoy, nota, observaciones, referencial])
  const totales = armado.ok ? armado.comprobante.totales : null

  const buscarClientes = useMemo(() => async (q: string): Promise<Resultado<ClienteParaFactura>> => {
    const r = await buscarClientesFacturaAccion(q); return r.ok ? { ok: true, items: r.clientes } : r
  }, [])
  const buscarProductos = useMemo(() => async (q: string): Promise<Resultado<ProductoParaFactura>> => {
    const r = await productosFacturaAccion(clienteId, q); return r.ok ? { ok: true, items: r.productos } : r
  }, [clienteId])

  const elegirCliente = (c: ClienteParaFactura) => {
    setClienteId(c.clienteId)
    setCliente({ nombre: c.nombre, documento: c.documento, direccion: c.direccion ?? '' })
    setVendedorCodigo(c.vendedor?.codigo ?? ''); setVendedorNombre(c.vendedor?.nombre ?? '')
    setDias(String(c.condicionPago?.dias ?? 0)); setCondicion(c.condicionPago?.nombre ?? '')
    setAvisoCliente(c.tipoComprobante === 'BOLETA' ? 'En Pedidos este cliente solo admite boleta: revisa antes de facturarle.' : !c.direccion ? 'En Pedidos este cliente no tiene dirección fiscal: escríbela.' : '')
  }
  const agregar = (l: LineaManual) => setLineas((xs) => [...xs, { ...l, _k: ++k.current, _cant: String(l.cantidad), _precio: l.precioUnitario ? String(l.precioUnitario) : '' }])
  const elegirProducto = (p: ProductoParaFactura) => agregar({ productoCodigo: p.productoCodigo, descripcion: p.descripcion, unidad: p.unidad, cantidad: 1, precioUnitario: p.precioUnitario ?? 0, afectacion: p.afectacion, tasaIgv: p.tasaIgv, precioLista: p.precioUnitario })
  const cambiar = (key: number, c: Partial<LineaManual & { _cant: string; _precio: string }>) => setLineas((xs) => xs.map((x) => (x._k === key ? { ...x, ...c } : x)))
  const crear = () => start(async () => {
    if (!armado.ok) { setErrores(armado.errores); return }
    setErrores([])
    const r = await crearComprobanteManualAccion(datos)
    if (r.ok) router.push(`/facturacion/${r.id}`); else setErrores([r.mensaje])
  })
  const limpiarCliente = () => { setClienteId(''); setAvisoCliente('') }

  return (
    <div className="space-y-6" data-testid={nota ? 'form-nota-manual' : 'form-factura-manual'}>
      {nota && (
        <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" aria-labelledby="t-ref">
          <h2 id="t-ref" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">La factura que se corrige</h2>
          <p className="text-sm text-gray-600">Para una factura que no está en el WMS (emitida antes o desde el panel de Nubefact). Si la factura está en el WMS, haz la nota desde esa factura.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="ref-numero" className="etiqueta">Serie y número</label>
              <input id="ref-numero" className="campo tabular uppercase" placeholder="F001-1234" value={refNumero} onChange={(e) => setRefNumero(e.target.value)} data-testid="ref-numero" autoComplete="off" /></div>
            <div><label htmlFor="ref-fecha" className="etiqueta">Fecha de la factura</label>
              <input id="ref-fecha" type="date" className="campo tabular" max={hoy} value={refFecha} onChange={(e) => setRefFecha(e.target.value)} data-testid="ref-fecha" /></div>
            <div><label htmlFor="causa-manual" className="etiqueta">¿Por qué se hace la nota?</label>
              <select id="causa-manual" className="campo" value={causa} onChange={(e) => setCausa(e.target.value as CausaNotaCredito | '')} data-testid="causa-manual">
                <option value="">Elige…</option>
                {(Object.keys(CAUSAS_NOTA_CREDITO) as CausaNotaCredito[]).map((c) => <option key={c} value={c}>{CAUSAS_NOTA_CREDITO[c]}</option>)}
              </select></div>
            <div><label htmlFor="motivo-manual" className="etiqueta">Motivo SUNAT</label>
              <select id="motivo-manual" className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value as MotivoNotaCredito | '')} data-testid="motivo-manual">
                <option value="">Elige…</option>
                {(Object.keys(MOTIVOS_NOTA_CREDITO) as MotivoNotaCredito[]).map((m) => <option key={m} value={m}>{m} · {MOTIVOS_NOTA_CREDITO[m]}</option>)}
              </select></div>
            <div className="sm:col-span-2"><label htmlFor="detalle-manual" className="etiqueta">{causa === 'OTRO' ? '¿Cuál es el motivo?' : 'Detalle (opcional)'}</label>
              <input id="detalle-manual" className="campo" value={detalle} onChange={(e) => setDetalle(e.target.value)} data-testid="detalle-manual" aria-required={causa === 'OTRO'} />
              {causa && <p className="mt-1 text-xs text-gray-600" data-testid="sustento-manual-vista">Sale impreso en la nota: «{sustentoDeNota(causa, detalle) || '…'}»</p>}</div>
          </div>
        </section>
      )}

      <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" aria-labelledby="t-cliente">
        <h2 id="t-cliente" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Cliente</h2>
        <Buscador id="buscar-cliente" etiqueta="Buscar en Pedidos" placeholder="RUC o razón social" buscar={buscarClientes} clave={(c) => c.clienteId} onElegir={elegirCliente} testid="buscar-cliente"
          ayuda="Al elegirlo se llenan el RUC, la razón social, la dirección, la vendedora y la condición de pago. Puedes cambiarlos."
          render={(c) => (<><p className="font-medium text-gray-900">{c.nombre || 'Sin razón social'}</p><p className="text-xs text-gray-600"><span className="tabular">RUC {c.documento || '—'}</span>{c.vendedor?.nombre ? ` · ${c.vendedor.nombre}` : ''}{c.condicionPago ? ` · ${c.condicionPago.nombre}` : ''}</p></>)} />
        {avisoCliente && <p className="flex items-start gap-2 text-sm text-amber-900" role="status" data-testid="aviso-cliente"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{avisoCliente}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="cli-ruc" className="etiqueta">RUC</label>
            <input id="cli-ruc" className="campo tabular" inputMode="numeric" maxLength={11} value={cliente.documento} onChange={(e) => { limpiarCliente(); setCliente({ ...cliente, documento: e.target.value.replace(/\D/g, '') }) }} data-testid="cli-ruc" /></div>
          <div><label htmlFor="cli-nombre" className="etiqueta">Razón social</label>
            <input id="cli-nombre" className="campo" value={cliente.nombre} onChange={(e) => setCliente({ ...cliente, nombre: e.target.value })} data-testid="cli-nombre" /></div>
          <div className="sm:col-span-2"><label htmlFor="cli-direccion" className="etiqueta">Dirección fiscal</label>
            <input id="cli-direccion" className="campo" value={cliente.direccion} onChange={(e) => setCliente({ ...cliente, direccion: e.target.value })} data-testid="cli-direccion" /></div>
          <div><label htmlFor="cli-vendedor" className="etiqueta">Código de la vendedora (opcional)</label>
            <input id="cli-vendedor" className="campo tabular" value={vendedorCodigo} onChange={(e) => setVendedorCodigo(e.target.value)} data-testid="cli-vendedor" />
            {vendedorNombre && <p className="mt-1 text-xs text-gray-600">{vendedorNombre}</p>}</div>
          {!nota && (
            <div><label htmlFor="cli-dias" className="etiqueta">Días de crédito</label>
              <input id="cli-dias" className="campo tabular" inputMode="numeric" value={dias} onChange={(e) => { setDias(e.target.value.replace(/\D/g, '')); setCondicion('') }} data-testid="cli-dias" />
              <p className="mt-1 text-xs text-gray-600">{Number(dias) > 0 ? `Crédito ${Number(dias)} días` : 'Contado'}{condicion ? ` · en Pedidos: ${condicion}` : ''}</p></div>
          )}
        </div>
      </section>

      {!nota && (
        <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" aria-labelledby="t-datos">
          <h2 id="t-datos" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Datos de la factura</h2>
          <p className="flex items-start gap-2 text-sm text-gray-700"><Info className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden />Esta factura no sale de una orden del WMS: no mueve stock.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label htmlFor="fac-fecha" className="etiqueta">Fecha de emisión</label>
              <input id="fac-fecha" type="date" className="campo tabular" max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} data-testid="fac-fecha" /></div>
            <div><label htmlFor="fac-pedido" className="etiqueta">N.° de pedido (opcional)</label>
              <input id="fac-pedido" className="campo tabular" value={pedido} onChange={(e) => setPedido(e.target.value)} data-testid="fac-pedido" /></div>
            <div><label htmlFor="fac-guia" className="etiqueta">Guía de remisión (opcional)</label>
              <input id="fac-guia" className="campo tabular uppercase" placeholder="T001-123" value={guia} onChange={(e) => setGuia(e.target.value)} data-testid="fac-guia" /></div>
          </div>
        </section>
      )}

      <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4" aria-labelledby="t-items">
        <h2 id="t-items" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Productos</h2>
        <Buscador id="buscar-producto" etiqueta="Buscar producto en la lista del cliente" placeholder="Código o descripción" buscar={buscarProductos} clave={(p) => p.productoCodigo} onElegir={elegirProducto}
          deshabilitado={!clienteId} testid="buscar-producto"
          ayuda={clienteId ? 'El precio sale de la lista del cliente y se puede cambiar.' : 'Elige el cliente en Pedidos para buscar con su precio, o agrega la línea a mano.'}
          render={(p) => (<><p className="font-medium text-gray-900"><span className="tabular">{p.productoCodigo}</span> · {p.descripcion}</p><p className="text-xs text-gray-600">{p.precioUnitario == null ? 'No está en su lista: escribe el precio' : <span className="tabular">S/ {formatoSoles(p.precioUnitario)} con IGV</span>}{p.afectacion === 'INAFECTO' ? ' · inafecto' : ''}</p></>)} />
        <button type="button" className="btn-secondary btn-sm" onClick={() => agregar(lineaVacia())} data-testid="agregar-linea"><Plus className="h-4 w-4" aria-hidden />Agregar línea a mano</button>
        {lineas.length === 0 ? <p className="rounded-md border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-600" data-testid="sin-lineas">Todavía no hay productos.</p> : (
          <ol className="space-y-3">
            {lineas.map((l, i) => {
              const cant = num(l._cant); const precio = num(l._precio)
              const cambiado = precioCambiado({ precioUnitario: precio, precioLista: l.precioLista })
              const pre = `l${l._k}`
              return (
                <li key={l._k} className="rounded-md border border-gray-200 p-3" data-testid="linea-manual">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-gray-900">Ítem {i + 1}</span>
                    <button type="button" className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-gray-700 hover:bg-gray-100" onClick={() => setLineas((xs) => xs.filter((x) => x._k !== l._k))} data-testid="quitar-linea">
                      <Trash2 className="h-4 w-4" aria-hidden />Quitar</button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,8rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,8rem)_minmax(0,1fr)_6rem_8rem_9rem]">
                    <div><label htmlFor={`${pre}-cod`} className="etiqueta">Código</label>
                      <input id={`${pre}-cod`} className="campo tabular" value={l.productoCodigo} onChange={(e) => cambiar(l._k, { productoCodigo: e.target.value })} data-testid="linea-codigo" /></div>
                    <div><label htmlFor={`${pre}-desc`} className="etiqueta">Descripción</label>
                      <input id={`${pre}-desc`} className="campo" value={l.descripcion} onChange={(e) => cambiar(l._k, { descripcion: e.target.value })} data-testid="linea-descripcion" /></div>
                    <div><label htmlFor={`${pre}-cant`} className="etiqueta">Cantidad</label>
                      <input id={`${pre}-cant`} className="campo tabular" inputMode="decimal" value={l._cant} onChange={(e) => cambiar(l._k, { _cant: e.target.value })} data-testid="linea-cantidad" /></div>
                    <div><label htmlFor={`${pre}-precio`} className="etiqueta">P/U con IGV</label>
                      <input id={`${pre}-precio`} className="campo tabular" inputMode="decimal" value={l._precio} onChange={(e) => cambiar(l._k, { _precio: e.target.value })} data-testid="linea-precio" aria-describedby={`${pre}-lista`} /></div>
                    <div><label htmlFor={`${pre}-afec`} className="etiqueta">IGV</label>
                      <select id={`${pre}-afec`} className="campo" value={l.afectacion} onChange={(e) => { const a = e.target.value as Afectacion; cambiar(l._k, { afectacion: a, tasaIgv: a === 'GRAVADO' ? (l.tasaIgv || 18) : 0 }) }} data-testid="linea-afectacion">
                        <option value="GRAVADO">Gravado</option><option value="INAFECTO">Inafecto</option>
                      </select></div>
                  </div>
                  <p id={`${pre}-lista`} className="mt-2 flex flex-wrap gap-x-3 text-xs text-gray-600">
                    {l.precioLista != null && <span className="tabular">Lista del cliente: S/ {formatoSoles(l.precioLista)}</span>}
                    {cambiado && <span className="inline-flex items-center gap-1 font-medium text-amber-900" data-testid="precio-cambiado"><Info className="h-3.5 w-3.5" aria-hidden />Precio cambiado</span>}
                    {Number.isFinite(cant) && Number.isFinite(precio) && <span className="tabular">Importe: S/ {formatoSoles(Math.round(cant * precio * 100) / 100)}</span>}
                    {precio === 0 && <span>Va como bonificación (gratuita)</span>}
                  </p>
                </li>
              )
            })}
          </ol>
        )}
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-4" aria-labelledby="t-totales" data-testid="totales-manual">
        <h2 id="t-totales" className="sr-only">Totales</h2>
        {totales ? (
          <dl className="ml-auto grid max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            <dt className="text-gray-600">Gravada</dt><dd className="text-right tabular">S/ {formatoSoles(totales.gravada)}</dd>
            {totales.inafecta > 0 && <><dt className="text-gray-600">Inafecta</dt><dd className="text-right tabular">S/ {formatoSoles(totales.inafecta)}</dd></>}
            {totales.gratuita > 0 && <><dt className="text-gray-600">Gratuita</dt><dd className="text-right tabular">S/ {formatoSoles(totales.gratuita)}</dd></>}
            <dt className="text-gray-600">IGV</dt><dd className="text-right tabular">S/ {formatoSoles(totales.igv)}</dd>
            <dt className="font-semibold text-gray-900">Total</dt><dd className="text-right font-semibold tabular text-gray-900" data-testid="total-manual">S/ {nota ? '−' : ''}{formatoSoles(totales.total)}</dd>
          </dl>
        ) : <p className="text-sm text-gray-600" data-testid="totales-pendientes">El total aparece cuando el comprobante está completo.</p>}
      </section>

      {errores.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" data-testid="errores-manual">
          <p className="flex items-center gap-2 font-medium"><AlertCircle className="h-4 w-4" aria-hidden />Falta corregir:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-6">{errores.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      <button type="button" className="btn-primary" disabled={pend} onClick={crear} data-testid="crear-manual">
        {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{pend ? 'Guardando…' : nota ? 'Crear nota de crédito (borrador)' : 'Crear factura (borrador)'}
      </button>
      <p className="text-sm text-gray-600">Se guarda como borrador; se emite en Nubefact en el paso siguiente.</p>
    </div>
  )
}
