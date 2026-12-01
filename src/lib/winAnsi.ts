// Texto apto para las fuentes estándar de PDF (Helvetica de `pdf-lib`), que solo saben
// codificar WinAnsi (Windows-1252). Puro, sin dependencias; se prueba en `tests/winAnsi.test.ts`.
//
// POR QUÉ HACE FALTA. `pdf-lib` LANZA en cuanto un texto lleva un carácter fuera de WinAnsi
// (`WinAnsi cannot encode "…"`), y un solo emoji en el nombre de una entidad o en una nota
// tumbaría el PDF de un listado entero. Aquí se decide carácter a carácter qué se conserva:
//   · lo que WinAnsi tiene se queda tal cual: todo el catalán y el castellano (à è é í ï ò ó ú ü
//     ç ñ · ¿ ¡ ª º «»), las comillas tipográficas ‘ ’ “ ”, los guiones – —, «…», «•» y «€»;
//   · lo que tiene un equivalente razonable se cambia por él (la ela geminada «ŀ» → «l·», los
//     guiones raros → «-», los espacios finos y duros → espacio, «≤» → «<=»…);
//   · una letra con un diacrítico que WinAnsi no tiene pierde el diacrítico («ő» → «o»);
//   · los emojis (y sus selectores de variante y uniones) se quitan; cualquier otra cosa, «?».
//
// El rango aceptado se midió contra `pdf-lib` 1.17 (`font.encodeText`, 01-12-2026):
// 20-7E, A0-FF y estos 27 de la zona 80-9F de Windows-1252.

const EXTRES_1252 = [
  0x152, 0x153, 0x160, 0x161, 0x178, 0x17d, 0x17e, 0x192, 0x2c6, 0x2dc, 0x2013, 0x2014, 0x2018, 0x2019,
  0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2122,
]
const EXTRES = new Set(EXTRES_1252)

/** ¿Lo codifica WinAnsi (y por tanto Helvetica estándar)? Un solo punto de código. */
export function esWinAnsi(codi: number): boolean {
  return (codi >= 0x20 && codi <= 0x7e) || (codi >= 0xa0 && codi <= 0xff) || EXTRES.has(codi)
}

/** Equivalencias de lo que WinAnsi no tiene pero tiene un sustituto evidente. */
const EQUIVALENCIES: Record<string, string> = {
  // La ela geminada en un solo carácter (catalán antiguo o teclados móviles).
  '\u0140': 'l\u00b7', '\u013f': 'L\u00b7',
  // Guiones y menos.
  '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2015': '\u2014', '\u2212': '-', '\u2043': '-',
  // Comillas y primas que no son las tipográficas de WinAnsi.
  '\u201b': '\u2019', '\u201f': '\u201d', '\u2032': '\'', '\u2033': '"', '\u2035': '\'',
  '\u2e42': '\u201e', '\u301d': '\u201c', '\u301e': '\u201d', '\uff02': '"', '\uff07': '\'',
  // Puntos y viñetas.
  '\u2027': '\u00b7', '\u2219': '\u00b7', '\u22c5': '\u00b7', '\u2024': '.', '\u2025': '..',
  '\u25cf': '\u2022', '\u25e6': '\u2022', '\u2023': '\u2022',
  // Comparaciones, flechas y signos.
  '\u2264': '<=', '\u2265': '>=', '\u2260': '!=', '\u2248': '~', '\u2192': '->', '\u2190': '<-',
  '\u2194': '<->', '\u21d2': '=>', '\u2715': '\u00d7', '\u2713': 'v', '\u2044': '/', '\u2215': '/',
  // Letras sin descomposición canónica.
  '\u0141': 'L', '\u0142': 'l', '\u0110': 'D', '\u0111': 'd', '\u0131': 'i', '\u0127': 'h', '\u0126': 'H',
  '\u1e9e': 'SS', '\u0132': 'IJ', '\u0133': 'ij',
  // Unidades y abreviaturas frecuentes en los listados.
  '\u2116': 'No', '\u2103': '\u00baC', '\u33a1': 'm\u00b2', '\u2113': 'l',
}

/** Espacios que no son el espacio normal (duros, finos, de cifra…): pasan a espacio. */
const ESPAIS = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g
/** Invisibles que no se pintan: anchura cero, guion opcional, marcas de dirección, BOM. */
const INVISIBLES = /[\u00ad\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\ufeff]/g
/** Emojis y lo que los compone (selectores de variante, tonos de piel, etiquetas, banderas). */
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{fe00}-\u{fe0f}\u{e0020}-\u{e007f}\u{1f1e6}-\u{1f1ff}\u{20e3}]/gu
/** Las marcas diacríticas combinantes que quedan al descomponer (NFD). */
const COMBINANTS = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g
const ES_COMBINANT = /^[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]$/

export interface OpcionsWinAnsi {
  /** Conserva los `\n` (el que corta líneas los usa para partir párrafos). Por defecto, espacio. */
  salts?: boolean
}

/**
 * Deja solo lo que WinAnsi sabe codificar. Normaliza a NFC primero —una «à» que llega como
 * «a» + acento combinante se vuelve la «à» de WinAnsi— y nunca devuelve un carácter que haga
 * lanzar a `pdf-lib`.
 */
export function sanejaWinAnsi(s: string | null | undefined, opcions: OpcionsWinAnsi = {}): string {
  if (!s) return ''
  let text = String(s).normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLES, '')
    .replace(EMOJI, '')
    .replace(ESPAIS, ' ')
  // Tabuladores y el resto de controles: espacio (los `\n`, según la opción).
  text = opcions.salts
    ? text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ')
    : text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')

  let sortida = ''
  for (const car of text) {
    const codi = car.codePointAt(0)!
    if (car === '\n' || esWinAnsi(codi)) { sortida += car; continue }
    const equivalent = EQUIVALENCIES[car]
    if (equivalent !== undefined) { sortida += equivalent; continue }
    // Sin equivalencia: se prueba a quitarle el diacrítico («ő» → «o», «ș» → «s»).
    const base = car.normalize('NFD').replace(COMBINANTS, '')
    if (base && [...base].every((b) => esWinAnsi(b.codePointAt(0)!))) { sortida += base; continue }
    // Una marca combinante suelta que no se ha podido fundir: fuera, sin dejar rastro.
    if (ES_COMBINANT.test(car)) continue
    sortida += '?'
  }
  return sortida
}
