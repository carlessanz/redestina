// `sanejaWinAnsi`: nunca devuelve un carácter que haga lanzar a Helvetica de pdf-lib, y conserva
// todo el catalán y el castellano.

import { describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { esWinAnsi, sanejaWinAnsi } from '../src/lib/winAnsi'

const CATALA = 'àÀèÈéÉíÍïÏòÒóÓúÚüÜçÇ l·l L·L «Això és així» ’ · ª º'
const CASTELLA = 'ñÑáÁéÉíÍóÓúÚüÜ ¿Qué? ¡Sí! «comillas» “dobles” ‘simples’ – — … € • ×'

describe('sanejaWinAnsi', () => {
  it('conserva el catalán y el castellano tal cual', () => {
    expect(sanejaWinAnsi(CATALA)).toBe(CATALA)
    expect(sanejaWinAnsi(CASTELLA)).toBe(CASTELLA)
  })

  it('normaliza a NFC (una «à» descompuesta vuelve a ser una sola letra)', () => {
    expect(sanejaWinAnsi('a\u0300 e\u0301 n\u0303 c\u0327')).toBe('à é ñ ç')
  })

  it('cambia lo que tiene equivalente', () => {
    expect(sanejaWinAnsi('co\u0140laboració')).toBe('col·laboració')
    expect(sanejaWinAnsi('\u013fL')).toBe('L·L')
    expect(sanejaWinAnsi('a\u2010b\u2011c\u2212d')).toBe('a-b-c-d')
    expect(sanejaWinAnsi('\u2264 5 \u2265 3 \u2192 x')).toBe('<= 5 >= 3 -> x')
    expect(sanejaWinAnsi('\u0141ód\u017a')).toBe('Lódz')
  })

  it('quita el diacrítico que WinAnsi no tiene', () => {
    expect(sanejaWinAnsi('\u0151 \u0219 \u0103')).toBe('o s a')
  })

  it('pasa los espacios raros a espacio y quita los invisibles', () => {
    expect(sanejaWinAnsi('1\u00a0000\u202fkg\u2009x')).toBe('1 000 kg x')
    expect(sanejaWinAnsi('a\u200bb\u00adc\ufeffd')).toBe('abcd')
  })

  it('quita los emojis y pone «?» en lo demás', () => {
    expect(sanejaWinAnsi('Tomàquet \u{1f345} bo \u{1f44d}\u{1f3fd}!')).toBe('Tomàquet  bo !')
    expect(sanejaWinAnsi('\u2764\ufe0f \u{1f1ea}\u{1f1f8} 1\ufe0f\u20e3')).toBe('  1')
    expect(sanejaWinAnsi('\u4e2d\u6587 \u03a9')).toBe('?? ?')
  })

  it('los saltos de línea: espacio por defecto, conservados con `salts`', () => {
    expect(sanejaWinAnsi('a\r\nb\tc')).toBe('a b c')
    expect(sanejaWinAnsi('a\r\nb\nc', { salts: true })).toBe('a\nb\nc')
  })

  it('vacío, null y undefined \u2192 cadena vacía', () => {
    expect(sanejaWinAnsi(null)).toBe('')
    expect(sanejaWinAnsi(undefined)).toBe('')
    expect(sanejaWinAnsi('')).toBe('')
  })

  it('Helvetica de pdf-lib codifica todo lo que sale (todo el plano básico)', async () => {
    const doc = await PDFDocument.create()
    const f = await doc.embedFont(StandardFonts.Helvetica)
    const fb = await doc.embedFont(StandardFonts.HelveticaBold)
    let tot = ''
    for (let c = 0; c < 0xffff; c++) {
      if (c >= 0xd800 && c <= 0xdfff) continue
      tot += String.fromCharCode(c)
    }
    tot += '\u{1f345}\u{1f44d}\u{1f3fd}\u{1f1ea}\u{1f1f8}\u{1d538}'
    const net = sanejaWinAnsi(tot)
    for (const car of net) expect(esWinAnsi(car.codePointAt(0)!), `U+${car.codePointAt(0)!.toString(16)}`).toBe(true)
    expect(() => f.encodeText(net)).not.toThrow()
    expect(() => fb.widthOfTextAtSize(net, 8)).not.toThrow()
  })
})
