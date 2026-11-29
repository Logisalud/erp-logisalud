'use client'

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import { Plus, RotateCcw, Truck, UserRound } from 'lucide-react'
import { agregarTransportistaDesdeActaAccion, maestroParaActaAccion } from '@/app/acciones-transportistas'
import { eleccionVigente, ordenarParaProveedor, type EleccionTransportista, type EmpresaTransportista } from '@/domain/transportistas'
import { Aviso } from './aviso'

type Nuevo = 'empresa' | 'vehiculo' | 'conductor' | null

/**
 * Paso «Firma del transportista» del acta: elegir del maestro (primero las empresas del proveedor de la solicitud) autocompleta nombre, DNI y placa.
 * Si falta algo, se agrega aquí mismo y queda en el maestro. La firma se sigue dibujando cada vez (eso lo hace el panel del acta).
 */
export function SelectorTransportista({ actaId, proveedor, dni, placa, alElegir, alCambiarEleccion }: {
  actaId: string
  proveedor: { ruc?: string; nombre?: string }
  /** Lo que está escrito ahora (si alguien lo cambia a mano, la elección de ese dato se suelta). */
  dni: string
  placa: string
  alElegir: (datos: { nombre?: string; dni?: string; placa?: string }) => void
  alCambiarEleccion: (e: EleccionTransportista) => void
}) {
  const [empresas, setEmpresas] = useState<EmpresaTransportista[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, empezar] = useTransition()
  const [sel, setSel] = useState<EleccionTransportista>({})
  const [nuevo, setNuevo] = useState<Nuevo>(null)
  const [f, setF] = useState({ razonSocial: '', ruc: '', placa: '', marca: '', nombre: '', dni: '', licencia: '' })
  const [msg, setMsg] = useState<{ texto: string; errores?: Record<string, string> } | null>(null)
  const [guardando, empezarGuardar] = useTransition()

  const cargar = useCallback(() => empezar(async () => {
    try { setEmpresas(await maestroParaActaAccion()); setError(null) } catch { setError('No pudimos cargar el maestro de transportistas.') }
  }), [])
  useEffect(() => { cargar() }, [cargar])

  const lista = useMemo(() => ordenarParaProveedor(empresas ?? [], proveedor), [empresas, proveedor])
  const empresa = lista.find((x) => x.empresa.id === sel.transportistaId)?.empresa

  // Lo anotado del maestro siempre coincide con lo escrito
  useEffect(() => { alCambiarEleccion(eleccionVigente(sel, { dni, placa }, empresas ?? [])) }, [sel, dni, placa, empresas, alCambiarEleccion])

  function elegirEmpresa(id: string) {
    const e = lista.find((x) => x.empresa.id === id)?.empresa
    const v = e?.vehiculos.length === 1 ? e.vehiculos[0] : undefined
    const c = e?.conductores.length === 1 ? e.conductores[0] : undefined
    setSel({ transportistaId: e?.id, vehiculoId: v?.id, conductorId: c?.id })
    if (v || c) alElegir({ placa: v?.placa, nombre: c?.nombre, dni: c?.dni })
    setNuevo(null)
  }
  function elegirVehiculo(id: string) {
    const v = empresa?.vehiculos.find((x) => x.id === id)
    setSel((s) => ({ ...s, vehiculoId: v?.id }))
    if (v) alElegir({ placa: v.placa })
  }
  function elegirConductor(id: string) {
    const c = empresa?.conductores.find((x) => x.id === id)
    setSel((s) => ({ ...s, conductorId: c?.id }))
    if (c) alElegir({ nombre: c.nombre, dni: c.dni })
  }

  function guardarNuevo() {
    setMsg(null)
    empezarGuardar(async () => {
      const r = await agregarTransportistaDesdeActaAccion(actaId, {
        transportistaId: nuevo === 'empresa' ? undefined : sel.transportistaId,
        empresa: nuevo === 'empresa' ? { razonSocial: f.razonSocial, ruc: f.ruc } : undefined,
        vehiculo: nuevo === 'vehiculo' || (nuevo === 'empresa' && f.placa.trim()) ? { placa: f.placa, marca: f.marca } : undefined,
        conductor: nuevo === 'conductor' || (nuevo === 'empresa' && (f.dni.trim() || f.nombre.trim())) ? { nombre: f.nombre, dni: f.dni, licencia: f.licencia } : undefined,
      })
      if (!r.ok) { setMsg({ texto: r.mensaje, errores: r.errores }); return }
      const frescas = await maestroParaActaAccion().catch(() => null)
      if (frescas) setEmpresas(frescas)
      const emp = frescas?.find((x) => x.id === r.transportistaId)
      const v = emp?.vehiculos.find((x) => x.id === r.vehiculoId)
      const c = emp?.conductores.find((x) => x.id === r.conductorId)
      setSel((s) => ({ transportistaId: r.transportistaId, vehiculoId: r.vehiculoId ?? (nuevo === 'empresa' ? undefined : s.vehiculoId), conductorId: r.conductorId ?? (nuevo === 'empresa' ? undefined : s.conductorId) }))
      alElegir({ placa: v?.placa, nombre: c?.nombre, dni: c?.dni })
      setNuevo(null)
      setF({ razonSocial: '', ruc: '', placa: '', marca: '', nombre: '', dni: '', licencia: '' })
    })
  }

  const e = msg?.errores ?? {}
  const campo = (id: keyof typeof f, etiqueta: string, extra: { numerico?: boolean; max?: number; mayus?: boolean } = {}) => (
    <div>
      <label htmlFor={`nt-${id}`} className="etiqueta">{etiqueta}</label>
      <input id={`nt-${id}`} className={`campo ${extra.mayus ? 'uppercase' : ''} ${e[id] ? '!border-red-500' : ''}`} value={f[id]} maxLength={extra.max} inputMode={extra.numerico ? 'numeric' : undefined} autoComplete="off"
        onChange={(ev) => setF((x) => ({ ...x, [id]: extra.numerico ? ev.target.value.replace(/\D/g, '') : ev.target.value }))} />
      {e[id] && <p role="alert" className="mt-1 text-xs text-red-700">{e[id]}</p>}
    </div>
  )

  if (empresas === null && !error) return <p className="text-sm text-gray-700" data-testid="maestro-cargando" aria-live="polite">Cargando el maestro de transportistas…</p>
  if (error) return (
    <div className="space-y-2" data-testid="maestro-error"><Aviso tipo="error">{error} Puedes escribir los datos a mano.</Aviso>
      <button type="button" className="btn-secondary btn-sm" onClick={cargar} disabled={cargando}><RotateCcw className="h-4 w-4" aria-hidden />Reintentar</button></div>
  )

  const delProveedor = lista.filter((x) => x.delProveedor)
  const otras = lista.filter((x) => !x.delProveedor)
  return (
    <div className="space-y-3 rounded-md border border-gray-200 bg-white p-3" data-testid="selector-transportista">
      <p className="flex items-center gap-1.5 text-sm font-medium text-gray-900"><Truck className="h-4 w-4" aria-hidden />Elige del maestro de transportistas</p>
      {lista.length === 0 ? (
        <p className="text-sm text-gray-700" data-testid="maestro-vacio">Todavía no hay transportistas en el maestro. Agrega la empresa aquí mismo o escribe los datos a mano.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="sel-empresa" className="etiqueta">Empresa de transporte</label>
            <select id="sel-empresa" className="campo" value={sel.transportistaId ?? ''} onChange={(ev) => elegirEmpresa(ev.target.value)} data-testid="sel-empresa">
              <option value="">Elige una empresa…</option>
              {delProveedor.length > 0 && <optgroup label={`Atienden a ${proveedor.nombre ?? 'este proveedor'}`}>{delProveedor.map((x) => <option key={x.empresa.id} value={x.empresa.id}>{x.empresa.razonSocial}</option>)}</optgroup>}
              {otras.length > 0 && <optgroup label={delProveedor.length ? 'Otras empresas' : 'Empresas'}>{otras.map((x) => <option key={x.empresa.id} value={x.empresa.id}>{x.empresa.razonSocial}</option>)}</optgroup>}
            </select>
          </div>
          <div>
            <label htmlFor="sel-vehiculo" className="etiqueta">Vehículo</label>
            <select id="sel-vehiculo" className="campo" value={sel.vehiculoId ?? ''} disabled={!empresa} onChange={(ev) => elegirVehiculo(ev.target.value)} data-testid="sel-vehiculo">
              <option value="">{empresa ? (empresa.vehiculos.length ? 'Elige la placa…' : 'Sin vehículos: agrégalo') : 'Primero la empresa'}</option>
              {empresa?.vehiculos.map((v) => <option key={v.id} value={v.id}>{v.placa}{v.marca ? ` · ${v.marca}` : ''}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="sel-conductor" className="etiqueta">Conductor</label>
            <select id="sel-conductor" className="campo" value={sel.conductorId ?? ''} disabled={!empresa} onChange={(ev) => elegirConductor(ev.target.value)} data-testid="sel-conductor">
              <option value="">{empresa ? (empresa.conductores.length ? 'Elige al conductor…' : 'Sin conductores: agrégalo') : 'Primero la empresa'}</option>
              {empresa?.conductores.map((c) => <option key={c.id} value={c.id}>{c.nombre} · DNI {c.dni}</option>)}
            </select>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {empresa && <button type="button" className="btn-secondary btn-sm" aria-expanded={nuevo === 'vehiculo'} onClick={() => { setNuevo(nuevo === 'vehiculo' ? null : 'vehiculo'); setMsg(null) }} data-testid="agregar-vehiculo"><Plus className="h-4 w-4" aria-hidden />Agregar vehículo</button>}
        {empresa && <button type="button" className="btn-secondary btn-sm" aria-expanded={nuevo === 'conductor'} onClick={() => { setNuevo(nuevo === 'conductor' ? null : 'conductor'); setMsg(null) }} data-testid="agregar-conductor"><UserRound className="h-4 w-4" aria-hidden />Agregar conductor</button>}
        <button type="button" className="btn-secondary btn-sm" aria-expanded={nuevo === 'empresa'} onClick={() => { setNuevo(nuevo === 'empresa' ? null : 'empresa'); setMsg(null) }} data-testid="agregar-empresa"><Plus className="h-4 w-4" aria-hidden />Agregar empresa</button>
      </div>
      {nuevo && (
        <div className="space-y-3 rounded-md border border-dashed border-gray-300 p-3" data-testid={`nuevo-${nuevo}`}>
          <p className="text-sm text-gray-700">{nuevo === 'empresa' ? 'La empresa queda en el maestro y asociada a este proveedor. Si ya traes su vehículo y conductor, agrégalos de una vez.' : `Se agrega a ${empresa?.razonSocial ?? 'la empresa'} y queda en el maestro.`}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {nuevo === 'empresa' && <>{campo('razonSocial', 'Razón social')}{campo('ruc', 'RUC', { numerico: true, max: 11 })}</>}
            {(nuevo === 'vehiculo' || nuevo === 'empresa') && <>{campo('placa', 'Placa nueva', { mayus: true, max: 12 })}{campo('marca', 'Marca')}</>}
            {(nuevo === 'conductor' || nuevo === 'empresa') && <>{campo('nombre', 'Nombre del conductor')}{campo('dni', 'DNI del conductor', { numerico: true, max: 8 })}{campo('licencia', 'Licencia (opcional)', { mayus: true, max: 20 })}</>}
          </div>
          {msg && !Object.keys(e).length && <Aviso tipo="error">{msg.texto}</Aviso>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary btn-sm" disabled={guardando} onClick={guardarNuevo} data-testid="guardar-nuevo">{guardando ? 'Guardando…' : 'Guardar en el maestro'}</button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => { setNuevo(null); setMsg(null) }}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  )
}
