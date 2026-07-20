import express from "express"
import multer from "multer"
import { v4 as uuid } from "uuid"
import db, { initDB } from "./database"
import { imageQueue } from "./queue"
import { Status } from "./types"

const app = express()
app.use(express.json())

const upload = multer({
  storage: multer.diskStorage({
    destination: "./uploads",
    filename: (_, file, cb) =>
      cb(null, Date.now() + "-" + file.originalname)
  })
})

app.post("/upload", upload.single("image"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" })
  }

  const id = uuid()

  db.data?.images.push({
    id,
    filename: req.file.originalname,
    path: req.file.path,
    status: Status.PENDING
  })

  await db.write()

  await imageQueue.add("process", {
    id,
    path: req.file.path
  })

  res.json({ id, status: Status.PENDING })
})

app.get("/status/:id", (req, res) => {
  const image = db.data?.images.find(i => i.id === req.params.id)

  if (!image) {
    return res.status(404).json({ error: "Not found" })
  }

  res.json({ id: image.id, status: image.status })
})

app.get("/results/:id", (req, res) => {
  const image = db.data?.images.find(i => i.id === req.params.id)

  if (!image) {
    return res.status(404).json({ error: "Not found" })
  }

  res.json(image)
})

initDB().then(() => {
  app.listen(3000, () => {
    console.log("🚀 Server running at http://localhost:3000")
  })
})