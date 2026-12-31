'use client'

import { useState, useTransition } from 'react'
import { Download, FileUp } from 'lucide-react'
import { crearProductosClienteAccion, revisarExcelProductosAccion } from '@/app/acciones-productos-cliente'
import { COLUMNAS_PRODUCTO_CLIENTE, revisarProductosCliente, type ProductoCliente, type RevisionProductos } from '@/domain/productos-cliente'
import { CampoVencimiento } from './campo-vencimiento'
import { Aviso } from './entradas/aviso'
import { useAccion } from './usar-accion'

const plural = (n: number) => `${n.toLocaleString('es-PE')} ${n === 1 ? 'producto' : 'productos'}`
const VACIO: ProductoCliente = { codigo: '', descripcion: '' }

/** 0095: registrar productos de un cliente de almacenamiento, con un Excel o uno por uno. */
export function ProductosDeCliente({ clientes }: { clientes: { id: string; nombre: string }[] }) {
  const { pendiente, mensaje, ejecutar, limpiar } = useAccion()
  const [leyendo, empezar] = useTransition()
  const [cliente, setCliente] = useState(clientes.length === 1 ? clientes[0].id : '')
  const [modo, setModo] = useState<'excel' | 'uno'>('excel')
  const [archivo, setArchivo] = useState(''); const [revision, setRevision] = useState<RevisionProductos | null>(null)
  const [uno, setUno] = useState<ProductoCliente>(VACIO)
  const [error, setError] = useState<string | null>(null)
  const nombre = clientes.find((c) => c.id === cliente)?.nombre
  const reiniciar = () => { limpiar(); setError(null); setRevision(null); setArchivo('') }

  function leer(f: File | undefined) {
    if (!f) return
    reiniciar(); setArchivo(f.name)
    const datos = new FormData(); datos.set('archivo', f)
    empezar(async () => {
      try {
        const r = await revisarExcelProductosAccion(datos)
        if (r.ok) setRevision(r.revision); else setError(r.mensaje)
      } catch { setError('No se pudo leer el archivo. Revisa tu conexión y vuelve a intentar.') }
    })
  }
  function registrar(productos: ProductoCliente[]) {
    if (!cliente) { setError('Elige el cliente.'); return }
    setError(null)
    ejecutar(() => crearProductosClienteAccion(cliente, productos), {
      exito: `Listo: ${plural(productos.length)} de ${nombre} ${productos.length === 1 ? 'registrado' : 'registrados'}.`,
      alExito: () => { setRevision(null); setArchivo(''); setUno(VACIO) },
    })
  }
  function registrarUno() {
    const r = revisarProductosCliente([{ fila: 1, producto: uno }], [])
    if (r.errores.length) { setError(`${r.errores.map((e) => e.error).join('. ')}.`); return }
    registrar(r.nuevos)
  }

  return (
    <div className="card space-y-5">
      <div>
        <label htmlFor="cliente" className="etiqueta">Cliente</label>
        <select id="cliente" className="campo" value={cliente} onChange={(e) => { setCliente(e.target.value); setError(null) }}><option value="">Elige el cliente</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Cómo registrar">
        {([['excel', 'Subir un Excel'], ['uno', 'Uno por uno']] as const).map(([v, t]) => (
          <button key={v} type="button" aria-pressed={modo === v} className={`${modo === v ? 'btn-primary' : 'btn-secondary'} btn-sm`} onClick={() => { reiniciar(); setModo(v) }} data-testid={`modo-${v}`}>{t}</button>
        ))}
      </div>

      {modo === 'excel' ? (
        <div className="space-y-4">
          <p className="text-sm text-gray-700">Descarga la plantilla, llénala y súbela. Solo son obligatorios el código y el nombre.</p>
          <div className="flex flex-wrap gap-2">
            <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/productos/clientes/plantilla`} className="btn-secondary btn-sm" download data-testid="plantilla-productos"><Download className="h-4 w-4" aria-hidden />Descargar plantilla</a>
            <label className="btn-secondary btn-sm cursor-pointer focus-within:ring-2"><FileUp className="h-4 w-4" aria-hidden />{leyendo ? 'Leyendo…' : 'Elegir Excel'}
              <input type="file" accept=".xlsx" className="sr-only" disabled={leyendo || pendiente} onChange={(e) => { leer(e.target.files?.[0]); e.target.value = '' }} data-testid="excel-productos" /></label>
          </div>
          {revision && (
            <div className="space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800" data-testid="revision-productos">
              <p className="font-medium">{archivo}: {plural(revision.nuevos.length)} por registrar{revision.yaExisten.length ? `, ${revision.yaExisten.length} ya existen y no se tocan` : ''}.</p>
              {revision.errores.length > 0 && (
                <Aviso tipo="error" testid="errores-productos"><p className="font-medium">Corrige el Excel y súbelo de nuevo:</p><ul className="mt-1 list-disc pl-5">{revision.errores.slice(0, 20).map((e, i) => <li key={i}>Fila {e.fila}: {e.error}</li>)}</ul>{revision.errores.length > 20 && <p className="mt-1">Y {revision.errores.length - 20} más.</p>}</Aviso>
              )}
              {revision.nuevos.length > 0 && <ul className="max-h-64 divide-y divide-gray-200 overflow-y-auto rounded border border-gray-200 bg-white">{revision.nuevos.map((p) => <li key={p.codigo} className="px-3 py-2"><span className="tabular font-medium">{p.codigo}</span> · {p.descripcion}</li>)}</ul>}
              {revision.nuevos.length > 0 && revision.errores.length === 0 && <button type="button" className="btn-primary" disabled={pendiente} onClick={() => registrar(revision.nuevos)} data-testid="registrar-productos">{pendiente ? 'Registrando…' : `Registrar ${plural(revision.nuevos.length)}`}</button>}
            </div>
          )}
        </div>
      ) : (
        <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); registrarUno() }}>
          <div className="grid gap-4 md:grid-cols-2">
            {COLUMNAS_PRODUCTO_CLIENTE.map((c, i) => (
              <div key={c.campo}><label htmlFor={`pc-${c.campo}`} className="etiqueta">{c.titulo}{i < 2 && <span className="text-red-700"> *</span>}</label>
                {c.campo === 'rsVence'
                  ? <CampoVencimiento id="pc-rsVence" value={uno.rsVence ?? ''} onChange={(v) => setUno({ ...uno, rsVence: v })} />
                  : <input id={`pc-${c.campo}`} className="campo" autoComplete="off" value={uno[c.campo] ?? ''} onChange={(e) => setUno({ ...uno, [c.campo]: e.target.value })} />}</div>
            ))}
          </div>
          <button type="submit" className="btn-primary" disabled={pendiente} data-testid="registrar-producto">{pendiente ? 'Registrando…' : 'Registrar producto'}</button>
        </form>
      )}
      {error && <Aviso tipo="error" testid="productos-cliente-error">{error}</Aviso>}
      {!error && mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'} testid="productos-cliente-resultado">{mensaje.texto}</Aviso>}
    </div>
  )
}
