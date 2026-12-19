import { jsPDF } from 'jspdf'

export interface PdfExportItem {
  product_name: string
  sold_qty?: number
  unit_price?: number
  subtotal?: number
  current_stock?: number
  stock_status?: string
}

export interface PdfMonthlyWeekItem {
  week_number: number
  week_label: string
  date_range: string
  units_sold: number
  omzet_rp: number
}

export interface PdfMonthlyBreakdown {
  month: string
  month_label: string
  total_units_sold: number
  total_omzet_rp: number
  weekly_breakdown: PdfMonthlyWeekItem[]
  highest_week?: PdfMonthlyWeekItem | null
}

export interface PdfExportData {
  title?: string
  file_name?: string
  doc_type?: string
  period?: string
  partner_name?: string
  city?: string
  generated_at?: string
  summary_metrics?: {
    total_units_sold?: number
    total_revenue?: number
    formatted_revenue?: string
    top_product?: string
  }
  items?: PdfExportItem[]
  monthly_breakdowns?: PdfMonthlyBreakdown[]
  recommendation?: string
}

function formatRupiah(val?: number): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '-'
  return `Rp ${Math.round(val).toLocaleString('id-ID')}`
}

/**
 * Menggambar cap stempel resmi melingkar Daisuki B2B Inventory berbasis vektor
 * agar 100% tajam di setiap pembesaran PDF tanpa bergantung pada gambar eksternal.
 */
