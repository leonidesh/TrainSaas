import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from '@napi-rs/canvas'
import { existsSync } from 'node:fs'
import { parentPort } from 'node:worker_threads'

export interface Art {
  no: string
  name: string
  course: string
  signature: string
  logo: string
  issued: string
  expiry: string | null
  status: string
}

const fontDir = (process.env.WINDIR || 'C:/Windows') + '/Fonts/'
for (const [file, alias] of [
  ['msyh.ttc', 'CertSans'],
  ['msyhbd.ttc', 'CertBold'],
  ['simkai.ttf', 'CertKai'],
]) {
  if (existsSync(fontDir + file)) GlobalFonts.registerFromPath(fontDir + file, alias)
}
const face = (alias: string) => '"' + alias + '", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
const sans = face('CertSans'),
  bold = face('CertBold'),
  title = face('CertKai')
const ink = '#132f46',
  gold = '#a07832',
  teal = '#116963',
  muted = '#546971'
const center = 1200

function frame(c: SKRSContext2D) {
  c.fillStyle = ink
  c.fillRect(0, 0, 2400, 1700)
  c.fillStyle = '#fffdf6'
  c.fillRect(50, 50, 2300, 1600)
  c.strokeStyle = '#c4a365'
  for (const [margin, width] of [
    [28, 2],
    [82, 4],
    [95, 1.5],
  ]) {
    c.lineWidth = width
    c.strokeRect(margin, margin, 2400 - 2 * margin, 1700 - 2 * margin)
  }
  // Mirror an engraved fan motif into the four corners.
  for (const x of [0, 2400])
    for (const y of [0, 1700]) {
      c.save()
      c.translate(x, y)
      c.scale(x ? -1 : 1, y ? -1 : 1)
      c.translate(95, 95)
      c.lineWidth = 1.8
      for (let i = 0; i <= 14; i++) {
        c.beginPath()
        c.moveTo(i * 16, 0)
        c.quadraticCurveTo(200 - i * 6, 200 - (14 - i) * 6, 0, (14 - i) * 16)
        c.stroke()
      }
      c.restore()
    }
}

function medal(c: SKRSContext2D) {
  c.save()
  c.translate(center, 1350)
  c.fillStyle = ink
  for (const direction of [1, -1]) {
    c.scale(direction, 1)
    c.beginPath()
    c.moveTo(24, 45)
    c.lineTo(92, 71)
    c.lineTo(123, 177)
    c.lineTo(78, 156)
    c.lineTo(49, 192)
    c.closePath()
    c.fill()
  }
  c.restore()
  c.save()
  c.translate(center, 1350)
  c.fillStyle = '#fff9e7'
  c.strokeStyle = '#b48c3d'
  c.lineWidth = 3
  c.beginPath()
  for (let i = 0; i <= 720; i++) {
    const a = (i * Math.PI) / 360
    const r = 129 + 5 * Math.cos(32 * a)
    c.lineTo(r * Math.cos(a), r * Math.sin(a))
  }
  c.closePath()
  c.fill()
  c.stroke()
  for (const r of [114, 106, 91]) {
    c.lineWidth = r === 106 ? 6 : 2
    c.beginPath()
    c.arc(0, 0, r, 0, 2 * Math.PI)
    c.stroke()
  }
  // A pair of mirrored book pages.
  c.fillStyle = gold
  for (const direction of [1, -1]) {
    c.scale(direction, 1)
    c.beginPath()
    c.moveTo(4, -20)
    c.quadraticCurveTo(22, -38, 56, -38)
    c.lineTo(56, 25)
    c.quadraticCurveTo(22, 25, 4, 44)
    c.closePath()
    c.fill()
    c.beginPath()
    c.moveTo(66, -19)
    c.lineTo(66, 36)
    c.quadraticCurveTo(28, 36, 4, 53)
    c.stroke()
  }
  c.restore()
}

export async function render(a: Art) {
  const canvas = createCanvas(2400, 1700)
  const c = canvas.getContext('2d')
  frame(c)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  function label(value: string, x: number, y: number, size: number, color = ink, family = sans) {
    c.font = size + 'px ' + family
    c.fillStyle = color
    c.fillText(value, x, y)
  }
  function fit(
    value: string,
    x: number,
    y: number,
    width: number,
    max: number,
    min: number,
    family: string,
    color: string,
  ) {
    const clean = value.replace(/[\r\n\t]/g, ' ')
    for (let size = max; size >= min; size -= 2) {
      c.font = size + 'px ' + family
      if (c.measureText(clean).width <= width) {
        label(clean, x, y, size, color, family)
        return
      }
    }
    const parts = Array.from(
      new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(clean),
      (p) => p.segment,
    )
    c.font = min + 'px ' + family
    const split = Math.ceil(parts.length / 2)
    const lines = [parts.slice(0, split).join(''), parts.slice(split).join('')]
    if (lines.some((l) => c.measureText(l).width > width))
      throw new Error('姓名、课程或机构落款过长，请缩短后重试')
    lines.forEach((l, i) => label(l, x, y + (i - 0.5) * min * 1.25, min, color, family))
  }
  if (a.logo) {
    if (!a.logo.startsWith('data:image/')) throw new Error('机构标志格式无效')
    const img = await loadImage(Buffer.from(a.logo.split(',')[1] || '', 'base64')).catch(() => {
      throw new Error('无法读取机构标志')
    })
    const scale = Math.min(560 / img.width, 130 / img.height)
    const w = img.width * scale,
      h = img.height * scale
    c.drawImage(img, center - w / 2, 217 - h / 2, w, h)
  } else {
    fit(a.signature, center, 226, 1520, 55, 36, bold, teal)
  }
  label('结 业 证 书', center, 413, 147, ink, title)
  c.fillStyle = '#c3a264'
  c.fillRect(662, 525, 492, 3)
  c.fillRect(1246, 525, 492, 3)
  c.save()
  c.translate(center, 526)
  c.rotate(Math.PI / 4)
  c.fillRect(-13, -13, 26, 26)
  c.restore()
  label('兹 证 明', center, 622, 40, muted)
  fit(a.name, center, 765, 1880, 100, 58, bold, teal)
  label('已完成以下课程的学习，准予结业', center, 900, 48, muted)
  fit('《' + a.course + '》', center, 1036, 1920, 70, 46, bold, ink)
  c.fillStyle = '#d0b881'
  c.fillRect(210, 1164, 1980, 2)
  medal(c)
  fit(a.signature, 642, 1303, 836, 50, 32, bold, ink)
  label('颁发日期  ' + a.issued, 642, 1410, 39, ink)
  label('证书编号  ' + a.no, 1758, 1284, 38, ink)
  label('有效期至  ' + (a.expiry || '长期有效'), 1758, 1372, 39, ink)
  label('颁发时状态  ' + a.status, 1758, 1460, 36, muted)
  return canvas.encode('png')
}

parentPort?.on('message', async ({ id, art }) => {
  try {
    const png = await render(art)
    parentPort!.postMessage({ id, png })
  } catch (error) {
    parentPort!.postMessage({ id, error: error instanceof Error ? error.message : '证书图片生成失败' })
  }
})
