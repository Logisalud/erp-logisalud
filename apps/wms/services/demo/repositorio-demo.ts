import { puedeCrearProductosDeCliente, revisarProductosCliente, type ProductoCliente } from '@/domain/productos-cliente'
import { heredarBonificacion } from '@/domain/bonificacion'
import { CAMPOS_CATALOGO, CAMPOS_REGULATORIOS, type CambioRegulatorio, type EventoAuditoria, type Regulatorio } from '@/domain/tipos'
import type { Panorama, ProductoConReg } from '@/domain/panorama'
import {
  autorizarAltaProducto, autorizarEdicionRegulatoria, autorizarEscrituraCatalogo, autorizarMarcaSinMaterialEnvase, esSi, validarEdicionRegulatoria, validarEntradaProducto, validarMotivoRegulatorio,
  validarNombreProducto, type CambioNombreProducto, type DatosRegulatorios, type EntradaProducto,
} from '@/domain/productos'
import { puedeValidarProducto } from '@/domain/permisos'
import { estado, registrar } from './estado'
import { modoPilotoDemo } from './piloto-estado'
import { ficha } from './ficha-estado'
import { camposFichaDesdeTexto, type CampoFicha } from '@/domain/regulatorio'
import { estadoE } from './entradas-demo'
import { modoEjemplos } from '@/lib/demo'
import { EjemplosDemo } from './ejemplos-demo'
import { guardarMiFirmaDemo, miFirmaDemo, tareasTrasladoDemo } from './traslado-firmas-demo'
import { sembrarInventario } from './inventario-demo'
import { accesoColoresPorRol, type ColorStock } from '@/domain/colores-stock'
import type { Estado } from '@/domain/tipos'
import type { Actor, Repositorio, ResultadoAccion } from '../repositorio'

export class RepositorioDemo extends EjemplosDemo implements Repositorio {
  async panorama(): Promise<Panorama> {
    // El historial de conteos y ajustes de la demo se siembra antes de leer el stock, para que todo sea consistente
    // SA-1: con las órdenes de ejemplo encendidas, el stock ya refleja lo que ellas movieron (una salida confirmada baja stock)
    if (modoEjemplos() === 'si') await this.sembrarDespacho(estadoE())
    sembrarInventario(estadoE())
    const panorama = structuredClone(estado().panorama)
    panorama.productos = heredarBonificacion(panorama.productos)
    panorama.camposFichaObligatorios = [...ficha(estado()).camposObligatorios]
    panorama.rsBloquea = ficha(estado()).rsBloquea
    return panorama
  }

  // 0094: colores internos del stock. La demostración no tiene la lista por persona: usa los roles de quienes la tienen en producción.
  async accesoColoresStock(actor: Actor) { return accesoColoresPorRol(actor.roles) }
  async coloresStock(actor: Actor) { return accesoColoresPorRol(actor.roles) === 'NO' ? [] : structuredClone(ficha(estado()).colores) }
  async marcarColorStock(loteId: string, est: Estado, color: ColorStock | null, actor: Actor): Promise<ResultadoAccion> {
    if (accesoColoresPorRol(actor.roles) !== 'CAMBIAR') return { ok: false, mensaje: 'No tienes permiso para cambiar los colores del stock' }
    const e = estado()
    if (!e.panorama.saldos.some((x) => x.loteId === loteId && x.estado === est && x.cantidad > 0)) return { ok: false, mensaje: 'Ese lote ya no tiene stock en ese estado. Actualiza la pantalla' }
    const f = ficha(e)
    f.colores = f.colores.filter((c) => !(c.loteId === loteId && c.estado === est))
    if (color) f.colores.push({ loteId, estado: est, color })
    registrar(e, actor, 'color_stock_cambiado', 'lotes', loteId, color ?? 'sin color')
    return { ok: true }
  }

  // 0073: traslado a Aprobados y firma guardada
  async tareasTraslado() { return tareasTrasladoDemo(estadoE()) }
  async miFirma(actor: Actor) { return miFirmaDemo(estadoE(), actor) }
  async guardarMiFirma(imagen: string, actor: Actor) { return guardarMiFirmaDemo(estadoE(), imagen, actor) }

