// CSV export (RFC 4180) with protection against spreadsheet formula injection.

const FORMULA = /^[=+\-@\t\r]/

function cell(v) {
  if (v == null) return ''
  let s = String(v)
  // A text cell starting with = + - @ could run as a formula in Excel/Sheets; numbers are left alone.
  if (typeof v === 'string' && FORMULA.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** columns: [[header, row => value], ...] */
export function toCsv(rows, columns) {
  const lines = [columns.map(([h]) => cell(h)).join(',')]
  for (const r of rows) lines.push(columns.map(([, get]) => cell(get(r))).join(','))
  return `${lines.join('\r\n')}\r\n`
}

/** Save text as a file in the browser. */
export function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  // A BOM helps Excel read UTF-8 CSV; other formats (e.g. JSON) get none.
  const parts = type.startsWith('text/csv') ? ['\ufeff', text] : [text]
  const url = URL.createObjectURL(new Blob(parts, { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
