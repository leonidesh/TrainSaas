import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { csvChunks, type CsvQuery } from './cert-csv.js'

const port = parentPort!
const { path, query }: { path: string; query: CsvQuery } = workerData
const db = new DatabaseSync(path, { readOnly: true })
const chunks = csvChunks(db, query)
port.on('message', () => {
  const part = chunks.next()
  if (part.done) {
    db.close()
    port.postMessage(null)
    port.close()
  } else {
    port.postMessage(part.value)
  }
})