  async auditoria(limite = 100): Promise<EventoAuditoria[]> {
    return estado().auditoria.slice(0, limite)
  }

  /** 0095: mismas reglas que `wms.crear_productos_cliente`. */
  async crearProductosCliente(propietarioId: string, productos: ProductoCliente[], actor: Actor): Promise<ResultadoAccion> {
    if (!puedeCrearProductosDeCliente(actor.roles)) return { ok: false, mensaje: 'Solo Dirección Técnica y su asistente registran productos de clientes.' }
    const e = estado()
    const cliente = e.panorama.propietarios.find((o) => o.id === propietarioId)
    if (!cliente) return { ok: false, mensaje: 'Elige el cliente' }
    if (cliente.esDuenoAlmacen) return { ok: false, mensaje: `Los productos de ${cliente.razonSocial} se crean en Compras: aquí solo van los de clientes de almacenamiento` }
    const r = revisarProductosCliente(productos.map((producto, i) => ({ fila: i + 1, producto })), e.panorama.productos.map((p) => p.codigo))
    if (r.errores.length) return { ok: false, mensaje: r.errores[0].error }
    if (r.yaExisten.length) return { ok: false, mensaje: `Ya existe un producto con el código ${r.yaExisten[0]}` }
    if (!r.nuevos.length) return { ok: false, mensaje: 'No hay productos para registrar' }
    for (const p of r.nuevos) {
      const id = `prod:${e.panorama.productos.length + 1}`
      e.panorama.productos.push({
        id, codigo: p.codigo, descripcion: p.descripcion, presentacion: p.presentacion, marca: p.marca, principioActivo: p.principioActivo, unidadMedida: p.unidadMedida || 'UND', estado: 'activo',
        proveedorId: `prov:${cliente.id}`, proveedor: cliente.razonSocial,
        reg: { productoId: id, registroSanitario: p.registroSanitario, rsVence: p.rsVence, fabricante: p.fabricante, formaPresentacion: p.formaPresentacion, concentracion: p.concentracion,
          condicionAlmacenamiento: p.condicionAlmacenamiento, creadoPor: actor.id, estadoValidacion: puedeValidarProducto(actor.roles) ? 'VALIDADO' : 'PENDIENTE' },
      })
      registrar(e, actor, 'producto_de_cliente_creado', 'productos', p.codigo, `Alta de producto de ${cliente.razonSocial}`)
    }
    return { ok: true }
  }

  async crearProducto(entrada: EntradaProducto, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const enPiloto = autorizarEscrituraCatalogo(modoPilotoDemo(estado()) === 'si')   // PIL-8: en el piloto los productos se crean en Compras
    if (enPiloto) return { ok: false, mensaje: enPiloto }
    const permiso = autorizarAltaProducto(actor.roles)
    if (permiso) return { ok: false, mensaje: permiso }
    const v = validarEntradaProducto(entrada)
    if (!v.ok) return { ok: false, mensaje: 'Revisa los campos marcados.', errores: v.errores as Record<string, string> }
    const e = estado()
    const codigo = entrada.codigo.trim()
    if (e.panorama.productos.some((p) => p.codigo.toLowerCase() === codigo.toLowerCase())) {
      return { ok: false, mensaje: `Ya existe un producto con el código ${codigo}.`, errores: { codigo: 'Este código ya existe.' } }
    }
    const id = `prod:${e.panorama.productos.length + 1}`
    const prod: ProductoConReg = {
      id, codigo, descripcion: entrada.descripcion.trim(), presentacion: entrada.presentacion?.trim() || undefined,
      marca: entrada.marca?.trim() || undefined, principioActivo: entrada.principioActivo?.trim() || undefined,
      unidadMedida: entrada.unidadMedida?.trim() || 'UND', estado: 'activo',
      reg: {
        productoId: id, registroSanitario: entrada.registroSanitario?.trim() || undefined, rsVence: v.rsVence,
        fabricante: entrada.fabricante?.trim() || undefined, formaPresentacion: entrada.formaPresentacion?.trim() || undefined,
        concentracion: entrada.concentracion?.trim() || undefined, condicionAlmacenamiento: entrada.condicionAlmacenamiento?.trim() || undefined,
        creadoPor: actor.id, estadoValidacion: puedeValidarProducto(actor.roles) ? 'VALIDADO' : 'PENDIENTE',
      },
    }
    e.panorama.productos.push(prod)
    registrar(e, actor, 'producto_creado', 'productos', codigo, prod.reg!.estadoValidacion === 'PENDIENTE' ? 'Alta de producto (por validar por Dirección Técnica)' : 'Alta de producto')
    for (const c of CAMPOS_REGULATORIOS) {
      const valor = prod.reg![c.clave]
      if (valor) e.cambiosRegulatorios.unshift({ id: `${id}:${c.campo}:${e.cambiosRegulatorios.length}`, productoId: id, campo: c.campo, despues: valor, usuario: actor.nombre, ts: new Date().toISOString(), motivo: 'Alta del producto' })
    }
    return { ok: true, id }
  }

