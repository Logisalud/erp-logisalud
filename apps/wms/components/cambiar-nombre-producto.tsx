'use client'

import { useState } from 'react'
import { PencilLine } from 'lucide-react'
import { renombrarProductoAccion } from '@/app/acciones-entradas'
import { useAccion } from './usar-accion'
import { Aviso } from './entradas/aviso'

/**
 * 0071 (excepción PIL-8 aprobada por Gerencia): Katia o Sandra cambian el NOMBRE del producto en el catálogo de Compras. Solo el nombre; motivo obligatorio;
 * queda en el historial y se puede volver al nombre anterior. Se usa en la ficha del producto y en el acta organoléptica.
 */
export function CambiarNombreProducto({ productoId, nombre, compacto = false }: { productoId: string; nombre: string; compacto?: boolean }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [abierto, setAbierto] = useState(false)
  const [nuevo, setNuevo] = useState(nombre)
  const [motivo, setMotivo] = useState('')
  if (!abierto) {
    return (
      <div className={compacto ? 'inline' : 'mt-2'}>
        <button type="button" className="btn-secondary btn-sm" onClick={() => { setNuevo(nombre); setAbierto(true) }} data-testid="cambiar-nombre"><PencilLine className="h-4 w-4" aria-hidden />Cambiar el nombre</button>
        {mensaje?.tipo === 'ok' && <p role="status" className="mt-1 text-sm text-green-800" data-testid="nombre-ok">{mensaje.texto}</p>}
      </div>
    )
  }
  return (
    <div className="mt-2 space-y-3 rounded-md border border-teal-300 bg-teal-50/50 p-3" data-testid="form-nombre">
      <p className="text-xs text-gray-700">Cambia solo el nombre del producto (también en Compras y en lo que se emita desde ahora). El código, la presentación y el principio activo no cambian. Queda en el historial con tu nombre, la fecha y el motivo.</p>
      <div><label htmlFor={`nombre-${productoId}`} className="etiqueta">Nombre nuevo</label><input id={`nombre-${productoId}`} className="campo" value={nuevo} onChange={(e) => setNuevo(e.target.value)} maxLength={200} autoComplete="off" data-testid="nombre-nuevo" /></div>
      <div><label htmlFor={`nombre-motivo-${productoId}`} className="etiqueta">Motivo <span className="text-red-700">*</span></label><input id={`nombre-motivo-${productoId}`} className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por ejemplo: como figura en el registro sanitario." autoComplete="off" data-testid="nombre-motivo" /></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary btn-sm" disabled={pendiente} data-testid="guardar-nombre"
          onClick={() => ejecutar(() => renombrarProductoAccion(productoId, nuevo, motivo), { exito: 'Listo. El nombre cambió y quedó en el historial.', alExito: () => { setAbierto(false); setMotivo('') } })}>Guardar el nombre</button>
        <button type="button" className="btn-secondary btn-sm" disabled={pendiente} onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
      {mensaje?.tipo === 'error' && <Aviso tipo="error" testid="nombre-error">{mensaje.texto}</Aviso>}
    </div>
  )
}

/** Volver a un nombre anterior desde el historial (es otro cambio de nombre, con su motivo). */
export function VolverANombre({ productoId, nombre }: { productoId: string; nombre: string }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className="text-sm font-medium text-teal-900 underline disabled:opacity-60" disabled={pendiente} data-testid="volver-nombre"
        onClick={() => ejecutar(() => renombrarProductoAccion(productoId, nombre, `Se volvió al nombre anterior «${nombre}»`), { exito: 'Listo. Volvió el nombre anterior.' })}>Volver a este nombre</button>
      {mensaje && <span className={`text-xs ${mensaje.tipo === 'ok' ? 'text-green-800' : 'text-red-800'}`} role="status">{mensaje.texto}</span>}
    </span>
  )
}
