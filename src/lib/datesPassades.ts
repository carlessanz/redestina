// Fechas pasadas del EQUIPO (fase 2 del plan de diciembre, 30-11-2026). PURO, con prueba
// (`tests/datesPassades.test.ts`).
//
// Los técnicos registran días después operaciones que ya pasaron: asignar con la recogida de
// ayer, cambiar la hora a la de verdad, registrar la recogida con su fecha. La base lo admite
// solo a una sesión del equipo (`20270622200000_dates_passades_equip.sql`) y con dos límites: el
// ejercicio en curso (`fora_exercici`) y nunca dentro de un periodo ya certificado
// (`periode_certificat`, eso solo lo sabe la base). Con la recogida ya pasada NO se avisa a la
// entidad: es un registro a posteriori.
//
// Aquí, lo que la pantalla puede decir antes de llamar: desde qué día se puede elegir (el 1 de
// enero para el equipo; hoy para las entidades y los productores, como siempre) y si lo elegido
// ya es pasado (para la nota «Registre a posteriori»). El mismo margen de una hora que la base
// (`p_quan < now() - interval '1 hour'`).

import { avuiLocal } from './format'
import { limitsData } from './operacioRealitzada'

/** El margen de la base: una recogida es «pasada» si es de hace más de una hora. */
export const MARGE_PASSAT_MS = 60 * 60 * 1000

const DIA = /^\d{4}-\d{2}-\d{2}$/

/** El 1 de enero del ejercicio en curso (`aaaa-01-01`), a partir de hoy. */
export function inicExercici(avui: string): string {
  return limitsData(avui).min
}

/** El primer día que se puede elegir: el equipo, desde el 1 de enero; los demás, desde hoy. */
export function minDia(avui: string, equip: boolean): string {
  return equip ? inicExercici(avui) : avui
}

/**
 * El `min` de un `datetime-local`: el equipo, el 1 de enero a las 00:00. Sin equipo, `undefined`
 * (los campos de fecha y hora que hoy no tienen mínimo siguen sin él).
 */
export function minDataHora(avui: string, equip: boolean): string | undefined {
  return equip ? `${inicExercici(avui)}T00:00` : undefined
}

/**
 * ¿Ya ha pasado? Acepta un ISO, un `datetime-local` (`aaaa-mm-ddThh:mm`, hora local) o un día
 * suelto (`aaaa-mm-dd`: pasado si es anterior a hoy). Vacío o ilegible: no.
 */
export function esPassat(valor: string | null | undefined, ara: Date = new Date()): boolean {
  if (!valor) return false
  if (DIA.test(valor)) return valor < avuiLocal(ara)
  const t = new Date(valor).getTime()
  return !Number.isNaN(t) && t < ara.getTime() - MARGE_PASSAT_MS
}

/** El día y la hora de `CampsRecollida`: con hora, el instante; sin ella, el día. */
export function recollidaPassada(dia: string, hora: string, ara: Date = new Date()): boolean {
  if (!dia) return false
  return esPassat(hora ? `${dia}T${hora}` : dia, ara)
}

/** ¿Cae fuera del ejercicio en curso (otro año)? Vacío o ilegible: no (lo dice la base). */
export function foraExercici(valor: string | null | undefined, avui: string): boolean {
  if (!valor) return false
  const any = DIA.test(valor) || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(valor)
    ? Number(valor.slice(0, 4))
    : new Date(valor).getFullYear()
  return !Number.isNaN(any) && any !== Number(avui.slice(0, 4))
}

/** ¿El día cae después de la disponibilidad de la oferta? (para el equipo, solo un aviso). */
export function foraDisponibilitat(dia: string, disponibleFins: string | null | undefined): boolean {
  return Boolean(dia && disponibleFins && dia > disponibleFins.slice(0, 10))
}
