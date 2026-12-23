import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  const token = process.env.PHOTOVAULT_TEST_TOKEN
  if (process.env.NODE_ENV !== 'development' || !token) {
    return new Response(null, { status: 404 })
  }
  const host = request.headers.get('host')
  if (!host || request.headers.get('origin') !== `${new URL(request.url).protocol}//${host}`) {
    return new Response(null, { status: 403 })
  }
  if (request.headers.get('content-type') !== 'text/plain;charset=UTF-8') {
    return new Response(null, { status: 415 })
  }
  const reader = request.body?.getReader()
  if (!reader) return new Response(null, { status: 400 })
  const chunks: Buffer[] = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 256) {
      await reader.cancel().catch(() => {})
      return new Response(null, { status: 413 })
    }
    chunks.push(Buffer.from(value))
  }
  if (Buffer.concat(chunks).toString('utf8') !== token) {
    return new Response(null, { status: 401 })
  }
  const response = new NextResponse(null, { status: 204 })
  response.cookies.set('photovault-test', token, {
    httpOnly: true, sameSite: 'strict', path: '/', maxAge: 60 * 60,
  })
  return response
}
