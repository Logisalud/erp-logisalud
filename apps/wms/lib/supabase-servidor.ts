import 'server-only'

import * as React from 'react'
import { crearClienteServidor as crearCliente } from '@logisalud/auth/server'

// Un solo cliente de Supabase por request (2026-12-18). Antes cada lectura creaba su cliente; al entrar después de un rato, con la sesión
// vencida, cada uno renovaba el token por su cuenta: decenas de renovaciones a la vez en una sola pantalla, Supabase respondía «Request rate
// limit reached» (429), algunas lecturas salían sin sesión («permission denied») y la pantalla caía en «No pudimos cargar esta pantalla».
// Con un cliente por request la sesión se renueva una sola vez. `cache` solo existe en el React de los Server Components (el que trae Next);
// fuera de ahí (pruebas en Node) se crea un cliente por llamada, como antes.
const cache: <F extends (...args: never[]) => unknown>(f: F) => F = (React as unknown as { cache?: <F>(f: F) => F }).cache ?? ((f) => f)

export const crearClienteServidor = cache(() => crearCliente())
