import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { ChipActa } from '@/components/entradas/chips-entradas'
import { ChipEstado } from '@/components/chips'
import { FormOrganoleptica } from '@/components/calidad/form-organoleptica'
import { PanelLiberacion } from '@/components/calidad/panel-liberacion'
import { PanelFormato } from '@/components/calidad/panel-formato'
import { puedeObservar, puedeRegistrarDictamenCliente } from '@/domain/liberacion'
import { puedeRenombrarProducto } from '@/domain/productos'
import { puedeEditarRegulatorio } from '@/domain/permisos'
import { camposQuePuedeCorregir, organolepticaConAjustes } from '@/domain/ajustes-fecha'
import { CorregirFechas } from '@/components/entradas/corregir-fechas'

export const metadata = { title: 'Acta organoléptica — WMS LOGISALUD' }

export default async function ActaOrganoleptica({ params }: { params: { id: string } }) {
  const ctx = await exigirContexto()
  const repo = repositorio()
  const id = decodeURIComponent(params.id)
  const [original, panorama, versiones, miFirma] = await Promise.all([repo.obtenerOrganoleptica(id), repo.panorama(), repo.versionesFormato('ACTA_ORGANOLEPTICA'),
    repo.miFirma({ id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles })])
  if (!original) notFound()
  const acta = organolepticaConAjustes(original)   // 0081: la hora de la firma de DT, con su corrección si la hay
  const corregibles = acta.estado === 'FIRMADA' && camposQuePuedeCorregir('ORGANOLEPTICA', ctx.roles).length ? [{ campo: 'FIRMA_DIRECCION_TECNICA' as const, actual: acta.decididoEn }] : []
  const puedeEditar = ctx.roles.some((r) => r === 'asistente_dt' || r === 'direccion_tecnica' || r === 'admin_wms')
  const puedeDecidir = ctx.roles.includes('direccion_tecnica')
  const prefijo = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/calidad" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Calidad</Link>
      <header>
        <div className="flex flex-wrap items-center gap-2">{acta.decision ? <ChipEstado estado={acta.decision} /> : <span data-testid="estado-acta"><ChipActa estado={acta.estado === 'PENDIENTE_DT' ? 'PENDIENTE_DT' : 'BORRADOR'} /></span>}<span className="tabular text-sm text-gray-600">{acta.numero}</span></div>
        <h1 className="mt-2 font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Evaluación organoléptica</h1>
        <p className="mt-1 text-gray-700">{acta.producto} · lote <strong>{acta.lote}</strong> · <Link href={`/entradas/${acta.solicitudId}`} className="underline">ver la solicitud {acta.solicitudNumero}{acta.actaRecepcion ? ` (acta ${acta.actaRecepcion})` : ''}</Link></p>
      </header>
      <PanelFormato formato="ACTA_ORGANOLEPTICA" versiones={versiones} puedeAprobar={ctx.roles.includes('direccion_tecnica')} />
      <FormOrganoleptica key={`${acta.id}-${acta.estado}`} acta={acta} puedeEditar={puedeEditar} puedeDecidir={puedeDecidir} hoy={panorama.hoy} base={`${prefijo}/calidad/${acta.id}`} puedeRenombrar={puedeRenombrarProducto(ctx.roles)} puedeEditarFicha={puedeEditarRegulatorio(ctx.roles)}
        miFirma={puedeDecidir ? { nombre: ctx.usuario.nombre, tiene: !!miFirma, huella: miFirma?.imagenHash, prefijo } : undefined}
        liberacion={<>{(corregibles.length > 0 || !!acta.ajustesFecha?.length) && <CorregirFechas tipo="ORGANOLEPTICA" actaId={acta.id} datos={corregibles} ajustes={acta.ajustesFecha} />}<PanelLiberacion acta={acta} puedeObservar={puedeObservar(ctx.roles, !!acta.esDeCliente)} puedeDictaminar={puedeRegistrarDictamenCliente(ctx.roles)} soyAsistente={!ctx.roles.includes('direccion_tecnica')} /></>} />
    </div>
  )
}
