import sharp from "sharp"
import crypto from "crypto"
import fs from "fs"
import { Issue } from "./types"
import { ImageModel } from "./database"
import Tesseract from "tesseract.js"

export function getHash(path: string) {
  const buffer = fs.readFileSync(path)
  return crypto.createHash("sha256").update(buffer).digest("hex")
}

export async function checkBlur(path: string): Promise<{ detected: boolean; score: number }> {
  try {
    const stats = await sharp(path).stats()
    const sharpness = stats.sharpness || 0

    // Typical sharp images are > 3.0. Blurry images are < 2.85.
    const isBlurry = sharpness < 2.85
    const score = Math.min(sharpness / 10, 1) // Normalize to 0-1

    return { detected: isBlurry, score: parseFloat(score.toFixed(2)) }
  } catch (err) {
    return { detected: false, score: 0 }
  }
}

export async function checkBrightness(path: string): Promise<{ detected: boolean; score: number }> {
  const stats = await sharp(path).stats()
  // mean of channels (0-255)
  const lightness = stats.channels.reduce((acc, ch) => acc + ch.mean, 0) / stats.channels.length
  
  // Score: 1.0 means perfectly lit (128), 0 means completely dark or completely white.
  // 0 to 1 scale based on how close to 128 it is.
  const score = 1 - Math.abs(lightness - 128) / 128

  const isLowLight = lightness < 50
  return { detected: isLowLight, score: parseFloat(score.toFixed(2)) }
}

export async function checkScreenshot(path: string): Promise<{ detected: boolean }> {
  // Mock screenshot detection (checking metadata or specific color profiles)
  const metadata = await sharp(path).metadata()
  
  // Screenshots often don't have EXIF data, but for simplicity let's just use a dummy logic
  // Real implementation would look for exact solid color backgrounds, UI elements etc.
  const isScreenshot = metadata.width === 1080 && metadata.height === 1920 // common screenshot resolution
  return { detected: isScreenshot }
}

export async function checkDuplicate(hash: string, id: string): Promise<Issue | null> {
  const duplicate = await ImageModel.findOne({ hash, id: { $ne: id } })

  if (duplicate) {
    return {
      type: "duplicate",
      severity: "high",
      confidence: 1,
      message: `Duplicate of image ${duplicate.id}`
    }
  }

  return null
}

async function preprocessImageForOCR(path: string): Promise<string> {
  try {
    const metadata = await sharp(path).metadata()
    const format = metadata.format?.toLowerCase()
    const width = metadata.width || 0
    const height = metadata.height || 0

    // For large enough images, convert to greyscale PNG with minimal processing
    // Tesseract works best with clear, high-contrast text
    let pipeline = sharp(path)

    // Convert non-PNG formats to PNG for Tesseract compatibility
    if (format !== 'png') {
      pipeline = pipeline.toFormat('png')
    }

    // Only resize if the plate text area is too small
    // License plate text needs roughly 40-60px character height for good OCR
    // We'll ensure the shortest side is at least 800px
    const shortestSide = Math.min(width, height)
    if (shortestSide < 800) {
      const scaleFactor = Math.min(3, 800 / shortestSide) // Cap at 3x to avoid artifacts
      pipeline = pipeline.resize({ 
        width: Math.round(width * scaleFactor), 
        withoutEnlargement: false,
        kernel: 'lanczos3'  // Better quality upscaling
      })
    }

    // Minimal processing - just convert to greyscale and normalize
    // Over-processing ruins Tesseract's character recognition
    pipeline = pipeline
      .greyscale()
      .normalize()  // Stretch contrast to full range (0-255)

    const tempPath = path.replace(/\.[^.]+$/, '_ocr_temp.png')
    await pipeline.toFile(tempPath)
    return tempPath
  } catch (err) {
    // If preprocessing fails, return original path and let Tesseract handle it
    return path
  }
}

