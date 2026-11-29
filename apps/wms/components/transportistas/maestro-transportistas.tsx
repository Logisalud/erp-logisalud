'use client'

import { useState } from 'react'
import { Ban, Building2, CheckCircle2, Pencil, Plus, Truck, UserRound, Users } from 'lucide-react'
import {
  asociarProveedorAccion, guardarConductorAccion, guardarTransportistaAccion, guardarVehiculoAccion,
} from '@/app/acciones-transportistas'
import type { EmpresaTransportista } from '@/domain/transportistas'
import { useAccion } from '../usar-accion'
import { Aviso } from '../entradas/aviso'

type ProveedorCompras = { ruc: string; nombre: string }

function Campo({ id, etiqueta, valor, alCambiar, error, numerico, max, mayus }: {
  id: string; etiqueta: string; valor: string; alCambiar: (v: string) => void; error?: string; numerico?: boolean; max?: number; mayus?: boolean
}) {
  return (
    <div>
      <label htmlFor={id} className="etiqueta">{etiqueta}</label>
      <input id={id} className={`campo ${mayus ? 'uppercase' : ''} ${error ? '!border-red-500' : ''}`} value={valor} maxLength={max} inputMode={numerico ? 'numeric' : undefined} autoComplete="off"
        onChange={(e) => alCambiar(numerico ? e.target.value.replace(/\D/g, '') : e.target.value)} />
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  )
}

const ChipActivo = ({ activo }: { activo: boolean }) => activo
  ? <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-800"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Activo</span>
  : <span className="inline-flex items-center gap-1 rounded-full border border-gray-300 bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700"><Ban className="h-3.5 w-3.5" aria-hidden />Desactivado</span>

