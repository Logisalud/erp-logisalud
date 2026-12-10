// 0081 en la demostración (espejo de tests/db/correccion-fechas-actas.test.ts): corregir la fecha y la hora de un acta firmada sin tocar lo firmado.
import { beforeEach, describe, expect, it } from 'vitest'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { estadoE } from '@/services/demo/entradas-demo'
import { actaRecepcionConAjustes } from '@/domain/ajustes-fecha'
import type { Actor } from '@/services/repositorio'

const actor = (rol: Actor['roles'][number], nombre: string): Actor => ({ id: `demo:${rol}`, nombre, roles: [rol] })
const KATIA = actor('direccion_tecnica', 'Katia'); const CHARLIE = actor('jefe_almacen', 'Charlie')
const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()

let repo: RepositorioDemo
beforeEach(() => { ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined; repo = new RepositorioDemo() })

describe('corrección de fecha y hora (demo)', () => {
  it('0082: solo DT cambia la fecha del acta y la hora de todas las firmas; el Jefe de Almacén ya no', async () => {
    await repo.panorama()
    const a = estadoE().actas.find((x) => x.estado === 'FIRMADA' && x.firmas.some((f) => f.rol === 'DIRECCION_TECNICA') && x.firmas.some((f) => f.rol === 'JEFE_ALMACEN'))!
    expect(await repo.ajustarFechaActa('RECEPCION', a.id, 'FECHA_ACTA', hace(30), 'Se firmó en papel', KATIA)).toMatchObject({ ok: true })
    expect(await repo.ajustarFechaActa('RECEPCION', a.id, 'FIRMA_DIRECCION_TECNICA', hace(29), 'Firmó en papel', KATIA)).toMatchObject({ ok: true })
    expect(await repo.ajustarFechaActa('RECEPCION', a.id, 'FIRMA_JEFE_ALMACEN', hace(29), 'Firmó en papel', KATIA)).toMatchObject({ ok: true })
    expect(await repo.ajustarFechaActa('RECEPCION', a.id, 'FECHA_ACTA', hace(29), 'Firmó en papel', CHARLIE)).toMatchObject({ ok: false })
    expect(await repo.ajustarFechaActa('RECEPCION', a.id, 'FIRMA_JEFE_ALMACEN', hace(29), 'Firmó en papel', CHARLIE)).toMatchObject({ ok: false })
    expect(await repo.ajustarFechaActa('RECEPCION', a.id, 'HORA_FIN', hace(-30), 'Firmó en papel', KATIA)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/futuras/) })
    const sol = (await repo.obtenerSolicitud(a.solicitudId))!
    const v = actaRecepcionConAjustes(sol.actas.find((x) => x.id === a.id)!)
    expect(v.ajustesFecha).toHaveLength(3)
    expect(v.firmas.find((f) => f.rol === 'DIRECCION_TECNICA')!.firmadoEnOriginal).toBeTruthy()
  })
  it('DT corrige la hora de su firma en el acta organoléptica firmada', async () => {
    const o = (await repo.colaDireccionTecnica()).organolepticas.find((x) => x.lote === 'L24071')!
    expect(await repo.ajustarFechaActa('ORGANOLEPTICA', o.id, 'FIRMA_DIRECCION_TECNICA', hace(2), 'Firmó en papel', KATIA)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/todavía no está firmada/) })
    expect(await repo.firmarOrganoleptica(o.id, 'APROBADO', undefined, KATIA)).toMatchObject({ ok: true })
    expect(await repo.ajustarFechaActa('ORGANOLEPTICA', o.id, 'FIRMA_DIRECCION_TECNICA', hace(2), 'Firmó en papel', KATIA)).toMatchObject({ ok: true })
    expect((await repo.obtenerOrganoleptica(o.id))!.ajustesFecha).toHaveLength(1)
  })
})
