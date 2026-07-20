import { Low } from "lowdb"
import { JSONFile } from "lowdb/node"

type Image = {
  id: string
  filename: string
  path: string
  status: string
  issues?: any[]
  hash?: string
  failure?: string
}

type Data = {
  images: Image[]
}

const adapter = new JSONFile<Data>("database.json")
const db = new Low<Data>(adapter, { images: [] })

export async function initDB() {
  await db.read()
  db.data ||= { images: [] }
  await db.write()
}

export default db