function FormEmpresa({ inicial, alTerminar }: { inicial?: EmpresaTransportista; alTerminar: () => void }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [razon, setRazon] = useState(inicial?.razonSocial ?? '')
  const [ruc, setRuc] = useState(inicial?.ruc ?? '')
  const [contacto, setContacto] = useState(inicial?.contacto ?? '')
  const e = mensaje?.errores ?? {}
  const pre = inicial ? `e-${inicial.id}` : 'nueva'
  return (
    <div className="space-y-3" data-testid={inicial ? 'form-editar-empresa' : 'form-nueva-empresa'}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo id={`${pre}-razon`} etiqueta="Razón social" valor={razon} alCambiar={setRazon} error={e.razonSocial} />
        <Campo id={`${pre}-ruc`} etiqueta="RUC" valor={ruc} alCambiar={setRuc} error={e.ruc} numerico max={11} />
        <Campo id={`${pre}-contacto`} etiqueta="Contacto (opcional)" valor={contacto} alCambiar={setContacto} />
      </div>
      {mensaje?.tipo === 'error' && !Object.keys(e).length && <Aviso tipo="error">{mensaje.texto}</Aviso>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary btn-sm" disabled={pendiente} data-testid="guardar-empresa"
          onClick={() => ejecutar(() => guardarTransportistaAccion(inicial?.id, { razonSocial: razon, ruc, contacto }, inicial?.activo ?? true), { alExito: () => { if (!inicial) { setRazon(''); setRuc(''); setContacto('') } alTerminar() } })}>
          {pendiente ? 'Guardando…' : inicial ? 'Guardar cambios' : 'Crear la empresa'}
        </button>
        <button type="button" className="btn-secondary btn-sm" onClick={alTerminar}>Cancelar</button>
      </div>
    </div>
  )
}

function Empresa({ e, editable, proveedores }: { e: EmpresaTransportista; editable: boolean; proveedores: ProveedorCompras[] }) {
  const accion = useAccion()
  const [editando, setEditando] = useState(false)
  const [placa, setPlaca] = useState(''); const [marca, setMarca] = useState('')
  const [nombre, setNombre] = useState(''); const [dni, setDni] = useState(''); const [licencia, setLicencia] = useState('')
  const [rucProv, setRucProv] = useState('')
  const veh = useAccion(); const con = useAccion(); const prov = useAccion()
  const ev = veh.mensaje?.errores ?? {}; const ec = con.mensaje?.errores ?? {}
  const sinAsociar = proveedores.filter((p) => !e.proveedores.some((x) => x.ruc === p.ruc))
  return (
    <li className={`card space-y-4 ${e.activo ? '' : 'opacity-80'}`} data-testid="empresa-transportista">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-heading text-lg font-semibold text-gray-900"><Building2 className="h-5 w-5 shrink-0" aria-hidden /><span className="truncate" data-testid="empresa-razon">{e.razonSocial}</span></p>
          <p className="tabular text-sm text-gray-700">RUC {e.ruc}{e.contacto ? ` · ${e.contacto}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ChipActivo activo={e.activo} />
          {editable && <button type="button" className="btn-secondary btn-sm" onClick={() => setEditando((x) => !x)} aria-expanded={editando} data-testid="editar-empresa"><Pencil className="h-4 w-4" aria-hidden />Editar</button>}
          {editable && <button type="button" className="btn-secondary btn-sm" disabled={accion.pendiente} data-testid="activar-empresa"
            onClick={() => accion.ejecutar(() => guardarTransportistaAccion(e.id, { razonSocial: e.razonSocial, ruc: e.ruc, contacto: e.contacto }, !e.activo))}>{e.activo ? 'Desactivar' : 'Activar'}</button>}
        </div>
      </div>
      {accion.mensaje?.tipo === 'error' && <Aviso tipo="error">{accion.mensaje.texto}</Aviso>}
      {editando && <FormEmpresa inicial={e} alTerminar={() => setEditando(false)} />}

      <section aria-label={`Vehículos de ${e.razonSocial}`}>
        <h3 className="flex items-center gap-1.5 text-sm font-medium uppercase tracking-wide text-gray-700"><Truck className="h-4 w-4" aria-hidden />Vehículos</h3>
        {e.vehiculos.length === 0 ? <p className="mt-1 text-sm text-gray-600">Sin vehículos todavía.</p> : (
          <ul className="mt-1 divide-y divide-gray-100" data-testid="lista-vehiculos">
            {e.vehiculos.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="tabular text-gray-900">{v.placa}{v.marca ? <span className="text-gray-600"> · {v.marca}</span> : null}</span>
                <span className="flex items-center gap-2"><ChipActivo activo={v.activo} />{editable && <button type="button" className="text-sm text-gray-800 underline" onClick={() => veh.ejecutar(() => guardarVehiculoAccion(e.id, v.id, { placa: v.placa, marca: v.marca }, !v.activo))}>{v.activo ? 'Desactivar' : 'Activar'}</button>}</span>
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Campo id={`${e.id}-placa`} etiqueta="Placa" valor={placa} alCambiar={setPlaca} error={ev.placa} mayus max={12} />
            <Campo id={`${e.id}-marca`} etiqueta="Marca" valor={marca} alCambiar={setMarca} />
            <button type="button" className="btn-secondary btn-sm" disabled={veh.pendiente} data-testid="agregar-vehiculo-maestro"
              onClick={() => veh.ejecutar(() => guardarVehiculoAccion(e.id, undefined, { placa, marca }, true), { exito: 'Vehículo agregado.', alExito: () => { setPlaca(''); setMarca('') } })}><Plus className="h-4 w-4" aria-hidden />Agregar vehículo</button>
          </div>
        )}
        {veh.mensaje && !Object.keys(ev).length && <div className="mt-2"><Aviso tipo={veh.mensaje.tipo === 'ok' ? 'ok' : 'error'}>{veh.mensaje.texto}</Aviso></div>}
      </section>

      <section aria-label={`Conductores de ${e.razonSocial}`}>
        <h3 className="flex items-center gap-1.5 text-sm font-medium uppercase tracking-wide text-gray-700"><UserRound className="h-4 w-4" aria-hidden />Conductores</h3>
        {e.conductores.length === 0 ? <p className="mt-1 text-sm text-gray-600">Sin conductores todavía.</p> : (
          <ul className="mt-1 divide-y divide-gray-100" data-testid="lista-conductores">
            {e.conductores.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-gray-900">{c.nombre} <span className="tabular text-gray-600">· DNI {c.dni}{c.licencia ? ` · licencia ${c.licencia}` : ''}</span></span>
                <span className="flex items-center gap-2"><ChipActivo activo={c.activo} />{editable && <button type="button" className="text-sm text-gray-800 underline" onClick={() => con.ejecutar(() => guardarConductorAccion(e.id, c.id, { nombre: c.nombre, dni: c.dni, licencia: c.licencia }, !c.activo))}>{c.activo ? 'Desactivar' : 'Activar'}</button>}</span>
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <Campo id={`${e.id}-nombre`} etiqueta="Nombre del conductor" valor={nombre} alCambiar={setNombre} error={ec.nombre} />
            <Campo id={`${e.id}-dni`} etiqueta="DNI" valor={dni} alCambiar={setDni} error={ec.dni} numerico max={8} />
            <Campo id={`${e.id}-licencia`} etiqueta="Licencia" valor={licencia} alCambiar={setLicencia} error={ec.licencia} mayus max={20} />
            <button type="button" className="btn-secondary btn-sm" disabled={con.pendiente} data-testid="agregar-conductor-maestro"
              onClick={() => con.ejecutar(() => guardarConductorAccion(e.id, undefined, { nombre, dni, licencia }, true), { exito: 'Conductor agregado.', alExito: () => { setNombre(''); setDni(''); setLicencia('') } })}><Plus className="h-4 w-4" aria-hidden />Agregar conductor</button>
          </div>
        )}
        {con.mensaje && !Object.keys(ec).length && <div className="mt-2"><Aviso tipo={con.mensaje.tipo === 'ok' ? 'ok' : 'error'}>{con.mensaje.texto}</Aviso></div>}
      </section>

      <section aria-label={`Proveedores que atiende ${e.razonSocial}`}>
        <h3 className="flex items-center gap-1.5 text-sm font-medium uppercase tracking-wide text-gray-700"><Users className="h-4 w-4" aria-hidden />Proveedores que atiende</h3>
        {e.proveedores.length === 0 ? <p className="mt-1 text-sm text-gray-600">Sin proveedores asociados: en el acta aparece al final de la lista.</p> : (
          <ul className="mt-1 flex flex-wrap gap-2" data-testid="lista-proveedores">
            {e.proveedores.map((p) => (
              <li key={p.ruc} className="inline-flex items-center gap-2 rounded-full border border-gray-300 bg-white px-3 py-1 text-sm text-gray-800">
                {p.nombre ?? p.ruc}{editable && <button type="button" className="text-xs text-gray-700 underline" onClick={() => prov.ejecutar(() => asociarProveedorAccion(e.id, p.ruc, p.nombre, false))} aria-label={`Quitar ${p.nombre ?? p.ruc}`}>Quitar</button>}
              </li>
            ))}
          </ul>
        )}
        {editable && sinAsociar.length > 0 && (
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1"><label htmlFor={`${e.id}-prov`} className="etiqueta">Proveedor de Compras</label>
              <select id={`${e.id}-prov`} className="campo" value={rucProv} onChange={(x) => setRucProv(x.target.value)} data-testid="sel-proveedor-asociar">
                <option value="">Elige un proveedor…</option>
                {sinAsociar.map((p) => <option key={p.ruc} value={p.ruc}>{p.nombre} · {p.ruc}</option>)}
              </select></div>
            <button type="button" className="btn-secondary btn-sm" disabled={!rucProv || prov.pendiente} data-testid="asociar-proveedor"
              onClick={() => prov.ejecutar(() => asociarProveedorAccion(e.id, rucProv, proveedores.find((p) => p.ruc === rucProv)?.nombre, true), { alExito: () => setRucProv('') })}><Plus className="h-4 w-4" aria-hidden />Asociar</button>
          </div>
        )}
        {prov.mensaje?.tipo === 'error' && <div className="mt-2"><Aviso tipo="error">{prov.mensaje.texto}</Aviso></div>}
      </section>
    </li>
  )
}

export function MaestroTransportistas({ empresas, editable, proveedores }: { empresas: EmpresaTransportista[]; editable: boolean; proveedores: ProveedorCompras[] }) {
  const [creando, setCreando] = useState(false)
  return (
    <div className="space-y-4">
      {editable && (creando
        ? <div className="card"><h2 className="mb-3 font-heading text-lg font-medium uppercase tracking-wide text-gray-800">Nueva empresa de transporte</h2><FormEmpresa alTerminar={() => setCreando(false)} /></div>
        : <button type="button" className="btn-primary" onClick={() => setCreando(true)} data-testid="nueva-empresa"><Plus className="h-5 w-5" aria-hidden />Nueva empresa de transporte</button>)}
      {!editable && <Aviso tipo="info">Lo llena el Jefe de Transporte. Tú lo ves para elegir al transportista en el acta.</Aviso>}
      {empresas.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-12 text-center" data-testid="transportistas-vacio">
          <Truck className="h-10 w-10 text-gray-400" aria-hidden />
          <p className="font-heading text-xl uppercase tracking-wide text-gray-800">Todavía no hay transportistas</p>
          <p className="max-w-md text-sm text-gray-600">Registra las empresas que traen la mercadería de los proveedores, con sus vehículos y conductores: en el acta se eligen y se autocompletan.</p>
        </div>
      ) : (
        <ul className="space-y-4" data-testid="lista-transportistas">{empresas.map((e) => <Empresa key={e.id} e={e} editable={editable} proveedores={proveedores} />)}</ul>
      )}
    </div>
  )
}
