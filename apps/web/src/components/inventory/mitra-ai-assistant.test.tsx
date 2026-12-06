import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import { AssistantMessageText } from './mitra-ai-assistant'

// Bun 1.3.x gagal memuat react-dom/server (CJS wrapper), jadi renderer dimuat
// secara dinamis. Bila tidak tersedia, uji markup dilewati alih-alih menggagalkan gerbang CI.
let renderToStaticMarkup: ((node: ReactElement) => string) | null = null
try {
  const server = await import('react-dom/server')
  renderToStaticMarkup = server.renderToStaticMarkup
} catch {
  renderToStaticMarkup = null
}

const render = (text: string): string => {
  if (!renderToStaticMarkup) throw new Error('renderToStaticMarkup tidak tersedia pada runtime ini')
  return renderToStaticMarkup(<AssistantMessageText text={text} />)
}

describe.skipIf(!renderToStaticMarkup)('AssistantMessageText', () => {
  test('renders bold and italic Markdown without visible markers', () => {
    const html = render('**Stok aman** dan ***perlu dicek***. `**kode**`')

    expect(html).toContain('<strong')
    expect(html).toContain('Stok aman</strong>')
    expect(html).toContain('<em>perlu dicek</em></strong>')
    expect(html).toContain('<code')
    expect(html).toContain('**kode**</code>')
    expect(html).not.toContain('***perlu dicek***')
  })

  test('keeps paragraph spacing, lists, tables, and code blocks readable', () => {
    const html = render(
      'Paragraf pertama.\n\nParagraf kedua.\n- **Item**\n\n| Produk | Stok |\n| --- | --- |\n| Basreng | 10 |\n\n```txt\n**tetap teks kode**\n```',
    )

    expect(html).toContain('</p><p')
    expect(html).toContain('<ul')
    expect(html).toContain('<table')
    expect(html).toContain('<pre')
    expect(html).toContain('**tetap teks kode**')
  })

  test('renders PDF export card even when tool:pdf_export JSON has trailing comma or is truncated', () => {
    const html = render(
      '```tool:pdf_export\n{\n  "title": "Rangkuman Status Kesehatan Inventaris",\n  "file_name": "inventaris_minggu_1",\n  "doc_type": "inventory_report",\n  "items": [\n    { "product_name": "Keripik Pisang Rasa Coklat", "sold_qty": 1105, },\n',
    )

    expect(html).toContain('Rangkuman Status Kesehatan Inventaris')
    expect(html).toContain('Unduh')
    expect(html).not.toContain('<pre')
  })

  test('renders PDF export card when LLM outputs a json code block with PdfExportData payload', () => {
    const html = render(
      '```json\n{\n  "title": "Rekap Mingguan",\n  "file_name": "rekap_mingguan",\n  "doc_type": "inventory_report",\n  "summary_metrics": { "total_units_sold": 4205 }\n}\n```',
    )

    expect(html).toContain('Rekap Mingguan')
    expect(html).toContain('Unduh')
    expect(html).not.toContain('<pre')
  })

  test('renders csv_export, quick_nav, restock_draft, and stock_report_draft tool cards', () => {
    const html = render(
      [
        '```tool:csv_export\n{"title":"Data Omset","file_name":"omset","headers":["Produk","Qty"],"rows":[["Basreng",10]]}\n```',
        '```tool:quick_nav\n{"title":"Navigasi Cepat","actions":[{"label":"Buka Restock","target":"restock"}]}\n```',
        '```tool:restock_draft\n{"title":"Saran Restock","items":[{"product_name":"Basreng Daun Jeruk","qty":25}]}\n```',
        '```tool:stock_report_draft\n{"title":"Konfirmasi Stok","items":[{"product_name":"Seblak Jadul Instan","qty":8}]}\n```',
      ].join('\n\n'),
    )

    expect(html).toContain('Unduh Excel (.xls)')
    expect(html).toContain('Unduh File CSV')
    expect(html).toContain('<table')
    expect(html).toContain('Buka Restock')
    expect(html).toContain('Basreng Daun Jeruk')
    expect(html).toContain('Konfirmasi &amp; Simpan Stok')
    expect(html).not.toContain('<pre')
  })

  test('renders kpi_cards and order_card tool blocks cleanly', () => {
    const html = render(
      [
        '```tool:kpi_cards\n{"title":"Ringkasan Pekan Ini","items":[{"label":"Total Omset","value":"Rp 107.635.000","tone":"ok"}]}\n```',
        '```tool:order_card\n{"order_no":"PO-20261201-001","status":"disetujui","partner_name":"Kopken Cijeruk","items":[{"product_name":"Basreng Daun Jeruk","qty_requested":20,"qty_approved":15}]}\n```',
      ].join('\n\n'),
    )

    expect(html).toContain('Ringkasan Pekan Ini')
    expect(html).toContain('Rp 107.635.000')
    expect(html).toContain('PO-20261201-001')
    expect(html).toContain('Disetujui')
    expect(html).not.toContain('<pre')
  })
})
