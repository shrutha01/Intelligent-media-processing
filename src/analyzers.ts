import sharp from "sharp"
import crypto from "crypto"
import fs from "fs"
import db from "./database"
import { Issue } from "./types"

export function getHash(path: string) {
  const buffer = fs.readFileSync(path)
  return crypto.createHash("sha256").update(buffer).digest("hex")
}

export async function checkBlur(path: string): Promise<Issue | null> {
  const stats = await sharp(path).stats()

  // Use standard deviation as sharpness approximation
  const stdDev = stats.channels[0].stdev

  if (stdDev < 20) {
    return {
      type: "blurry",
      severity: "high",
      confidence: 0.8,
      message: "Low edge contrast detected (possible blur)"
    }
  }

  return null
}

export async function checkBrightness(path: string): Promise<Issue | null> {
  const stats = await sharp(path).stats()
  const brightness = stats.channels[0].mean

  if (brightness < 40) {
    return {
      type: "low_light",
      severity: "medium",
      confidence: 0.75,
      message: "Image too dark"
    }
  }

  return null
}

export async function checkScreenshot(path: string): Promise<Issue | null> {
  const meta = await sharp(path).metadata()

  const commonScreens = [
    [1920, 1080],
    [1366, 768],
    [1440, 900]
  ]

  const isScreen = commonScreens.some(
    ([w, h]) =>
      Math.abs((meta.width || 0) - w) < 10 &&
      Math.abs((meta.height || 0) - h) < 10
  )

  if (isScreen) {
    return {
      type: "screenshot",
      severity: "medium",
      confidence: 0.6,
      message: "Matches common screen resolution"
    }
  }

  return null
}

export function checkDuplicate(hash: string, id: string): Issue | null {
  const duplicate = db.data?.images.find(
    image => image.hash === hash && image.id !== id
  )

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