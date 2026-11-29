// 0073 · Regla 7 de Gerencia: «Faltan tus firmas» en Inicio. Actas de recepción donde le toca a la persona según su rol (responsable de conteo,
// Jefe de Almacén o Dirección Técnica; el transportista no es una persona del WMS) y actas organolépticas «Lista para firma de DT» para Dirección
// Técnica. Con enlace directo y de la más antigua a la más nueva.
import type { Rol } from './tipos'
import { ETIQUETA_ROL_FIRMA, puedeFirmarComo, siguienteEnFirmar, type RolFirma } from './entradas'

export interface ActaEnFirmas { solicitudId: string; solicitudNumero: string; actaId: string; actaNumero: string; generadaEn: string; firmas: readonly RolFirma[] }
export interface OrganolepticaParaFirma { id: string; numero: string; producto: string; lote: string; creadaEn: string }

export interface FirmaPendiente {
  clave: string
  tipo: 'RECEPCION' | 'ORGANOLEPTICA'
  titulo: string
  detalle: string
  href: string
  desde: string
}

export function firmasPendientes(roles: readonly Rol[], actas: readonly ActaEnFirmas[], organolepticas: readonly OrganolepticaParaFirma[]): FirmaPendiente[] {
  const out: FirmaPendiente[] = []
  for (const a of actas) {
    const toca = siguienteEnFirmar(a.firmas)
    if (!toca || toca === 'TRANSPORTISTA' || !puedeFirmarComo(roles, toca)) continue
    out.push({
      clave: `r-${a.actaId}`, tipo: 'RECEPCION', titulo: `Acta de recepción ${a.actaNumero}`, detalle: `${a.solicitudNumero} · firmas como ${ETIQUETA_ROL_FIRMA[toca]}`,
      href: `/entradas/${a.solicitudId}#acta-recepcion`, desde: a.generadaEn,
    })
  }
  if (roles.includes('direccion_tecnica')) {
    for (const o of organolepticas) {
      out.push({ clave: `o-${o.id}`, tipo: 'ORGANOLEPTICA', titulo: `Acta organoléptica ${o.numero}`, detalle: `${o.producto} · lote ${o.lote} · Lista para firma de DT`, href: `/calidad/${o.id}`, desde: o.creadaEn })
    }
  }
  return out.sort((x, y) => x.desde.localeCompare(y.desde) || x.clave.localeCompare(y.clave))
}

/** La firma guardada en el perfil de una persona (solo la ve y la aplica su dueño, con su sesión). */
export interface FirmaGuardada { imagenRef: string; imagenHash: string; creadaEn: string }
