"""Generate a washable tag comparison sheet; printing requires --print."""

import argparse
from datetime import date
from pathlib import Path

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.code128 import Code128
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas


TAG_IDS = ["Vkba1uX4", "yT8eFMiA", "6pZTrqxD", "5fPYCJpe", "18806075", "20775019"]
# One row per ID: QR at each size (mm), then Code 128 as the reference.
QR_SIZES = [20, 18, 16, 14]
DEFAULT_PRINTER = "HP30051B (HP Smart Tank 580-590 series)"


def draw_tag(pdf, tag_id, x, y, qr_size=None):
    qr = qr_size is not None
    pdf.saveState()
    pdf.setStrokeColor(colors.grey)
    pdf.setLineWidth(0.15 * mm)
    pdf.setDash(1 * mm, 1 * mm)
    pdf.rect(x, y, 35 * mm, 35 * mm)
    pdf.setDash()
    pdf.setFillColor(colors.grey)
    pdf.setFont("Helvetica", 5)
    pdf.drawString(x + 1.5 * mm, y + 1.5 * mm, f"QR {qr_size}" if qr else "C128")
    pdf.setFillColor(colors.black)

    if qr:
        size = qr_size * mm
        symbol = QrCodeWidget(tag_id, barLevel="M", barBorder=0)
        left, bottom, right, top = symbol.getBounds()
        scale = size / (right - left)
        drawing = Drawing(size, size, transform=[
            scale, 0, 0, scale, -left * scale, -bottom * scale,
        ])
        drawing.add(symbol)
        # Keep a 4-module quiet zone clear on every side, text included.
        quiet = 4 * size / symbol.qr.getModuleCount()
        text_top = 5.1 * mm
        qr_y = y + text_top + quiet + (35 * mm - text_top - 2 * quiet - size) / 2
        renderPDF.draw(drawing, pdf, x + (35 * mm - size) / 2, qr_y)
    else:
        # Ten modules of white space on each side, included in the 33 mm.
        probe = Code128(tag_id, barWidth=1, lquiet=10, rquiet=10,
                        barHeight=15 * mm, humanReadable=False, quiet=True)
        bar_width = 33 * mm / probe.width
        symbol = Code128(tag_id, barWidth=bar_width,
                         lquiet=10 * bar_width, rquiet=10 * bar_width,
                         barHeight=15 * mm, humanReadable=False, quiet=True)
        symbol.drawOn(pdf, x + (35 * mm - symbol.width) / 2, y + 11 * mm)
        print(f"{tag_id}: barWidth = {bar_width / mm:.6f} mm")

    pdf.setFont("Helvetica", 8)
    pdf.drawCentredString(x + 17.5 * mm, y + 3 * mm, tag_id)
    pdf.restoreState()


def write_pdf(path):
    pdf = canvas.Canvas(str(path), pagesize=A4)
    pdf.setTitle("Tag scan test QR vs Code128 - 35 mm")
    width, height = A4
    margin, gap, size = 10 * mm, 3 * mm, 35 * mm
    columns = len(QR_SIZES) + 1
    row_top = height - margin - 10 * mm
    footer_top = margin + 14 * mm
    rows = int((row_top - footer_top + gap) // (size + gap))
    per_page = rows
    start_x = (width - (columns * size + (columns - 1) * gap)) / 2

    for page_start in range(0, len(TAG_IDS), per_page):
        pdf.setFillColor(colors.black)
        pdf.setFont("Helvetica", 10)
        pdf.drawString(margin, height - margin,
                       f"Tag scan test - QR sizes vs Code128 - 35 mm tags   {date.today().isoformat()}")
        pdf.setStrokeColor(colors.black)
        pdf.setLineWidth(0.3 * mm)
        bar_x = (width - 50 * mm) / 2
        pdf.line(bar_x, margin, bar_x + 50 * mm, margin)
        for tick_x in (bar_x, bar_x + 50 * mm):
            pdf.line(tick_x, margin - 1.5 * mm, tick_x, margin + 1.5 * mm)
        pdf.setFont("Helvetica", 8)
        pdf.drawCentredString(width / 2, margin + 3 * mm, "must measure 50 mm")

        for index, tag_id in enumerate(TAG_IDS[page_start:page_start + per_page]):
            y = row_top - size - index * (size + gap)
            for column, qr_size in enumerate(QR_SIZES + [None]):
                draw_tag(pdf, tag_id, start_x + column * (size + gap), y, qr_size)
        pdf.showPage()
    pdf.save()


def print_pdf(path, printer):
    import fitz
    import win32con
    import win32ui
    from PIL import Image, ImageWin

    dc = win32ui.CreateDC()
    started = False
    try:
        # Always use this explicit name; never consult the default printer.
        dc.CreatePrinterDC(printer)
        dc.SetMapMode(win32con.MM_TEXT)
        dpi_x = dc.GetDeviceCaps(win32con.LOGPIXELSX)
        dpi_y = dc.GetDeviceCaps(win32con.LOGPIXELSY)
        offset_x = dc.GetDeviceCaps(win32con.PHYSICALOFFSETX)
        offset_y = dc.GetDeviceCaps(win32con.PHYSICALOFFSETY)
        with fitz.open(path) as document:
            dc.StartDoc("Tag scan test QR vs Code128")
            started = True
            for page in document:
                pixmap = page.get_pixmap(dpi=600, colorspace=fitz.csRGB, alpha=False)
                bitmap = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
                # PDF points -> printer pixels, independent of printable area.
                right = round(page.rect.width / 72 * dpi_x) - offset_x
                bottom = round(page.rect.height / 72 * dpi_y) - offset_y
                dc.StartPage()
                ImageWin.Dib(bitmap).draw(dc.GetHandleOutput(),
                                          (-offset_x, -offset_y, right, bottom))
                dc.EndPage()
            dc.EndDoc()
            started = False
    except Exception:
        if started:
            dc.AbortDoc()
        raise
    finally:
        dc.DeleteDC()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--print", dest="print_sheet", action="store_true")
    parser.add_argument("--printer", default=DEFAULT_PRINTER)
    args = parser.parse_args()
    if not args.printer.strip():
        parser.error("--printer must name a printer")
    path = Path(__file__).resolve().with_suffix(".pdf")
    write_pdf(path)
    print(path)
    if args.print_sheet:
        print_pdf(path, args.printer)


if __name__ == "__main__":
    main()