function drawOfficialStamp(
  doc: jsPDF,
  cx: number,
  cy: number,
  stampDate: string,
  docCode: string,
) {
  // Warna merah tinta stempel resmi Daisuki
  const stampR = 185
  const stampG = 35
  const stampB = 30

  doc.saveGraphicsState()
  doc.setDrawColor(stampR, stampG, stampB)
  doc.setTextColor(stampR, stampG, stampB)

  // Lingkaran luar tebal + lingkaran tengah tipis + lingkaran dalam
  doc.setLineWidth(0.75)
  doc.circle(cx, cy, 15.5, 'S')

  doc.setLineWidth(0.28)
  doc.circle(cx, cy, 14.1, 'S')

  doc.setLineWidth(0.25)
  doc.circle(cx, cy, 9.6, 'S')

  // Pita horizontal di tengah stempel (efek stempel resmi perusahaan)
  doc.setFillColor(255, 255, 255)
  doc.rect(cx - 15.2, cy - 3.3, 30.4, 6.6, 'F')
  doc.setLineWidth(0.45)
  doc.line(cx - 15.0, cy - 3.3, cx + 15.0, cy - 3.3)
  doc.line(cx - 15.0, cy + 3.3, cx + 15.0, cy + 3.3)

  // Teks atas dalam cincin
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(5.4)
  doc.text('DAISUKI B2B INVENTORY', cx, cy - 10.7, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(4.6)
  doc.text('OFFICIAL VERIFIED', cx, cy - 5.4, { align: 'center' })

  // Teks utama di pita tengah
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.6)
  doc.text('TERVERIFIKASI', cx, cy + 1.0, { align: 'center' })

  // Teks bawah dalam cincin (tanggal & kode)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(4.9)
  doc.text(stampDate.toUpperCase(), cx, cy + 6.9, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(4.4)
  doc.text(docCode, cx, cy + 11.7, { align: 'center' })

  // Aksen titik di sisi kiri & kanan pita
  doc.setFillColor(stampR, stampG, stampB)
  doc.circle(cx - 12.6, cy, 0.55, 'F')
  doc.circle(cx + 12.6, cy, 0.55, 'F')

  doc.restoreGraphicsState()
}

export function generateDaisukiPdf(data: PdfExportData): boolean {
  try {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    })

    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const margin = 15
    const contentWidth = pageWidth - margin * 2
    const docCode = `DSK-${Date.now().toString(36).toUpperCase().slice(-6)}`
    const nowDate = new Date()
    const defaultDateStr = nowDate.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
    const stampDate = nowDate.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })

    const partner = data.partner_name?.trim() || 'Mitra Cabang'
    const period = data.period?.trim() || '7 Hari Terakhir'
    const dateStr = data.generated_at?.trim() || defaultDateStr
    const city = data.city?.trim() ? ` (${data.city.trim()})` : ''
    const title = data.title?.trim() || 'Laporan Rekapitulasi Penjualan & Omset'

    let y = 14

    // 1. Header Brand Bar (Merah Daisuki #D9302A)
    doc.setFillColor(217, 48, 42)
    doc.rect(margin, y, contentWidth, 2.2, 'F')
    y += 8

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(15)
    doc.setTextColor(28, 26, 36) // #1C1A24
    doc.text('DAISUKI B2B INVENTORY', margin, y)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(106, 100, 115) // #6A6473
    doc.text('Central Kitchen & Multi-Branch Supply Management System', margin, y + 4.3)

    // Pill badge kanan atas: OFFICIAL REPORT
    const badgeW = 33
    const badgeH = 6.2
    doc.setFillColor(253, 238, 236) // #FDEEEC
    doc.roundedRect(pageWidth - margin - badgeW, y - 4.5, badgeW, badgeH, 3, 3, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.2)
    doc.setTextColor(217, 48, 42)
    doc.text('OFFICIAL REPORT', pageWidth - margin - badgeW / 2, y - 0.5, {
      align: 'center',
    })

    y += 9.5
    doc.setDrawColor(235, 227, 222) // #EBE3DE
    doc.setLineWidth(0.35)
    doc.line(margin, y, pageWidth - margin, y)
    y += 7

    // 2. Judul Laporan & Kartu Metadata 2 Kolom
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13.5)
    doc.setTextColor(28, 26, 36)
    const titleLines = doc.splitTextToSize(title, contentWidth) as string[]
    doc.text(titleLines, margin, y)
    y += titleLines.length * 5.6 + 2

    const metaHeight = 16.5
    doc.setFillColor(250, 246, 243) // #FAF6F3
    doc.setDrawColor(235, 227, 222) // #EBE3DE
    doc.setLineWidth(0.25)
    doc.roundedRect(margin, y, contentWidth, metaHeight, 2.5, 2.5, 'FD')

    const midX = margin + contentWidth * 0.56
    doc.setFontSize(7.5)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(106, 100, 115)
    doc.text('Cabang / Entitas', margin + 4, y + 5.5)
    doc.text('Periode Laporan', margin + 4, y + 11.8)
    doc.text('Waktu Cetak', midX, y + 5.5)
    doc.text('Kode Dokumen', midX, y + 11.8)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.2)
    doc.setTextColor(28, 26, 36)
    const entityText = `${partner}${city}`
    doc.text(entityText.length > 38 ? `${entityText.slice(0, 36)}...` : entityText, margin + 30, y + 5.5)
    doc.text(period.length > 38 ? `${period.slice(0, 36)}...` : period, margin + 30, y + 11.8)
    doc.text(dateStr, midX + 24, y + 5.5)
    doc.setTextColor(217, 48, 42)
    doc.text(docCode, midX + 24, y + 11.8)

    y += metaHeight + 6.5

    // 3. Kartu Ringkasan KPI (3 Kolom, tanpa teks terpotong)
    const cardGap = 3.5
    const cardWidth = (contentWidth - cardGap * 2) / 3
    const cardHeight = 20

    const items = Array.isArray(data.items) ? data.items : []
    const computedSold = items.reduce((sum, item) => sum + (Number(item.sold_qty) || 0), 0)
    const computedRevenue = items.reduce(
      (sum, item) =>
        sum +
        (typeof item.subtotal === 'number'
          ? item.subtotal
          : (Number(item.sold_qty) || 0) * (Number(item.unit_price) || 15000)),
      0,
    )

    const totalSold = data.summary_metrics?.total_units_sold ?? computedSold
    const totalRevText =
      data.summary_metrics?.formatted_revenue ||
      formatRupiah(data.summary_metrics?.total_revenue ?? computedRevenue)
    const topProd =
      data.summary_metrics?.top_product?.trim() ||
      (items.length > 0
        ? [...items].sort((a, b) => (b.sold_qty || 0) - (a.sold_qty || 0))[0]?.product_name
        : '-') ||
      '-'

    // Card 1: Total Terjual
    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(235, 227, 222)
    doc.roundedRect(margin, y, cardWidth, cardHeight, 2.5, 2.5, 'FD')
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.2)
    doc.setTextColor(106, 100, 115)
    doc.text('Total terjual', margin + 3.8, y + 5.8)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12.5)
    doc.setTextColor(28, 26, 36)
    doc.text(`${totalSold.toLocaleString('id-ID')} pcs`, margin + 3.8, y + 14)

    // Card 2: Estimasi Total Omset
    const card2X = margin + cardWidth + cardGap
    doc.setFillColor(253, 238, 236) // #FDEEEC
    doc.setDrawColor(246, 206, 202)
    doc.roundedRect(card2X, y, cardWidth, cardHeight, 2.5, 2.5, 'FD')
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.2)
    doc.setTextColor(180, 35, 24)
    doc.text('Estimasi total omset', card2X + 3.8, y + 5.8)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(217, 48, 42)
    doc.text(totalRevText, card2X + 3.8, y + 14)

    // Card 3: Produk Terlaris (multi-line clean wrap, tidak terpotong!)
    const card3X = margin + (cardWidth + cardGap) * 2
    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(235, 227, 222)
    doc.roundedRect(card3X, y, cardWidth, cardHeight, 2.5, 2.5, 'FD')
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.2)
    doc.setTextColor(106, 100, 115)
    doc.text('Produk terlaris', card3X + 3.8, y + 5.8)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.8)
    doc.setTextColor(28, 26, 36)
    const topProdLines = (doc.splitTextToSize(topProd, cardWidth - 7.6) as string[]).slice(0, 2)
    doc.text(topProdLines, card3X + 3.8, y + (topProdLines.length > 1 ? 11.2 : 13.6))

    y += cardHeight + 8

    // 4. Tabel Rincian Per Produk
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10.5)
    doc.setTextColor(28, 26, 36)
    doc.text('Rincian per produk', margin, y)
    y += 3.8

    // Definisi kolom bersih (rata kiri untuk produk, rata kanan untuk angka, tengah untuk status)
    const col = {
      product: margin + 3.5,
      soldRight: margin + 84,
      priceRight: margin + 112,
      subtotalRight: margin + 143,
      stockRight: margin + 162,
      statusCenter: margin + 171,
    }

    const drawTableHeader = (startY: number) => {
      doc.setFillColor(246, 241, 238) // #F6F1EE
      doc.setDrawColor(235, 227, 222)
      doc.setLineWidth(0.25)
      doc.roundedRect(margin, startY, contentWidth, 8, 1.8, 1.8, 'FD')

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.4)
      doc.setTextColor(106, 100, 115)
      doc.text('Produk', col.product, startY + 5.2)
      doc.text('Terjual', col.soldRight, startY + 5.2, { align: 'right' })
      doc.text('Harga Satuan', col.priceRight, startY + 5.2, { align: 'right' })
      doc.text('Subtotal omset', col.subtotalRight, startY + 5.2, { align: 'right' })
      doc.text('Sisa stok', col.stockRight, startY + 5.2, { align: 'right' })
      doc.text('Status', col.statusCenter, startY + 5.2, { align: 'center' })
      return startY + 8
    }

    y = drawTableHeader(y)

    if (items.length === 0) {
      doc.setFillColor(255, 255, 255)
      doc.setDrawColor(235, 227, 222)
      doc.rect(margin, y, contentWidth, 12, 'FD')
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8.2)
      doc.setTextColor(106, 100, 115)
      doc.text(
        'Ringkasan agregat ditampilkan pada kartu metrik di atas (tidak ada rincian per item).',
        margin + contentWidth / 2,
        y + 7.2,
        { align: 'center' },
      )
      y += 12
    } else {
      items.forEach((item, idx) => {
        const prodLines = doc.splitTextToSize(item.product_name || '-', 58) as string[]
        const rowHeight = Math.max(8.5, prodLines.length * 4.2 + 4)

        if (y + rowHeight > pageHeight - 52) {
          doc.addPage()
          y = 18
          y = drawTableHeader(y)
        }

        if (idx % 2 === 1) {
          doc.setFillColor(252, 250, 248)
          doc.rect(margin, y, contentWidth, rowHeight, 'F')
        }
        doc.setDrawColor(235, 227, 222)
        doc.setLineWidth(0.2)
        doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight)

        const textY = y + (prodLines.length > 1 ? 4.8 : 5.6)

        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8.2)
        doc.setTextColor(28, 26, 36)
        doc.text(prodLines, col.product, textY)

        const soldQty = Number(item.sold_qty ?? 0)
        const defaultPrice = (item.product_name || '').toLowerCase().includes('seblak') ? 27500 : 25000
        const unitPrice = typeof item.unit_price === 'number' ? item.unit_price : defaultPrice
        const subtotal =
          typeof item.subtotal === 'number' ? item.subtotal : soldQty * unitPrice

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.2)
        doc.setTextColor(28, 26, 36)
        doc.text(`${soldQty.toLocaleString('id-ID')} pcs`, col.soldRight, textY, {
          align: 'right',
        })
        doc.setTextColor(106, 100, 115)
        doc.text(formatRupiah(unitPrice), col.priceRight, textY, { align: 'right' })

        doc.setFont('helvetica', 'bold')
        doc.setTextColor(28, 26, 36)
        doc.text(formatRupiah(subtotal), col.subtotalRight, textY, { align: 'right' })

        doc.setFont('helvetica', 'normal')
        doc.setTextColor(28, 26, 36)
        const stockText =
          typeof item.current_stock === 'number'
            ? `${item.current_stock.toLocaleString('id-ID')} pcs`
            : '-'
        doc.text(stockText, col.stockRight, textY, { align: 'right' })

        // Pill status warna halus
        const rawStatus = (item.stock_status || 'Aman').trim()
        const stLower = rawStatus.toLowerCase()
        let pillBg: [number, number, number] = [229, 245, 238] // success-soft
        let pillFg: [number, number, number] = [18, 128, 92] // success
        if (stLower.includes('kritis') || stLower.includes('habis')) {
          pillBg = [254, 236, 234] // danger-soft
          pillFg = [180, 35, 24] // danger
        } else if (stLower.includes('waspada') || stLower.includes('menipis')) {
          pillBg = [254, 241, 220] // warning-soft
          pillFg = [178, 94, 9] // warning
        }

        const statusW = 15.5
        const statusH = 4.8
        doc.setFillColor(...pillBg)
        doc.roundedRect(
          col.statusCenter - statusW / 2,
          textY - 3.4,
          statusW,
          statusH,
          2.2,
          2.2,
          'F',
        )
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(6.8)
        doc.setTextColor(...pillFg)
        doc.text(rawStatus.slice(0, 9), col.statusCenter, textY - 0.2, {
          align: 'center',
        })

        y += rowHeight
      })

      // Baris Total di bawah tabel
      doc.setFillColor(250, 246, 243)
      doc.setDrawColor(235, 227, 222)
      doc.setLineWidth(0.3)
      doc.rect(margin, y, contentWidth, 8.5, 'FD')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8.4)
      doc.setTextColor(28, 26, 36)
      doc.text('Total keseluruhan', col.product, y + 5.5)
      doc.text(`${totalSold.toLocaleString('id-ID')} pcs`, col.soldRight, y + 5.5, {
        align: 'right',
      })
      doc.setTextColor(217, 48, 42)
      doc.text(totalRevText, col.subtotalRight, y + 5.5, { align: 'right' })
      y += 8.5
    }

    // 4b. Tabel Rincian Mingguan per Bulan (Minggu 1 - Minggu 4 & Minggu Tertinggi)
    const monthlyBreakdowns = Array.isArray(data.monthly_breakdowns) ? data.monthly_breakdowns : []
    for (const month of monthlyBreakdowns) {
      const weeks = Array.isArray(month.weekly_breakdown) ? month.weekly_breakdown : []
      if (!weeks.length) continue
      const sectionHeight = 16 + weeks.length * 7.8 + 8.5
      if (y + sectionHeight > pageHeight - 48) {
        doc.addPage()
        y = 18
      }

      y += 7
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10)
      doc.setTextColor(28, 26, 36)
      doc.text(`Rincian mingguan — ${month.month_label}`, margin, y)
      if (month.highest_week) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7.6)
        doc.setTextColor(217, 48, 42)
        doc.text(
          `Tertinggi: ${month.highest_week.week_label} (${month.highest_week.date_range})`,
          pageWidth - margin,
          y,
          { align: 'right' },
        )
      }
      y += 3.5

      doc.setFillColor(246, 241, 238)
      doc.setDrawColor(235, 227, 222)
      doc.setLineWidth(0.25)
      doc.roundedRect(margin, y, contentWidth, 7.6, 1.8, 1.8, 'FD')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.3)
      doc.setTextColor(106, 100, 115)
      doc.text('Minggu', margin + 3.5, y + 5)
      doc.text('Rentang Tanggal', margin + 46, y + 5)
      doc.text('Terjual', margin + 108, y + 5, { align: 'right' })
      doc.text('Omset', margin + 146, y + 5, { align: 'right' })
      doc.text('Keterangan', margin + 168, y + 5, { align: 'center' })
      y += 7.6

      weeks.forEach((wk, idx) => {
        const isPeak = Boolean(month.highest_week && month.highest_week.week_number === wk.week_number && (wk.omzet_rp > 0 || wk.units_sold > 0))
        if (isPeak) {
          doc.setFillColor(254, 242, 242)
          doc.rect(margin, y, contentWidth, 7.6, 'F')
        } else if (idx % 2 === 1) {
          doc.setFillColor(252, 250, 248)
          doc.rect(margin, y, contentWidth, 7.6, 'F')
        }
        doc.setDrawColor(235, 227, 222)
        doc.setLineWidth(0.2)
        doc.line(margin, y + 7.6, pageWidth - margin, y + 7.6)

        doc.setFont('helvetica', isPeak ? 'bold' : 'normal')
        doc.setFontSize(8)
        doc.setTextColor(28, 26, 36)
        doc.text(wk.week_label, margin + 3.5, y + 5)
        doc.setTextColor(106, 100, 115)
        doc.text(wk.date_range, margin + 46, y + 5)
        doc.setTextColor(28, 26, 36)
        doc.text(`${Number(wk.units_sold ?? 0).toLocaleString('id-ID')} pcs`, margin + 108, y + 5, { align: 'right' })
        doc.setFont('helvetica', 'bold')
        doc.text(formatRupiah(wk.omzet_rp), margin + 146, y + 5, { align: 'right' })

        if (isPeak) {
          doc.setFillColor(217, 48, 42)
          doc.roundedRect(margin + 157, y + 1.5, 21, 4.6, 2, 2, 'F')
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(6.5)
          doc.setTextColor(255, 255, 255)
          doc.text('TERTINGGI', margin + 167.5, y + 4.7, { align: 'center' })
        } else {
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(7.2)
          doc.setTextColor(130, 124, 138)
          doc.text('-', margin + 167.5, y + 5, { align: 'center' })
        }
        y += 7.6
      })

      doc.setFillColor(250, 246, 243)
      doc.setDrawColor(235, 227, 222)
      doc.rect(margin, y, contentWidth, 7.8, 'FD')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.8)
      doc.setTextColor(28, 26, 36)
      doc.text(`Subtotal ${month.month_label}`, margin + 3.5, y + 5.1)
      doc.text(`${Number(month.total_units_sold ?? 0).toLocaleString('id-ID')} pcs`, margin + 108, y + 5.1, { align: 'right' })
      doc.setTextColor(217, 48, 42)
      doc.text(formatRupiah(month.total_omzet_rp), margin + 146, y + 5.1, { align: 'right' })
      y += 7.8
    }

    y += 7

    // 5. Kotak Catatan & Rekomendasi AI (tinggi dinamis sesuai panjang teks)
    if (data.recommendation?.trim()) {
      const recLines = doc.splitTextToSize(
        data.recommendation.trim(),
        contentWidth - 10,
      ) as string[]
      const boxHeight = Math.max(16, recLines.length * 4.2 + 10)

      if (y + boxHeight > pageHeight - 56) {
        doc.addPage()
        y = 18
      }

      doc.setFillColor(250, 246, 243)
      doc.setDrawColor(235, 227, 222)
      doc.setLineWidth(0.3)
      doc.roundedRect(margin, y, contentWidth, boxHeight, 2.5, 2.5, 'FD')

      // Garis aksen vertikal kiri warna brand
      doc.setFillColor(217, 48, 42)
      doc.rect(margin, y + 1.5, 1.4, boxHeight - 3, 'F')

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8)
      doc.setTextColor(28, 26, 36)
      doc.text('Catatan & rekomendasi operasional', margin + 5, y + 5.6)

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(106, 100, 115)
      doc.text(recLines, margin + 5, y + 10.2)

      y += boxHeight + 7
    }

    // 6. Blok Pengesahan & Cap Stempel Resmi Daisuki
    const stampBlockHeight = 42
    if (y + stampBlockHeight > pageHeight - 20) {
      doc.addPage()
      y = 22
    }

    const sigBlockY = Math.max(y + 4, pageHeight - 60)
    const sigRightX = pageWidth - margin - 52

    // Kiri: Keterangan keabsahan dokumen
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(28, 26, 36)
    doc.text('Keterangan Dokumen', margin, sigBlockY + 4)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.4)
    doc.setTextColor(106, 100, 115)
    const authNotes = doc.splitTextToSize(
      'Laporan ini disusun secara otomatis dari data transaksi & laporan stok aktual Daisuki B2B Inventory dan disahkan secara digital.',
      contentWidth - 70,
    ) as string[]
    doc.text(authNotes, margin, sigBlockY + 9)

    // Kanan: Blok Tanda Tangan + Cap Stempel Melingkar Resmi
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.6)
    doc.setTextColor(106, 100, 115)
    doc.text(`Disahkan di Pusat, ${dateStr}`, sigRightX + 26, sigBlockY + 2, {
      align: 'center',
    })

    // Gambar cap stempel resmi di atas area tanda tangan
    drawOfficialStamp(doc, sigRightX + 26, sigBlockY + 19.5, stampDate, docCode)

    // Garis & nama penanggung jawab di bawah stempel
    doc.setDrawColor(180, 174, 185)
    doc.setLineWidth(0.3)
    doc.line(sigRightX + 4, sigBlockY + 35.5, sigRightX + 48, sigBlockY + 35.5)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(28, 26, 36)
    doc.text('Daisuki B2B Operations', sigRightX + 26, sigBlockY + 39.5, {
      align: 'center',
    })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(106, 100, 115)
    doc.text('PT Daisuki Berkah Pangan Nusantara', sigRightX + 26, sigBlockY + 43, {
      align: 'center',
    })

    // 7. Footer di setiap halaman
    const totalPages = doc.getNumberOfPages()
    for (let page = 1; page <= totalPages; page++) {
      doc.setPage(page)
      const footerY = pageHeight - 11
      doc.setDrawColor(235, 227, 222)
      doc.setLineWidth(0.25)
      doc.line(margin, footerY - 3.5, pageWidth - margin, footerY - 3.5)

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7)
      doc.setTextColor(135, 128, 142)
      doc.text(
        `PT Daisuki Berkah Pangan Nusantara  ·  Dokumen Resmi (${docCode})`,
        margin,
        footerY,
      )
      doc.text(
        `Halaman ${page} dari ${totalPages}`,
        pageWidth - margin,
        footerY,
        { align: 'right' },
      )
    }

    const cleanFileName = (
      data.file_name || `Laporan_Daisuki_${Date.now()}.pdf`
    ).replace(/[^\w.-]/g, '_')
    doc.save(cleanFileName)
    return true
  } catch (err) {
    console.error('[PDF GENERATION ERROR]', err)
    return false
  }
}