  async editarRegulatorio(id: string, datos: DatosRegulatorios, motivo: string, actor: Actor): Promise<ResultadoAccion<{ cambios: number }>> {
    const permiso = autorizarEdicionRegulatoria(actor.roles)
    if (permiso) return { ok: false, mensaje: permiso }
    if ((datos.presentacion !== undefined || datos.principioActivo !== undefined) && modoPilotoDemo(estado()) === 'si') {
      return { ok: false, mensaje: 'En el piloto presentación y principio activo se corrigen en Compras: el WMS no escribe en el catálogo.' }
    }
    const e = estado()
    const prod = e.panorama.productos.find((p) => p.id === id)
    if (!prod) return { ok: false, mensaje: 'No encontramos ese producto.' }
    const actual: Regulatorio = prod.reg ?? { productoId: id, creadoPor: actor.id }
    const v = validarEdicionRegulatoria(datos, actual)
    if (!v.ok) return { ok: false, mensaje: 'Revisa los campos marcados.', errores: v.errores as Record<string, string> }
    // 0071: completar un dato vacío no pide motivo; corregir uno que ya tenía valor, sí
    const errMotivo = validarMotivoRegulatorio(motivo, { ...actual, presentacion: prod.presentacion, principioActivo: prod.principioActivo }, v.datos)
    if (errMotivo) return { ok: false, mensaje: errMotivo, errores: { motivo: errMotivo } }
    motivo = motivo?.trim() || 'Dato completado (estaba vacío)'
    const nuevo: Regulatorio = { ...actual }
    const cambios: CambioRegulatorio[] = []
    for (const c of CAMPOS_REGULATORIOS) {
      const crudo = (v.datos as Record<string, string | undefined>)[c.clave]
      if (crudo === undefined) continue
      const despues = crudo.trim() || undefined
      const antes = actual[c.clave]
      if (antes === despues) continue
      ;(nuevo as unknown as Record<string, string | undefined>)[c.clave] = despues
      cambios.push({ id: `${id}:${c.campo}:${e.cambiosRegulatorios.length + cambios.length}`, productoId: id, campo: c.campo, antes, despues, usuario: actor.nombre, ts: new Date().toISOString(), motivo: motivo.trim() })
    }
    // F3: «sin material de envase» (solo Dirección Técnica), con el mismo historial
    if (datos.sinMaterialEnvase !== undefined) {
      const permisoMarca = autorizarMarcaSinMaterialEnvase(actor.roles)
      if (permisoMarca) return { ok: false, mensaje: permisoMarca }
      const antesB = !!actual.sinMaterialEnvase
      const despuesB = esSi(datos.sinMaterialEnvase)
      if (antesB !== despuesB) {
        nuevo.sinMaterialEnvase = despuesB
        cambios.push({ id: `${id}:sin_material_envase:${e.cambiosRegulatorios.length + cambios.length}`, productoId: id, campo: 'sin_material_envase', antes: String(antesB), despues: String(despuesB), usuario: actor.nombre, ts: new Date().toISOString(), motivo: motivo.trim() })
      }
    }
    // D-38: presentación y principio activo viven en el catálogo, con el mismo historial
    for (const c of CAMPOS_CATALOGO) {
      const crudo = (v.datos as Record<string, string | undefined>)[c.clave]
      if (crudo === undefined) continue
      const despues = crudo.trim() || undefined
      const antes = prod[c.clave]
      if (antes === despues) continue
      prod[c.clave] = despues
      cambios.push({ id: `${id}:${c.campo}:${e.cambiosRegulatorios.length + cambios.length}`, productoId: id, campo: c.campo, antes, despues, usuario: actor.nombre, ts: new Date().toISOString(), motivo: motivo.trim() })
    }
    // D-196: quien valida (DT o su asistente) deja el producto validado; si edita el Administrador y cambia algo, queda por validar.
    if (puedeValidarProducto(actor.roles)) nuevo.estadoValidacion = 'VALIDADO'
    else if (cambios.length) nuevo.estadoValidacion = 'PENDIENTE'
    prod.reg = nuevo
    e.cambiosRegulatorios.unshift(...cambios.reverse())
    if (cambios.length) registrar(e, actor, 'regulatorio_editado', 'producto_regulatorio', prod.codigo, `Datos regulatorios actualizados (${cambios.length})`, motivo.trim())
    return { ok: true, cambios: cambios.length }
  }

