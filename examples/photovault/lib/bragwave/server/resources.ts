import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

type PhotoRecord = {
  id: string
  ownerId: string
  objectKey: string
  size: number
  contentType: string
  createdAt: string
}

const data = join(process.cwd(), '.photovault-data')
const objectPath = (key: string) => join(data, 'objects', key)
export const photoResources = {
  async session(headers: Headers) {
    const token = process.env.PHOTOVAULT_TEST_TOKEN
    if (process.env.NODE_ENV !== 'development' || !token) return null
    return headers.get('cookie')?.split(';').some(cookie => cookie.trim() === `photovault-test=${token}`)
      ? 'photovault-test-user'
      : null
  },
  async put(key: string, bytes: Buffer) {
    await mkdir(join(data, 'objects'), { recursive: true, mode: 0o700 })
    await writeFile(objectPath(key), bytes, { flag: 'wx', mode: 0o600 })
  },
  async persist(photo: PhotoRecord) {
    const directory = join(data, 'metadata')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await writeFile(join(directory, `${photo.id}.json`), JSON.stringify(photo), { flag: 'wx', mode: 0o600 })
  },
  async remove(key: string) {
    await unlink(objectPath(key))
  },
}
