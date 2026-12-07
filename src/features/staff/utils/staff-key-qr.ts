import writerWasmUrl from 'zxing-wasm/writer/zxing_writer.wasm?url'

/** Renders a staff key as a black-on-white QR SVG with a quiet zone. The key never leaves this function. */
export async function staffKeyQrSvg(key: string): Promise<string> {
  const { prepareZXingModule, writeBarcode } = await import('zxing-wasm/writer')
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => path.endsWith('.wasm') ? writerWasmUrl : prefix + path,
    },
  })
  const result = await writeBarcode(key, { format: 'QRCode', options: 'ecLevel=M', addQuietZones: true })
  if (result.error || !result.svg) throw new Error('Could not draw the QR')
  // The writer emits fixed pixel width/height and no viewBox; add one so the QR scales to its box.
  return result.svg.replace(/<svg width="(\d+)" height="(\d+)"/, '<svg viewBox="0 0 $1 $2" shape-rendering="crispEdges"')
}
