import { Queue, Worker } from "bullmq"
import IORedis from "ioredis"
import db from "./database"
import { Status } from "./types"
import * as analyzer from "./analyzers"

const connection = new IORedis({
  maxRetriesPerRequest: null
})

export const imageQueue = new Queue("images", { connection })

new Worker(
  "images",
  async job => {
    const { id, path } = job.data

    console.log("🔄 Processing image:", id)

    const image = db.data?.images.find(i => i.id === id)
    if (!image) return

    try {
      image.status = Status.PROCESSING
      await db.write()

      const hash = analyzer.getHash(path)

      const [blur, light, screen] = await Promise.all([
        analyzer.checkBlur(path),
        analyzer.checkBrightness(path),
        analyzer.checkScreenshot(path)
      ])

      const duplicate = db.data?.images.find(
        i => i.hash === hash && i.id !== id
      )

      const issues = [blur, light, screen].filter(Boolean)

      if (duplicate) {
        issues.push({
          type: "duplicate",
          severity: "high",
          confidence: 1,
          message: `Duplicate of ${duplicate.id}`
        })
      }

      image.status = Status.COMPLETED
      image.issues = issues
      image.hash = hash

      await db.write()

      console.log("✅ Completed:", id)

    } catch (err: any) {
      image.status = Status.FAILED
      image.failure = err.message
      await db.write()

      console.error("❌ Failed:", err)
    }
  },
  { connection }
)