  async validarProducto(id: string, actor: Actor): Promise<ResultadoAccion> {
    if (!puedeValidarProducto(actor.roles)) return { ok: false, mensaje: 'Solo Dirección Técnica o su asistente validan productos.' }
    const e = estado()
    const prod = e.panorama.productos.find((p) => p.id === id)
    if (!prod?.reg) return { ok: false, mensaje: 'El producto no tiene datos regulatorios cargados.' }
    if (prod.reg.estadoValidacion !== 'PENDIENTE' && prod.reg.estadoValidacion !== 'OBSERVADO') return { ok: true }
    if (!prod.reg.registroSanitario || !prod.reg.rsVence) return { ok: false, mensaje: 'Para validar hacen falta el registro sanitario y su vencimiento.' }
    prod.reg = { ...prod.reg, estadoValidacion: 'VALIDADO' }
    registrar(e, actor, 'producto_validado', 'producto_regulatorio', prod.codigo, 'Producto validado')
    return { ok: true }
  }

  async historialRegulatorio(id: string): Promise<CambioRegulatorio[]> {
    return estado().cambiosRegulatorios.filter((c) => c.productoId === id)
  }

  /** 0071 (excepción PIL-8): solo el nombre, solo Katia y Sandra, con motivo e historial. También en modo piloto. */
  async renombrarProducto(id: string, nombre: string, motivo: string, actor: Actor): Promise<ResultadoAccion<{ cambio: boolean }>> {
    const v = validarNombreProducto(nombre, motivo, actor.roles)
    if (!v.ok) return { ok: false, mensaje: v.mensaje, errores: v.errores }
    const e = estado()
    const prod = e.panorama.productos.find((p) => p.id === id)
    if (!prod) return { ok: false, mensaje: 'No encontramos ese producto.' }
    if (prod.descripcion === v.nombre) return { ok: true, cambio: false }
    const f = ficha(e)
    f.cambiosNombre.unshift({ id: String(f.cambiosNombre.length + 1), productoId: id, anterior: prod.descripcion, nuevo: v.nombre, usuario: actor.nombre, ts: new Date().toISOString(), motivo: motivo.trim() })
    registrar(e, actor, 'producto_renombrado', 'productos', prod.codigo, `Nombre: «${prod.descripcion}» → «${v.nombre}»`, motivo.trim())
    prod.descripcion = v.nombre
    return { ok: true, cambio: true }
  }

  async historialNombre(id: string): Promise<CambioNombreProducto[]> {
    return ficha(estado()).cambiosNombre.filter((c) => c.productoId === id).map((c) => ({ ...c }))
  }

  async cambiarCamposFichaObligatorios(campos: CampoFicha[], actor: Actor): Promise<ResultadoAccion> {
    if (!actor.roles.includes('direccion_tecnica') && !actor.roles.includes('admin_wms')) return { ok: false, mensaje: 'Solo Dirección Técnica o el Administrador cambian qué datos de la ficha bloquean aprobar un lote.' }
    const e = estado()
    const nuevos = camposFichaDesdeTexto(campos.join(','))
    ficha(e).camposObligatorios = nuevos
    registrar(e, actor, 'ficha_campos_obligatorios_cambiados', 'parametros', 'ficha_campos_obligatorios', nuevos.join(','))
    return { ok: true }
  }
}
