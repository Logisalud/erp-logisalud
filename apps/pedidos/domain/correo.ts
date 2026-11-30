/**
 * Validación de una dirección de correo, para listas que escribe una
 * persona a mano.
 *
 * No intenta ser exhaustiva —la gramática real de una dirección es
 * absurdamente permisiva— sino atajar el error que de verdad pasa al
 * tipear: el espacio de más, la coma en lugar del punto, el dominio sin
 * punto, la arroba que falta o que sobra.
 *
 * Vive en `domain/` y no dentro del servicio porque la misma regla la
 * necesitan la pantalla (para avisar antes de mandar) y la base (el CHECK
 * de `stock_correo_extra`), y tres copias de una regla son tres reglas.
 */
const FORMA = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** En minúsculas y sin espacios alrededor, que es como se guarda. */
export function normalizarCorreo(valor: string): string {
  return valor.trim().toLowerCase();
}

export function esCorreoValido(valor: string): boolean {
  return FORMA.test(normalizarCorreo(valor));
}

/**
 * Varias direcciones de un solo campo, separadas por coma, punto y coma,
 * espacio o salto de línea.
 *
 * Existe porque pegar una lista es lo que la gente hace de verdad, y
 * obligar a cargarlas de a una es la clase de fricción que hace que
 * alguien no la cargue.
 *
 * Devuelve las válidas (sin repetir, en el orden en que aparecieron) y
 * las inválidas tal cual se escribieron, para poder mostrarlas.
 */
export function separarCorreos(texto: string): { validos: string[]; invalidos: string[] } {
  const partes = texto
    .split(/[,;\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const validos: string[] = [];
  const invalidos: string[] = [];
  const vistos = new Set<string>();

  for (const parte of partes) {
    if (!esCorreoValido(parte)) {
      invalidos.push(parte);
      continue;
    }
    const normal = normalizarCorreo(parte);
    if (vistos.has(normal)) continue;
    vistos.add(normal);
    validos.push(normal);
  }

  return { validos, invalidos };
}