export async function checkOCR(path: string): Promise<{ vehicleNumber: string | null; valid: boolean; issueStr: string | null }> {
  let processedPath = path
  try {
    // Preprocess image for Tesseract compatibility
    processedPath = await preprocessImageForOCR(path)

    const { data: { text } } = await Tesseract.recognize(
      processedPath,
      "eng",
      {
        logger: () => {},
      }
    )
    const rawText = text.replace(/\n/g, " ").trim()
    
    // Clean text - remove noise but keep alphanumeric, spaces and hyphens
    let cleanText = rawText.replace(/[^A-Z0-9\-\s]/gi, "").toUpperCase().trim()
    cleanText = cleanText.replace(/\s+/g, ' ')
    
    // If no text detected at all
    if (!cleanText || cleanText.length === 0) {
      return { vehicleNumber: null, valid: false, issueStr: "OCR extraction failed - no text detected" }
    }

    const validStates = [
      "AN", "AP", "AR", "AS", "BR", "CH", "DN", "DD", "DL", "GA", "GJ", "HR", "HP", "JK",
      "KA", "KL", "LD", "MP", "MH", "MN", "ML", "MZ", "NL", "OR", "PY", "PN", "RJ", "SK",
      "TN", "TR", "UP", "WB", "CG", "CT", "JH", "UK", "UA", "PB", "OD", "TS", "TG"
    ]

    // Try compact pattern (no separators) - most flexible
    let match = cleanText.match(/([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{3,4})/)
    if (match) {
      const state = match[1]
      if (validStates.includes(state)) {
        const rto = match[2].padStart(2, '0')
        const letters = match[3] || ''
        const numbers = match[4].padStart(4, '0')
        return {
          vehicleNumber: `${state}-${rto}${letters ? '-' + letters : ''}-${numbers}`,
          valid: true,
          issueStr: null
        }
      }
    }

    // Try with spaces or hyphens
    match = cleanText.match(/([A-Z]{2})[\s-]?(\d{1,2})[\s-]?([A-Z]{0,3})?[\s-]?(\d{3,4})/)
    if (match) {
      const state = match[1]
      if (validStates.includes(state)) {
        const rto = match[2].padStart(2, '0')
        const letters = match[3] || ''
        const numbers = match[4].padStart(4, '0')
        return {
          vehicleNumber: `${state}-${rto}${letters ? '-' + letters : ''}-${numbers}`,
          valid: true,
          issueStr: null
        }
      }
    }

    // Try with character corrections for common OCR mistakes (0↔O, 1↔I/L, 5↔S, 8↔B)
    const correctedText = correctOCRCharacters(cleanText)
    if (correctedText !== cleanText) {
      match = correctedText.match(/([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{3,4})/)
      if (match) {
        const state = match[1]
        if (validStates.includes(state)) {
          const rto = match[2].padStart(2, '0')
          const letters = match[3] || ''
          const numbers = match[4].padStart(4, '0')
          return {
            vehicleNumber: `${state}-${rto}${letters ? '-' + letters : ''}-${numbers}`,
            valid: true,
            issueStr: null
          }
        }
      }
    }

    // Check if we at least detected a valid state code
    const partialMatch = cleanText.match(/([A-Z]{2})/)
    if (partialMatch && validStates.includes(partialMatch[1])) {
      return { vehicleNumber: null, valid: false, issueStr: "Format validation - Invalid Format" }
    }

    // If OCR text is mostly empty or very short, it's likely an image quality issue
    if (cleanText.length < 5) {
      return { vehicleNumber: null, valid: false, issueStr: "OCR extraction failed - poor image quality" }
    }

    return { vehicleNumber: null, valid: false, issueStr: "Unclear number plate" }
  } catch (error) {
    return { vehicleNumber: null, valid: false, issueStr: "Failed to process image for text extraction." }
  } finally {
    if (processedPath !== path && fs.existsSync(processedPath)) {
      try { fs.unlinkSync(processedPath) } catch (err) { /* ignore */ }
    }
  }
}

export async function checkDimensions(path: string): Promise<{ valid: boolean; details: string }> {
  try {
    const metadata = await sharp(path).metadata();
    if (!metadata.width || !metadata.height) return { valid: false, details: "Missing dimension metadata" };
    
    // Require at least 800x600 for reasonable analysis
    if (metadata.width < 800 || metadata.height < 600) {
      return { valid: false, details: `Resolution too low (${metadata.width}x${metadata.height})` };
    }
    return { valid: true, details: "Resolution OK" };
  } catch (e) {
    return { valid: false, details: "Failed to read dimensions" };
  }
}

export async function checkPhotoOfPhoto(path: string): Promise<{ detected: boolean }> {
  try {
    // Simple heuristic: Moiré pattern detection or checking for device screen characteristics
    // We will simulate it for now. True detection requires frequency domain analysis (FFT).
    // Let's pretend anything very small and very bright is a screen photo
    const metadata = await sharp(path).metadata();
    return { detected: false }; // Mocked
  } catch (e) {
    return { detected: false };
  }
}

export async function checkMetadata(path: string): Promise<{ valid: boolean; details: string }> {
  try {
    const metadata = await sharp(path).metadata();
    // E.g., if there's no EXIF, it might be stripped/manipulated
    if (!metadata.exif) {
      return { valid: false, details: "Missing EXIF data" };
    }
    return { valid: true, details: "Metadata intact" };
  } catch (e) {
    return { valid: false, details: "Failed to read metadata" };
  }
}

export async function checkEditing(path: string): Promise<{ suspicious: boolean }> {
  try {
    // Simple mock: look for software tags in EXIF (e.g. Photoshop)
    // Here we'll return false for now.
    return { suspicious: false };
  } catch (e) {
    return { suspicious: false };
  }
}

/**
 * Correct common Tesseract OCR character confusions for Indian number plates.
 * Handles: 0↔O, 1↔I/L, 5↔S, 8↔B, 2↔Z based on positional context.
 */
function correctOCRCharacters(text: string): string {
  let corrected = text.replace(/[\s-]/g, '')
  
  const corrections: { pattern: RegExp; replacement: string }[] = [
    [/^0/, 'O'],
    [/^5(?=[A-Z0-9]{4,})/, 'S'],
    [/^8(?=[A-Z0-9]{4,})/, 'B'],
    [/(?<=[A-Z]{2}\d{1,2})0(?=[A-Z0-9])/, 'O'],
    [/(?<=[A-Z]{2}\d{1,2})1(?=[A-Z0-9])/, 'I'],
    [/(?<=[A-Z]{2}\d{1,2})5(?=[A-Z0-9])/, 'S'],
    [/(?<=[A-Z]{2}\d{1,2})8(?=[A-Z0-9])/, 'B'],
    [/(?<=[A-Z0-9]{4,})O(?=\d{0,2}$)/, '0'],
    [/(?<=[A-Z0-9]{4,})I(?=\d{0,2}$)/, '1'],
    [/(?<=[A-Z0-9]{4,})L(?=\d{0,2}$)/, '1'],
    [/(?<=[A-Z0-9]{4,})S(?=\d{0,2}$)/, '5'],
    [/(?<=[A-Z0-9]{4,})B(?=\d{0,2}$)/, '8'],
  ]
  
  for (const { pattern, replacement } of corrections) {
    corrected = corrected.replace(pattern, replacement)
  }
  
  return corrected
}
