import { useEffect, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import { Printer, X, FileText, Receipt, Check, Copy } from 'lucide-react'
import type { Order } from '@/lib/inventory-types'

type DeliveryReceiptModalProps = {
  order: Order
  open: boolean
  onOpenChange: (open: boolean) => void
  afterShipment?: boolean
}

type PrintFormat = 'surat_jalan' | 'thermal'

function printDocumentViaIframe(htmlContent: string) {
  const existingFrame = document.getElementById('daisuki-print-frame')
  if (existingFrame) {
    existingFrame.remove()
  }

  const iframe = document.createElement('iframe')
  iframe.id = 'daisuki-print-frame'
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.style.visibility = 'hidden'

  document.body.appendChild(iframe)

  const doc = iframe.contentWindow?.document
  if (!doc) return

  doc.open()
  doc.write(htmlContent)
  doc.close()

  setTimeout(() => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()
  }, 250)
}

export function DeliveryReceiptModal({
  order,
  open,
  onOpenChange,
  afterShipment = false,
}: DeliveryReceiptModalProps) {
  const barcodeRef = useRef<SVGSVGElement>(null)
  const [printFormat, setPrintFormat] = useState<PrintFormat>('surat_jalan')
  const [qrData, setQrData] = useState<{ token: string; image: string } | null>(null)
  const [barcodeSvgHtml, setBarcodeSvgHtml] = useState('')
  const [error, setError] = useState('')
  const [copiedCode, setCopiedCode] = useState(false)

  const qr = qrData && qrData.token === order.delivery_qr_token ? qrData.image : null
  const shippedItems = order.items.filter((item) => (item.qty_approved ?? 0) > 0)
  const total = shippedItems.reduce((sum, item) => sum + (item.qty_approved ?? 0), 0)

  const partnerTypeLabel =
    order.partner_type === 'kafe'
      ? 'Kafe'
      : order.partner_type === 'hotel'
        ? 'Hotel'
        : order.partner_type === 'restoran'
          ? 'Restoran'
          : order.partner_type === 'minimarket'
            ? 'Minimarket'
            : order.partner_type

  const shippedDate = order.shipped_at
    ? new Date(order.shipped_at).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : new Date(order.created_at).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })

  useEffect(() => {
    if (!open || !order.delivery_code || !order.delivery_qr_token) return
    let alive = true
    setError('')
    setQrData(null)
    setBarcodeSvgHtml('')
    barcodeRef.current?.replaceChildren()

    Promise.all([import('qrcode'), import('jsbarcode')])
      .then(async ([QRCode, JsBarcode]) => {
        const image = await QRCode.toDataURL(order.delivery_qr_token!, {
          width: 640,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: {
            dark: '#000000',
            light: '#ffffff',
          },
        })
        if (!alive || !barcodeRef.current) return
        JsBarcode.default(barcodeRef.current, order.delivery_code!, {
          format: 'CODE128',
          width: 1.8,
          height: 50,
          margin: 4,
          displayValue: true,
          fontSize: 14,
          background: '#ffffff',
          lineColor: '#000000',
        })
        barcodeRef.current.removeAttribute('class')
        setBarcodeSvgHtml(barcodeRef.current.outerHTML)
        setQrData({ token: order.delivery_qr_token!, image })
      })
      .catch(() => {
        if (alive) setError('Kode resi belum dapat dibuat. Tutup lalu buka kembali resi.')
      })
    return () => {
      alive = false
    }
  }, [open, order.delivery_code, order.delivery_qr_token])

  const handleCopyCode = () => {
    if (!order.delivery_code) return
    void navigator.clipboard.writeText(order.delivery_code)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
  }

  const handlePrint = () => {
    if (!qr || !barcodeSvgHtml) return

    if (printFormat === 'surat_jalan') {
      const rowsHtml = shippedItems
        .map(
          (item, idx) => `
          <tr>
            <td style="text-align: center; color: #6b7280;">${idx + 1}</td>
            <td>
              <strong>${item.product_name}</strong>${
                item.qty_requested > (item.qty_approved ?? 0)
                  ? ` <span style="font-size: 8pt; color: #6b7280;">(diminta ${item.qty_requested})</span>`
                  : ''
              }
            </td>
            <td style="text-align: right; font-weight: 700; font-size: 10pt;">${item.qty_approved} ${item.product_unit}</td>
          </tr>`,
        )
        .join('')

      const a4Html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Surat Jalan - ${order.order_no}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 14mm;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: Arial, Helvetica, sans-serif;
      color: #111827;
      background: #ffffff;
      font-size: 10pt;
      line-height: 1.4;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .sj-container {
      width: 100%;
      margin: 0 auto;
    }
    .sj-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      padding-bottom: 10px;
      border-bottom: 2px solid #111827;
    }
    .sj-brand-name {
      font-size: 18pt;
      font-weight: 800;
      color: #111827;
      line-height: 1;
    }
    .sj-brand-sub {
      font-size: 8.5pt;
      color: #4b5563;
      margin-top: 3px;
    }
    .sj-title-box {
      text-align: right;
    }
    .sj-title {
      font-size: 15pt;
      font-weight: 800;
      color: #111827;
      line-height: 1;
    }
    .sj-status {
      display: inline-block;
      margin-top: 4px;
      font-size: 8pt;
      font-weight: 700;
      color: #111827;
      border: 1px solid #111827;
      padding: 1px 6px;
      border-radius: 3px;
    }
    .sj-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 12px;
      margin-bottom: 12px;
    }
    .sj-card {
      border: 1px solid #d1d5db;
      border-radius: 4px;
      padding: 8px 12px;
    }
    .sj-card-title {
      font-size: 7.5pt;
      font-weight: 700;
      text-transform: uppercase;
      color: #4b5563;
      margin-bottom: 5px;
      border-bottom: 1px solid #e5e7eb;
      padding-bottom: 3px;
    }
    .sj-card table {
      width: 100%;
      font-size: 9pt;
      border-collapse: collapse;
    }
    .sj-card td {
      padding: 2px 0;
      vertical-align: top;
    }
    .sj-card td.lbl {
      width: 105px;
      color: #4b5563;
    }
    .sj-card td.val {
      font-weight: 600;
      color: #111827;
    }
    .sj-note {
      border: 1px solid #d1d5db;
      border-radius: 4px;
      padding: 6px 10px;
      margin-bottom: 10px;
      font-size: 8.5pt;
    }
    .sj-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 4px;
      margin-bottom: 12px;
      font-size: 9pt;
    }
    .sj-table th {
      background-color: #f3f4f6;
      color: #111827;
      font-weight: 700;
      text-align: left;
      padding: 7px 9px;
      border: 1px solid #d1d5db;
      font-size: 8pt;
    }
    .sj-table td {
      padding: 6px 9px;
      border: 1px solid #d1d5db;
      color: #111827;
    }
    .sj-table tfoot td {
      background-color: #f3f4f6;
      font-weight: 700;
      border: 1px solid #d1d5db;
      padding: 7px 9px;
    }
    .sj-verification {
      display: flex;
      align-items: center;
      border: 1.5px solid #111827;
      border-radius: 6px;
      padding: 16px 18px;
      margin-top: 16px;
      margin-bottom: 16px;
      gap: 20px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sj-verif-qr-box {
      flex-shrink: 0;
      border: 1.5px solid #111827;
      border-radius: 4px;
      padding: 2.5mm;
      background: #ffffff;
    }
    .sj-verif-qr {
      display: block;
      width: 58mm;
      height: 58mm;
      image-rendering: crisp-edges;
      image-rendering: pixelated;
    }
    .sj-verif-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 12px;
    }
    .sj-verif-text h4 {
      font-size: 13pt;
      font-weight: 800;
      color: #111827;
      margin-bottom: 4px;
    }
    .sj-verif-text p {
      font-size: 9.5pt;
      color: #374151;
      line-height: 1.4;
    }
    .sj-verif-barcode {
      border-top: 1px dashed #d1d5db;
      padding-top: 10px;
      text-align: left;
    }
    .sj-verif-barcode svg {
      display: block;
      width: 100%;
      max-width: 82mm;
      height: auto;
    }
    .sj-signatures {
      display: flex;
      justify-content: flex-end;
      margin-top: 18px;
      padding-top: 10px;
    }
    .sj-stamp-box {
      width: 220px;
      text-align: center;
    }
    .sj-stamp-label {
      font-size: 8.5pt;
      color: #6b7280;
      margin-bottom: 4px;
    }
    .sj-stamp-visual {
      position: relative;
      height: 82px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sj-sig-name {
      font-size: 9pt;
      font-weight: 700;
      color: #111827;
      border-top: 1px solid #d1d5db;
      padding-top: 5px;
    }
    .sj-sig-date {
      font-size: 7.5pt;
      color: #6b7280;
      margin-top: 2px;
    }
  </style>
</head>
<body>
  <div class="sj-container">
    <div class="sj-header">
      <div>
        <h1 class="sj-brand-name">DAISUKI</h1>
        <p class="sj-brand-sub">Gudang Pusat</p>
      </div>
      <div class="sj-title-box">
        <h2 class="sj-title">SURAT JALAN</h2>
        <p class="sj-brand-sub" style="font-family: monospace; margin-top: 2px;">${order.delivery_code || order.order_no}</p>
      </div>
    </div>

    <div class="sj-grid">
      <div class="sj-card">
        <table>
          <tr>
            <td class="lbl">No. PO</td>
            <td class="val" style="font-family: monospace;">${order.order_no}</td>
          </tr>
          <tr>
            <td class="lbl">Tanggal</td>
            <td class="val">${shippedDate}</td>
          </tr>
        </table>
      </div>

      <div class="sj-card">
        <table>
          <tr>
            <td class="lbl">Tujuan</td>
            <td class="val">${order.partner_name}${partnerTypeLabel ? ` · ${partnerTypeLabel}` : ''}</td>
          </tr>
          <tr>
            <td class="lbl">Alamat</td>
            <td class="val">${order.partner_address || 'Alamat cabang terdaftar'}</td>
          </tr>
        </table>
      </div>
    </div>

    ${
      order.admin_note || order.note
        ? `<div class="sj-note"><strong>Catatan:</strong> ${order.admin_note || order.note}</div>`
        : ''
    }

    <table class="sj-table">
      <thead>
        <tr>
          <th style="width: 36px; text-align: center;">No</th>
          <th>Produk</th>
          <th style="width: 110px; text-align: right;">Jumlah</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="2" style="text-align: right;">Total (${shippedItems.length} produk)</td>
          <td style="text-align: right; font-size: 10.5pt;">${total} pcs</td>
        </tr>
      </tfoot>
    </table>

    <div class="sj-verification">
      <div class="sj-verif-qr-box">
        <img src="${qr}" class="sj-verif-qr" alt="QR Code Verifikasi" />
      </div>
      <div class="sj-verif-body">
        <div class="sj-verif-text">
          <h4>Konfirmasi Penerimaan</h4>
          <p>Pindai QR code atau masukkan kode surat jalan di portal Mitra saat barang tiba.</p>
        </div>
        <div class="sj-verif-barcode">
          ${barcodeSvgHtml}
        </div>
      </div>
    </div>

    <div class="sj-signatures">
      <div class="sj-stamp-box">
        <p class="sj-stamp-label">Disahkan oleh,</p>
        <div class="sj-stamp-visual">
          <svg width="160" height="78" viewBox="0 0 160 78" fill="none" xmlns="http://www.w3.org/2000/svg">
            <g transform="rotate(-7 80 39)" opacity="0.88">
              <circle cx="52" cy="39" r="32" stroke="#B91C1C" stroke-width="2" />
              <circle cx="52" cy="39" r="27" stroke="#B91C1C" stroke-width="0.9" stroke-dasharray="2.5 2" />
              <text x="52" y="34" text-anchor="middle" fill="#B91C1C" font-size="8.5" font-weight="800" font-family="Arial, sans-serif" letter-spacing="1">DAISUKI</text>
              <line x1="28" y1="39" x2="76" y2="39" stroke="#B91C1C" stroke-width="0.8" />
              <text x="52" y="48" text-anchor="middle" fill="#B91C1C" font-size="6.2" font-weight="700" font-family="Arial, sans-serif" letter-spacing="0.6">DOKUMEN RESMI</text>
            </g>
            <path d="M58 52 C68 24, 79 18, 84 42 C87 54, 96 24, 105 32 C111 37, 108 49, 118 45 C127 41, 136 33, 148 37" stroke="#111827" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M68 58 C92 54, 120 53, 145 55" stroke="#111827" stroke-width="1.2" stroke-linecap="round" opacity="0.7" />
          </svg>
        </div>
        <p class="sj-sig-name">Daisuki Gudang Pusat</p>
        <p class="sj-sig-date">Sah otomatis · ${shippedDate}</p>
      </div>
    </div>
  </div>
</body>
</html>`

      printDocumentViaIframe(a4Html)
    } else {
      const thermalRowsHtml = shippedItems
        .map(
          (item) => `
        <tr>
          <td style="padding: 4px 0; border-bottom: 1px dashed #000000; vertical-align: top;">
            <strong>${item.product_name}</strong>${
              item.qty_requested > (item.qty_approved ?? 0)
                ? `<div style="font-size: 7.5pt;">Diminta: ${item.qty_requested} ${item.product_unit}</div>`
                : ''
            }
          </td>
          <td style="text-align: right; padding: 4px 0; border-bottom: 1px dashed #000000; font-weight: 700; white-space: nowrap; vertical-align: top;">
            ${item.qty_approved} ${item.product_unit}
          </td>
        </tr>`,
        )
        .join('')

      const thermalHtml = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Struk Thermal - ${order.order_no}</title>
  <style>
    @page {
      size: 80mm auto;
      margin: 3mm 4mm;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: Arial, Helvetica, sans-serif;
      color: #000000;
      background: #ffffff;
      font-size: 8.5pt;
      line-height: 1.35;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .thermal-container {
      width: 72mm;
      margin: 0 auto;
    }
    .thermal-header {
      text-align: center;
      border-bottom: 2px solid #000000;
      padding-bottom: 6px;
      margin-bottom: 6px;
    }
    .thermal-brand {
      font-size: 14pt;
      font-weight: 800;
      margin: 0;
    }
    .thermal-sub {
      font-size: 8pt;
      font-weight: 700;
      margin-top: 2px;
    }
    .thermal-row {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 2px;
      font-size: 8pt;
    }
    .thermal-mono {
      font-family: monospace;
      font-weight: 700;
    }
    .thermal-divider {
      border-top: 1px dashed #000000;
      margin: 5px 0;
    }
    .thermal-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.5pt;
      margin: 4px 0;
    }
    .thermal-table th {
      border-top: 1px solid #000000;
      border-bottom: 1px solid #000000;
      padding: 4px 0;
      text-align: left;
      font-size: 8pt;
    }
    .thermal-total-row {
      display: flex;
      justify-content: space-between;
      font-weight: 800;
      font-size: 10pt;
      border-top: 2px solid #000000;
      padding-top: 5px;
      margin-top: 4px;
    }
    .thermal-qr {
      text-align: center;
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px dashed #000000;
    }
    .thermal-qr img {
      width: 140px;
      height: 140px;
      margin: 4px auto;
      display: block;
    }
    .thermal-barcode {
      text-align: center;
      margin-top: 4px;
    }
    .thermal-barcode svg {
      max-width: 100%;
      height: auto;
    }
    .thermal-footer {
      text-align: center;
      font-size: 7.5pt;
      border-top: 1px dashed #000000;
      padding-top: 5px;
      margin-top: 6px;
      line-height: 1.3;
    }
  </style>
</head>
<body>
  <div class="thermal-container">
    <div class="thermal-header">
      <h1 class="thermal-brand">DAISUKI</h1>
      <p class="thermal-sub">RESI PENGIRIMAN BARANG</p>
    </div>

    <div class="thermal-row">
      <span>No. SJ:</span>
      <span class="thermal-mono">${order.delivery_code || '-'}</span>
    </div>
    <div class="thermal-row">
      <span>No. PO:</span>
      <span class="thermal-mono">${order.order_no}</span>
    </div>
    <div class="thermal-row">
      <span>Tgl Kirim:</span>
      <span>${shippedDate}</span>
    </div>

    <div class="thermal-divider"></div>

    <div class="thermal-row">
      <span>Tujuan:</span>
      <strong>${order.partner_name} (${partnerTypeLabel})</strong>
    </div>
    ${order.partner_address ? `
    <div style="font-size: 7.5pt; margin-top: 2px;">
      ${order.partner_address}
    </div>` : ''}
    ${order.admin_note || order.note ? `
    <div style="font-size: 7.5pt; margin-top: 3px;">
      <strong>Catatan:</strong> ${order.admin_note || order.note}
    </div>` : ''}

    <div class="thermal-divider"></div>

    <table class="thermal-table">
      <thead>
        <tr>
          <th style="width: 72%;">Produk</th>
          <th style="text-align: right;">Qty</th>
        </tr>
      </thead>
      <tbody>
        ${thermalRowsHtml}
      </tbody>
    </table>

    <div class="thermal-total-row">
      <span>TOTAL (${shippedItems.length} item)</span>
      <span>${total} pcs</span>
    </div>

    <div class="thermal-qr">
      <p style="font-size: 8pt; font-weight: 700;">PINDAI SAAT TERIMA BARANG</p>
      <img src="${qr}" alt="QR Code" />
      <div class="thermal-barcode">
        ${barcodeSvgHtml}
      </div>
    </div>

    <p class="thermal-footer">
      Simpan struk ini bersama paket.<br />
      Mitra memindai QR / kode SJ saat barang tiba.
    </p>
  </div>
</body>
</html>`

      printDocumentViaIframe(thermalHtml)
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-ink-900/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[71] max-h-[94vh] w-[calc(100%-1.5rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-line bg-surface shadow-xs shadow-2xl focus:outline-none">
          {/* Header Dialog */}
          <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-surface/95 px-5 py-4 backdrop-blur-md sm:px-6">
            <div>
              <Dialog.Title className="font-display text-xl font-bold text-ink-900">
                {afterShipment ? 'Barang Dikirim · Cetak Dokumen' : 'Cetak Resi / Surat Jalan'}
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:bg-ink-50 hover:text-ink-900 cursor-pointer"
                aria-label="Tutup dialog cetak"
              >
                <X className="size-5" />
              </button>
            </Dialog.Close>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {/* Off-screen SVG used for JsBarcode generation (avoid class="hidden" so outerHTML stays visible) */}
            <div className="sr-only" aria-hidden="true">
              <svg ref={barcodeRef} />
            </div>

            {error ? (
              <p role="alert" className="rounded-lg border border-crit/30 bg-crit-bg/30 p-3 text-sm text-crit-fg">
                {error}
              </p>
            ) : null}

            {/* Pilihan Format Cetak & Salin Kode (Unified Action Toolbar) */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-line bg-paper/60 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted">
                  No. SJ:
                </span>
                {order.delivery_code ? (
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    title="Klik untuk menyalin kode surat jalan"
                    className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-bold text-ink-900 shadow-2xs transition hover:bg-ink-50 hover:border-ink-400 cursor-pointer"
                  >
                    {copiedCode ? (
                      <Check className="size-3.5 text-ok" />
                    ) : (
                      <Copy className="size-3.5 text-muted" />
                    )}
                    <span className="font-mono tracking-tight">{order.delivery_code}</span>
                    <span className="text-[10px] font-normal text-muted">
                      ({copiedCode ? 'Tersalin' : 'Salin'})
                    </span>
                  </button>
                ) : (
                  <span className="font-mono text-xs text-muted">-</span>
                )}
              </div>

              <div className="inline-flex rounded-lg border border-line bg-surface shadow-xs p-1 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setPrintFormat('surat_jalan')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                    printFormat === 'surat_jalan'
                      ? 'bg-ink-900 text-white shadow-xs'
                      : 'text-ink-600 hover:text-ink-900'
                  }`}
                >
                  <FileText className="size-4" />
                  <span>Surat Jalan (A4 Standar)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintFormat('thermal')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                    printFormat === 'thermal'
                      ? 'bg-ink-900 text-white shadow-xs'
                      : 'text-ink-600 hover:text-ink-900'
                  }`}
                >
                  <Receipt className="size-4" />
                  <span>Struk Thermal (80 mm)</span>
                </button>
              </div>
            </div>

            {/* Card Preview Dokumen */}
            <div className="rounded-xl border border-line bg-ink-100/60 p-4 sm:p-6 overflow-hidden">
              {/* Tampilan Preview: A4 Surat Jalan (Simpel, Jelas, + Cap TTD Otomatis Daisuki) */}
              {printFormat === 'surat_jalan' ? (
                <div className="mx-auto w-full max-w-2xl rounded-lg border border-line/80 bg-surface p-5 sm:p-7 text-xs text-ink-900 shadow-md">
                  {/* Kop Surat Jalan Ringkas */}
                  <div className="flex items-end justify-between border-b-2 border-ink-900 pb-3">
                    <div>
                      <span className="text-xl font-extrabold tracking-tight text-ink-900">
                        DAISUKI
                      </span>
                      <p className="mt-0.5 text-[11px] text-muted">Gudang Pusat</p>
                    </div>
                    <div className="text-right">
                      <span className="text-base font-extrabold uppercase tracking-wide text-ink-900">
                        SURAT JALAN
                      </span>
                      <p className="mt-0.5 font-mono text-[11px] font-semibold text-muted">
                        {order.delivery_code || order.order_no}
                      </p>
                    </div>
                  </div>

                  {/* Info Pengiriman & Tujuan (Ringkas 2 Kolom) */}
                  <div className="mt-4 grid grid-cols-1 gap-3 border-b border-line pb-3.5 text-xs sm:grid-cols-2">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 sm:justify-start">
                        <span className="w-16 shrink-0 text-muted">No. PO</span>
                        <strong className="font-mono text-ink-900">{order.order_no}</strong>
                      </div>
                      <div className="flex items-center justify-between gap-2 sm:justify-start">
                        <span className="w-16 shrink-0 text-muted">Tanggal</span>
                        <span className="tabular-nums text-ink-800">{shippedDate}</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-baseline gap-2">
                        <span className="w-14 shrink-0 text-muted">Tujuan</span>
                        <strong className="text-ink-900">
                          {order.partner_name}
                          {partnerTypeLabel ? (
                            <span className="font-normal text-muted"> · {partnerTypeLabel}</span>
                          ) : null}
                        </strong>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="w-14 shrink-0 text-muted">Alamat</span>
                        <span className="text-ink-800 leading-snug">
                          {order.partner_address || 'Alamat cabang terdaftar'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Catatan jika ada */}
                  {order.admin_note || order.note ? (
                    <div className="mt-3 rounded-md bg-ink-50 px-3 py-2 text-xs text-ink-800">
                      <span className="font-semibold text-ink-900">Catatan:</span>{' '}
                      <span>{order.admin_note || order.note}</span>
                    </div>
                  ) : null}

                  {/* Tabel Barang Ringkas (3 Kolom: No · Produk · Jumlah) */}
                  <table className="mt-3.5 w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-y border-ink-300 bg-ink-50/80 text-ink-900">
                        <th className="w-10 px-2.5 py-2 text-center font-bold">No</th>
                        <th className="px-2.5 py-2 text-left font-bold">Produk</th>
                        <th className="w-28 px-2.5 py-2 text-right font-bold">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {shippedItems.map((item, idx) => (
                        <tr key={item.id}>
                          <td className="px-2.5 py-2 text-center tabular-nums text-muted">
                            {idx + 1}
                          </td>
                          <td className="px-2.5 py-2">
                            <span className="font-semibold text-ink-900">
                              {item.product_name}
                            </span>
                            {item.qty_requested > (item.qty_approved ?? 0) ? (
                              <span className="ml-1.5 text-[11px] text-muted">
                                (diminta {item.qty_requested})
                              </span>
                            ) : null}
                          </td>
                          <td className="px-2.5 py-2 text-right font-bold tabular-nums text-ink-900">
                            {item.qty_approved} {item.product_unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-ink-900 font-bold">
                        <td colSpan={2} className="px-2.5 py-2.5 text-right text-muted">
                          Total ({shippedItems.length} produk)
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-sm tabular-nums text-ink-900">
                          {total} pcs
                        </td>
                      </tr>
                    </tfoot>
                  </table>

                  {/* QR Code & Barcode (proporsional dengan cetakan A4 58mm) */}
                  <div className="mt-4 flex flex-col items-center gap-4 rounded-lg border border-ink-900/80 p-4 sm:flex-row sm:gap-5 sm:p-5">
                    <div className="shrink-0 rounded-md border border-ink-900 bg-white p-2">
                      {qr ? (
                        <img
                          src={qr}
                          alt="QR Code Verifikasi"
                          className="block size-40 bg-white [image-rendering:pixelated] sm:size-52"
                        />
                      ) : (
                        <div className="flex size-40 items-center justify-center rounded-sm bg-ink-100 text-xs text-muted sm:size-52">
                          Memuat QR...
                        </div>
                      )}
                    </div>

                    <div className="flex w-full min-w-0 flex-1 flex-col justify-center gap-3 text-center sm:text-left">
                      <div>
                        <p className="text-sm font-extrabold text-ink-900 sm:text-base">
                          Konfirmasi Penerimaan
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-muted">
                          Pindai QR code atau masukkan kode surat jalan di portal Mitra saat barang tiba.
                        </p>
                      </div>

                      <div className="flex justify-center border-t border-dashed border-line pt-3 sm:justify-start">
                        {barcodeSvgHtml ? (
                          <div
                            className="w-full max-w-[270px] [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
                            dangerouslySetInnerHTML={{ __html: barcodeSvgHtml }}
                          />
                        ) : (
                          <div className="h-14 w-full max-w-[270px] animate-pulse rounded bg-ink-100" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Cap Stempel & TTD Otomatis Resmi Daisuki */}
                  <div className="mt-5 flex justify-end pt-2">
                    <div className="w-[210px] text-center">
                      <p className="text-[11px] text-muted">Disahkan oleh,</p>
                      <div className="my-1 flex h-[76px] items-center justify-center">
                        <svg
                          width="160"
                          height="76"
                          viewBox="0 0 160 78"
                          fill="none"
                          aria-label="Cap dan tanda tangan resmi Daisuki"
                        >
                          <g transform="rotate(-7 80 39)" opacity="0.9">
                            <circle cx="52" cy="39" r="32" stroke="#B91C1C" strokeWidth="2" />
                            <circle
                              cx="52"
                              cy="39"
                              r="27"
                              stroke="#B91C1C"
                              strokeWidth="0.9"
                              strokeDasharray="2.5 2"
                            />
                            <text
                              x="52"
                              y="34"
                              textAnchor="middle"
                              fill="#B91C1C"
                              fontSize="8.5"
                              fontWeight="800"
                              letterSpacing="1"
                            >
                              DAISUKI
                            </text>
                            <line x1="28" y1="39" x2="76" y2="39" stroke="#B91C1C" strokeWidth="0.8" />
                            <text
                              x="52"
                              y="48"
                              textAnchor="middle"
                              fill="#B91C1C"
                              fontSize="6.2"
                              fontWeight="700"
                              letterSpacing="0.6"
                            >
                              DOKUMEN RESMI
                            </text>
                          </g>
                          <path
                            d="M58 52 C68 24, 79 18, 84 42 C87 54, 96 24, 105 32 C111 37, 108 49, 118 45 C127 41, 136 33, 148 37"
                            stroke="#111827"
                            strokeWidth="2.1"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M68 58 C92 54, 120 53, 145 55"
                            stroke="#111827"
                            strokeWidth="1.2"
                            strokeLinecap="round"
                            opacity="0.7"
                          />
                        </svg>
                      </div>
                      <p className="border-t border-ink-300 pt-1 text-xs font-bold text-ink-900">
                        Daisuki Gudang Pusat
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted">
                        Sah otomatis · {shippedDate}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                /* Tampilan Preview: Thermal Struk 80mm */
                <article className="mx-auto w-full max-w-[80mm] rounded-lg border border-line bg-white p-4 font-sans text-xs text-black shadow-xs">
                  <header className="border-b-2 border-black pb-2 text-center">
                    <p className="text-lg font-extrabold tracking-tight">DAISUKI</p>
                    <p className="text-[10px] font-bold tracking-wider">RESI PENGIRIMAN BARANG</p>
                  </header>

                  <dl className="mt-2.5 space-y-1 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <dt>No. SJ:</dt>
                      <dd className="font-mono font-bold text-right">{order.delivery_code || '-'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>No. PO:</dt>
                      <dd className="font-mono font-bold text-right">{order.order_no}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Tgl Kirim:</dt>
                      <dd className="tabular-nums text-right">{shippedDate}</dd>
                    </div>
                    <div className="border-t border-dashed border-black/50 pt-1.5">
                      <dt>Tujuan:</dt>
                      <dd className="font-bold">
                        {order.partner_name} ({partnerTypeLabel})
                      </dd>
                    </div>
                    {order.partner_address ? (
                      <div>
                        <dd className="break-words text-[10px] leading-snug">{order.partner_address}</dd>
                      </div>
                    ) : null}
                    {order.admin_note || order.note ? (
                      <div className="pt-0.5 text-[10px]">
                        <span className="font-bold">Catatan:</span> {order.admin_note || order.note}
                      </div>
                    ) : null}
                  </dl>

                  <table className="mt-2.5 w-full table-fixed border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="border-y border-black">
                        <th className="w-[72%] py-1 font-bold">Produk</th>
                        <th className="py-1 text-right font-bold">Qty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shippedItems.map((item) => (
                        <tr key={item.id} className="border-b border-dashed border-black/40 align-top">
                          <td className="break-words py-1.5 pr-1 font-semibold">
                            {item.product_name}
                            {item.qty_requested > (item.qty_approved ?? 0) ? (
                              <span className="block text-[10px] font-normal">
                                Diminta: {item.qty_requested} {item.product_unit}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-1.5 text-right tabular-nums font-bold whitespace-nowrap">
                            {item.qty_approved} {item.product_unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-black font-extrabold">
                        <th className="py-1.5">TOTAL ({shippedItems.length} item)</th>
                        <td className="py-1.5 text-right tabular-nums">{total} pcs</td>
                      </tr>
                    </tfoot>
                  </table>

                  <div className="mt-2 flex flex-col items-center gap-1.5 border-t border-dashed border-black/50 pt-2.5 text-center">
                    <p className="text-[10px] font-bold">PINDAI SAAT TERIMA BARANG</p>
                    {qr ? (
                      <img src={qr} alt="QR Code verifikasi" className="size-32 bg-white" />
                    ) : (
                      <p className="py-4 text-[10px]">Memuat QR...</p>
                    )}
                    <div className="w-full flex justify-center">
                      {barcodeSvgHtml ? (
                        <div
                          className="[&_svg]:max-w-full [&_svg]:h-auto"
                          dangerouslySetInnerHTML={{ __html: barcodeSvgHtml }}
                        />
                      ) : (
                        <div className="h-10 w-28 rounded bg-ink-100 animate-pulse" />
                      )}
                    </div>
                  </div>
                  <p className="mt-2 border-t border-dashed border-black/50 pt-1.5 text-center text-[10px] leading-tight">
                    Simpan struk ini bersama paket.<br />
                    Mitra memindai QR / kode SJ saat barang tiba.
                  </p>
                </article>
              )}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="sticky bottom-0 flex flex-col gap-2 border-t border-line bg-surface p-4 sm:flex-row sm:justify-end sm:p-5">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="min-h-11 rounded-md border border-line bg-surface px-5 text-sm font-semibold text-ink-800 hover:bg-paper cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={!qr || Boolean(error)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-ink-900 px-6 text-sm font-semibold text-white shadow-2xs hover:bg-ink-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <Printer className="size-4" aria-hidden="true" />
              <span>
                Cetak {printFormat === 'surat_jalan' ? 'Surat Jalan (A4)' : 'Struk Thermal (80mm)'}
              </span>
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
