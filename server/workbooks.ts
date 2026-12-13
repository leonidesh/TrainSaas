import ExcelJS from 'exceljs'
import type { FastifyReply } from 'fastify'
import { RequestError } from './core.js'

export const fields = ['姓名', '英文名', '邮箱', '电话']

export async function sendWorkbook(
  reply: FastifyReply,
  title: string,
  labels: string[],
  data: string[][] = [],
) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = labels.map((header) => ({
    header,
    width: header === '邮箱' ? 36 : 22,
    style: { numFmt: '@' },
  }))
  const header = sheet.getRow(1)
  header.height = 26
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF264D86' } }
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.alignment = { vertical: 'middle' }
  })
  sheet.addRows(data)
  if (data.length) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: labels.length } }
  const bytes = await workbook.xlsx.writeBuffer()
  return reply
    .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(title) + '.xlsx')
    .send(Buffer.from(bytes))
}

function value(cell: ExcelJS.Cell) {
  if (typeof cell.value === 'number' && /^0+$/.test(cell.numFmt)) {
    return String(cell.value).padStart(cell.numFmt.length, '0')
  }
  return cell.text.trim()
}

export async function readWorkbook(base64: string) {
  const book = new ExcelJS.Workbook()
  try {
    const bytes = Buffer.from(base64.split(',').pop()!, 'base64')
    await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  } catch {
    throw new RequestError('无法读取文件，请上传有效的 .xlsx 工作簿')
  }
  const sheet = book.worksheets[0]
  if (!sheet) throw new RequestError('未找到工作表，请使用导入模板')
  const headers = new Map<string, number>()
  sheet.getRow(1).eachCell((cell, index) => headers.set(value(cell), index))
  if (!headers.has('姓名')) throw new RequestError('表头必须包含“姓名”列，请使用导入模板')
  const rows: { row: number; values: string[] }[] = []
  sheet.eachRow((row, number) => {
    if (number === 1) return
    const values = fields.map((key) => (headers.has(key) ? value(row.getCell(headers.get(key)!)) : ''))
    if (values.some(Boolean) || row.hasValues) rows.push({ row: number, values })
  })
  if (!rows.length) throw new RequestError('工作簿中没有学员，请填写后重试')
  return rows
}
