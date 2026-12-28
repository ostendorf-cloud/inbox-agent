// SPDX-License-Identifier: Elastic-2.0

import { readFileSync } from 'node:fs'
import { themeColor } from '@inbox-agent/theme/browser'
import { describe, expect, it } from 'vitest'

// The colors of the app, the documentation and the landing page are oklch values in one file. This
// reads them and checks the contrast of the pairs that the components use: 4.5:1 for text, 3:1 for
// the border of a control and the focus ring.
const css = readFileSync(new URL('../../../packages/theme/tokens.css', import.meta.url), 'utf8')

type Rgb = [number, number, number]

function tokens(selector: string): Record<string, Rgb> {
  const start = css.indexOf(`${selector} {`)
  const block = css.slice(start, css.indexOf('}', start))
  const result: Record<string, Rgb> = {}
  for (const match of block.matchAll(/--([\w-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/g)) {
    result[match[1]!] = toSrgb(Number(match[2]), Number(match[3]), Number(match[4]))
  }
  return result
}

/** An oklch color as sRGB channels from 0 to 1, clipped to the gamut. */
function toSrgb(lightness: number, chroma: number, hue: number): Rgb {
  const a = chroma * Math.cos((hue * Math.PI) / 180)
  const b = chroma * Math.sin((hue * Math.PI) / 180)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const encode = (linear: number) => {
    const value = Math.min(1, Math.max(0, linear))
    return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055
  }
  return [
    encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

function over(foreground: Rgb, background: Rgb, opacity: number): Rgb {
  return foreground.map((c, i) => c * opacity + background[i]! * (1 - opacity)) as Rgb
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}

const surfaces = [
  'background',
  'card',
  'muted',
  'accent',
  'secondary',
  'popover',
  'sidebar',
  'sidebar-accent',
]
const textPairs: [string, string][] = [
  ...['foreground', 'muted-foreground', 'primary', 'destructive'].flatMap((text) =>
    surfaces.map((surface): [string, string] => [text, surface]),
  ),
  ['card-foreground', 'card'],
  ['popover-foreground', 'popover'],
  ['primary-foreground', 'primary'],
  ['secondary-foreground', 'secondary'],
  ['accent-foreground', 'accent'],
  ['sidebar-foreground', 'sidebar'],
  ['sidebar-primary-foreground', 'sidebar-primary'],
  ['sidebar-accent-foreground', 'sidebar-accent'],
]

const controlPairs: [string, string][] = [
  ...['input', 'ring', 'sidebar-ring'].flatMap((control) =>
    surfaces.map((surface): [string, string] => [control, surface]),
  ),
]

describe.each([
  ['light', ':root'],
  ['dark', '.dark'],
])('the %s theme', (mode, selector) => {
  const theme = tokens(selector)

  it('uses the primary for browser chrome', () => {
    const hex = theme
      .primary!.map((c) =>
        Math.round(c * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
    expect(themeColor(mode)).toBe(`#${hex}`)
  })

  it('keeps the label legible on a hovered primary action', () => {
    const hover = over(theme.primary!, theme.background!, 0.9)
    expect(contrast(theme['primary-foreground']!, hover)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps input borders and validation errors visible on the blended fill', () => {
    const fill = mode === 'dark' ? over(theme.input!, theme.card!, 0.3) : theme.card!
    expect(contrast(theme.input!, fill)).toBeGreaterThanOrEqual(3)
    expect(contrast(theme.destructive!, fill)).toBeGreaterThanOrEqual(4.5)
  })

  it('defines every token it checks', () => {
    for (const name of [...textPairs, ...controlPairs].flat()) expect(theme[name], name).toBeDefined()
  })
  it.each(textPairs)('%s on %s has 4.5:1 for text', (foreground, background) => {
    expect(contrast(theme[foreground]!, theme[background]!)).toBeGreaterThanOrEqual(4.5)
  })
  it.each(controlPairs)('%s on %s has 3:1 for a control', (control, background) => {
    expect(contrast(theme[control]!, theme[background]!)).toBeGreaterThanOrEqual(3)
  })
})
