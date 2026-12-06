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
          width: 320,
          margin: 2,
          errorCorrectionLevel: 'M',
        })
        if (!alive || !barcodeRef.current) return
        JsBarcode.default(barcodeRef.current, order.delivery_code!, {
          format: 'CODE128',
          width: 1.6,
          height: 44,
          margin: 4,
          displayValue: true,
          fontSize: 11,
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
            <td style="text-align: center; color: #4b5563;">${idx + 1}</td>
            <td>
              <strong>${item.product_name}</strong>${
                item.qty_requested > (item.qty_approved ?? 0)
                  ? `<div style="font-size: 8pt; color: #6b7280;">Diminta: ${item.qty_requested} ${item.product_unit}</div>`
                  : ''
              }
            </td>
            <td style="text-align: center;">${item.product_unit}</td>
            <td style="text-align: right; font-weight: 700; font-size: 10pt;">${item.qty_approved}</td>
            <td style="text-align: center; color: #6b7280; font-size: 8.5pt;">[ &nbsp; ]</td>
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
      justify-content: space-between;
      align-items: center;
      border: 1px solid #111827;
      border-radius: 4px;
      padding: 10px 14px;
      margin-bottom: 14px;
      gap: 14px;
    }
    .sj-verif-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .sj-verif-qr {
      width: 96px;
      height: 96px;
      flex-shrink: 0;
    }
    .sj-verif-text h4 {
      font-size: 9.5pt;
      font-weight: 700;
      color: #111827;
      margin-bottom: 3px;
    }
    .sj-verif-text p {
      font-size: 8.5pt;
      color: #374151;
      line-height: 1.35;
      max-width: 310px;
    }
    .sj-verif-barcode {
      text-align: center;
      flex-shrink: 0;
    }
    .sj-verif-barcode svg {
      max-width: 185px;
      height: auto;
    }
    .sj-signatures {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 12px;
      margin-top: 8px;
      text-align: center;
    }
    .sj-sig-col {
      border: 1px solid #d1d5db;
      border-radius: 4px;
      padding: 8px;
    }
    .sj-sig-title {
      font-size: 8pt;
      font-weight: 600;
      color: #4b5563;
    }
    .sj-sig-space {
      height: 46px;
    }
    .sj-sig-name {
      font-size: 8.5pt;
      font-weight: 700;
      color: #111827;
      border-top: 1px solid #9ca3af;
      padding-top: 4px;
      margin: 0 8px;
    }
    .sj-sig-date {
      font-size: 7.5pt;
      color: #6b7280;
      margin-top: 2px;
    }
    .sj-footer-note {
      margin-top: 10px;
      font-size: 7.5pt;
      color: #6b7280;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="sj-container">
    <div class="sj-header">
      <div>
        <h1 class="sj-brand-name">DAISUKI</h1>
        <p class="sj-brand-sub">Gudang Distribusi Pusat · Surat Penyerahan Barang</p>
      </div>
      <div class="sj-title-box">
        <h2 class="sj-title">SURAT JALAN</h2>
        <span class="sj-status">Dalam Pengiriman</span>
      </div>
    </div>

    <div class="sj-grid">
      <div class="sj-card">
        <div class="sj-card-title">Informasi Pengiriman</div>
        <table>
          <tr>
            <td class="lbl">No. Surat Jalan</td>
            <td class="val" style="font-family: monospace;">${order.delivery_code || order.order_no}</td>
          </tr>
          <tr>
            <td class="lbl">No. Pesanan (PO)</td>
            <td class="val" style="font-family: monospace;">${order.order_no}</td>
          </tr>
          <tr>
            <td class="lbl">Tanggal Kirim</td>
            <td class="val">${shippedDate}</td>
          </tr>
        </table>
      </div>

      <div class="sj-card">
        <div class="sj-card-title">Tujuan Penerima (Mitra)</div>
        <table>
          <tr>
            <td class="lbl">Nama Mitra</td>
            <td class="val">${order.partner_name} (${partnerTypeLabel})</td>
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
          <th style="width: 34px; text-align: center;">No</th>
          <th>Nama Produk</th>
          <th style="width: 70px; text-align: center;">Satuan</th>
          <th style="width: 85px; text-align: right;">Jumlah</th>
          <th style="width: 75px; text-align: center;">Cek Fisik</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3" style="text-align: right;">TOTAL (${shippedItems.length} item):</td>
          <td style="text-align: right; font-size: 10.5pt;">${total} pcs</td>
          <td style="text-align: center; font-size: 8pt;">[ &nbsp; ] Lengkap</td>
        </tr>
      </tfoot>
    </table>

    <div class="sj-verification">
      <div class="sj-verif-left">
        <img src="${qr}" class="sj-verif-qr" alt="QR Code" />
        <div class="sj-verif-text">
          <h4>Pindai untuk Konfirmasi Penerimaan</h4>
          <p>PIC mitra memindai QR Code atau memasukkan kode surat jalan di portal Daisuki Mitra saat barang tiba.</p>
        </div>
      </div>
      <div class="sj-verif-barcode">
        ${barcodeSvgHtml}
      </div>
    </div>

    <div class="sj-signatures">
      <div class="sj-sig-col">
        <p class="sj-sig-title">Diserahkan Oleh,</p>
        <div class="sj-sig-space"></div>
        <p class="sj-sig-name">Admin Gudang Pusat</p>
        <p class="sj-sig-date">Tgl: ________________</p>
      </div>
      <div class="sj-sig-col">
        <p class="sj-sig-title">Pengemudi / Kurir,</p>
        <div class="sj-sig-space"></div>
        <p class="sj-sig-name">Ekspedisi Logistik</p>
        <p class="sj-sig-date">Tgl: ________________</p>
      </div>
      <div class="sj-sig-col">
        <p class="sj-sig-title">Diterima Oleh,</p>
        <div class="sj-sig-space"></div>
        <p class="sj-sig-name">PIC Cabang Mitra</p>
        <p class="sj-sig-date">Tgl: ________________</p>
      </div>
    </div>

    <p class="sj-footer-note">Dokumen pengiriman Daisuki Inventory · Simpan 1 rangkap untuk arsip.</p>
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
              {/* Tampilan Preview: A4 Surat Jalan */}
              {printFormat === 'surat_jalan' ? (
                <div className="mx-auto w-full max-w-2xl rounded-lg border border-line/80 bg-surface p-6 sm:p-8 text-xs text-ink-900 shadow-md">
                  {/* Kop Resmi Surat Jalan */}
                  <div className="flex items-end justify-between border-b-2 border-ink-900 pb-3">
                    <div>
                      <span className="text-xl font-extrabold tracking-tight text-ink-900">
                        DAISUKI
                      </span>
                      <p className="mt-0.5 text-[11px] text-muted">
                        Gudang Distribusi Pusat · Surat Penyerahan Barang
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-base font-extrabold uppercase tracking-wide text-ink-900">
                        SURAT JALAN
                      </span>
                      <div>
                        <span className="mt-1 inline-block rounded border border-ink-900 px-2 py-0.5 text-[10px] font-bold uppercase text-ink-900">
                          Dalam Pengiriman
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Info Box: 2 Kolom Rapi */}
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-line bg-paper/50 p-3 space-y-1.5">
                      <p className="font-bold uppercase tracking-wider text-[10px] text-muted">
                        Informasi Pengiriman
                      </p>
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-muted">No. Surat Jalan:</span>
                          <strong className="font-mono text-ink-900">{order.delivery_code || order.order_no}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">No. Pesanan (PO):</span>
                          <strong className="font-mono text-ink-900">{order.order_no}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">Tanggal Kirim:</span>
                          <span className="tabular-nums text-ink-800">{shippedDate}</span>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-lg border border-line bg-paper/50 p-3 space-y-1.5">
                      <p className="font-bold uppercase tracking-wider text-[10px] text-muted">
                        Tujuan Penerima (Mitra)
                      </p>
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-muted">Mitra Cabang:</span>
                          <strong className="text-ink-900">{order.partner_name}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted">Tipe Cabang:</span>
                          <span className="font-medium text-ink-800">{partnerTypeLabel || 'Mitra'}</span>
                        </div>
                        <div>
                          <span className="text-muted">Alamat:</span>{' '}
                          <span className="text-ink-800">{order.partner_address || 'Alamat cabang terdaftar'}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Catatan Admin jika ada */}
                  {order.admin_note || order.note ? (
                    <div className="mt-2.5 rounded border border-line/70 bg-amber-50/60 px-3 py-2 text-xs text-amber-950">
                      <span className="font-bold text-amber-900">Catatan Pengiriman:</span>{' '}
                      <span>{order.admin_note || order.note}</span>
                    </div>
                  ) : null}

                  {/* Tabel Muatan Barang */}
                  <table className="mt-3.5 w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-y border-ink-300 bg-ink-50 text-ink-900">
                        <th className="py-2 px-2.5 text-center font-bold w-10">No</th>
                        <th className="py-2 px-2.5 text-left font-bold">Nama Produk / Barang</th>
                        <th className="py-2 px-2.5 text-center font-bold w-20">Satuan</th>
                        <th className="py-2 px-2.5 text-right font-bold w-24">Jumlah</th>
                        <th className="py-2 px-2.5 text-center font-bold w-20">Cek Fisik</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {shippedItems.map((item, idx) => (
                        <tr key={item.id} className="hover:bg-paper/40">
                          <td className="py-2 px-2.5 text-center text-muted tabular-nums">{idx + 1}</td>
                          <td className="py-2 px-2.5">
                            <span className="font-semibold text-ink-900">{item.product_name}</span>
                            {item.qty_requested > (item.qty_approved ?? 0) ? (
                              <span className="block text-[10px] text-muted">
                                Diminta: {item.qty_requested} {item.product_unit}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2 px-2.5 text-center text-muted">{item.product_unit}</td>
                          <td className="py-2 px-2.5 text-right font-bold tabular-nums text-ink-900">
                            {item.qty_approved}
                          </td>
                          <td className="py-2 px-2.5 text-center font-mono text-muted text-[11px]">[ &nbsp; ]</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-ink-900 font-bold bg-paper/80">
                        <td colSpan={3} className="py-2.5 px-2.5 text-right uppercase tracking-wider text-muted">
                          Total ({shippedItems.length} item):
                        </td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums text-ink-900 text-sm">
                          {total} pcs
                        </td>
                        <td className="py-2.5 px-2.5 text-center text-[10px] font-semibold text-muted">
                          [ &nbsp; ] Lengkap
                        </td>
                      </tr>
                    </tfoot>
                  </table>

                  {/* QR Code & Barcode Verifikasi */}
                  <div className="mt-4 flex flex-col sm:flex-row items-center justify-between gap-4 rounded-lg border border-ink-900/70 p-3 bg-white">
                    <div className="flex items-center gap-3">
                      {qr ? (
                        <img
                          src={qr}
                          alt="QR Code Verifikasi"
                          className="size-24 shrink-0 bg-white p-1 border border-line"
                        />
                      ) : (
                        <div className="size-24 shrink-0 rounded-md bg-ink-100 flex items-center justify-center text-[10px] text-muted">
                          Memuat QR...
                        </div>
                      )}
                      <div>
                        <p className="font-bold text-xs text-ink-900">
                          Pindai untuk Konfirmasi Penerimaan
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted leading-relaxed">
                          PIC mitra memindai QR Code atau memasukkan kode surat jalan di portal Daisuki Mitra saat barang tiba.
                        </p>
                      </div>
                    </div>

                    <div className="text-center shrink-0">
                      {barcodeSvgHtml ? (
                        <div
                          className="[&_svg]:max-w-[180px] [&_svg]:h-auto"
                          dangerouslySetInnerHTML={{ __html: barcodeSvgHtml }}
                        />
                      ) : (
                        <div className="h-10 w-28 rounded bg-ink-100 animate-pulse" />
                      )}
                    </div>
                  </div>

                  {/* 3 Kolom Tanda Tangan Serah Terima */}
                  <div className="mt-5 grid grid-cols-3 gap-3 border-t border-line/80 pt-4 text-center">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                        Diserahkan Oleh,
                      </p>
                      <div className="h-14" />
                      <p className="border-t border-ink-300 pt-1 font-semibold text-ink-900 text-xs">
                        Admin Gudang Pusat
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                        Pengemudi / Kurir,
                      </p>
                      <div className="h-14" />
                      <p className="border-t border-ink-300 pt-1 font-semibold text-ink-900 text-xs">
                        Ekspedisi Logistik
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                        Diterima Oleh,
                      </p>
                      <div className="h-14" />
                      <p className="border-t border-ink-300 pt-1 font-semibold text-ink-900 text-xs">
                        PIC Cabang Mitra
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
