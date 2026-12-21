/**
 * Buscar dentro de las obligaciones que ya están en pantalla. Puro: sin
 * Next, sin Supabase.
 *
 * Armar una propuesta de pago empieza casi siempre por un proveedor
 * concreto —«¿qué le debemos a Corgraphic?»— y la lista de candidatas pasa
 * de 60 filas. Hasta ahora había que buscarlo con el Ctrl+F del navegador,
 * que resalta pero no recorta: la fila aparece y las otras 59 siguen ahí.
 *
 * Filtra sobre lo ya cargado, no contra la base: las candidatas de una
 * propuesta son las conformes, que ya vienen enteras en la página. Ir al
 * servidor por cada letra sería más lento y mostraría lo mismo.
 */

export type ObligacionBuscable = {
  codigo: string
  numero_factura: string | null
  concepto?: string | null
  proveedor: { razon_social: string } | null
  beneficiario: { nombre: string | null } | null
}

/**
 * Sin tildes, sin mayúsculas y sin espacios de más: nadie escribe
 * «AMÉRICA MÓVIL» con la tilde en el buscador, y que el acento decida si
 * aparece o no la fila es justo lo que hace desconfiar de un buscador.
 */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Las obligaciones que coinciden con el texto, en el mismo orden en que
 * vinieron. Con menos de dos letras no filtra: una sola letra deja casi
 * todo y mueve la lista por nada.
 *
 * Busca en proveedor, beneficiario, código, número de factura y concepto —
 * los mismos campos que el buscador de Cuentas por Pagar, para que buscar
 * «Corgraphic» signifique lo mismo en las dos pantallas.
 */
export function filtrarObligaciones<T extends ObligacionBuscable>(
  filas: readonly T[],
  texto: string
): readonly T[] {
  const buscado = normalizar(texto)
  if (buscado.length < 2) return filas

  const terminos = buscado.split(' ')
  return filas.filter((o) => {
    const campos = normalizar(
      [
        o.proveedor?.razon_social ?? '',
        o.beneficiario?.nombre ?? '',
        o.codigo,
        o.numero_factura ?? '',
        o.concepto ?? '',
      ].join(' ')
    )
    // Todos los términos, en cualquier orden: «corgraphic letra» encuentra
    // la fila aunque el concepto esté antes que el proveedor.
    return terminos.every((t) => campos.includes(t))
  })
}
