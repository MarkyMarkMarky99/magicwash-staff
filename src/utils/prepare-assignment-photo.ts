import { encodeCanvasToJpeg, fileToImage } from './imageCompression'

const MAX_SIDE = 1600
const MAX_BYTES = 1024 * 1024
const JPEG_QUALITIES = [0.8, 0.7, 0.6, 0.5]

export async function prepareAssignmentPhoto(file: File): Promise<string> {
  const image: HTMLImageElement = await fileToImage(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare assignment photo')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)

  for (const quality of JPEG_QUALITIES) {
    const jpeg: Blob | null = await encodeCanvasToJpeg(canvas, quality)
    if (jpeg?.type !== 'image/jpeg' || jpeg.size === 0) throw new Error('Could not encode assignment photo')
    if (jpeg.size > MAX_BYTES) continue

    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const url = String(reader.result)
        resolve(url.slice(url.indexOf(',') + 1))
      }
      reader.onerror = reader.onabort = () => reject(new Error('Could not read assignment photo'))
      reader.readAsDataURL(jpeg)
    })
  }

  throw new Error('Assignment photo exceeds 1 MiB')
}
