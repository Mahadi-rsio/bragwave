'use client'

import { useState } from 'react'
import { api } from '../lib/bragwave/client'

export default function PhotoVault() {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  return <main style={{ maxWidth: 560, margin: '64px auto', padding: 24, fontFamily: 'system-ui' }}>
    <h1>PhotoVault</h1>
    {process.env.NODE_ENV === 'development' && <form onSubmit={async event => {
      event.preventDefault()
      const form = event.currentTarget
      const token = new FormData(form).get('token')
      if (typeof token !== 'string') return
      setBusy(true)
      try {
        const result = await fetch('/api/fixture-session', { method: 'POST', body: token })
        setStatus(result.ok ? 'Signed in as the local test user.' : 'The local test token was rejected.')
        if (result.ok) form.reset()
      } catch {
        setStatus('Could not reach the local sign-in route.')
      } finally {
        setBusy(false)
      }
    }}>
      <label htmlFor="token">Local test token</label>
      <p><input id="token" name="token" type="password" required /></p>
      <p><button disabled={busy}>Sign in</button></p>
    </form>}
    <form onSubmit={async event => {
      event.preventDefault()
      const file = new FormData(event.currentTarget).get('file')
      if (!(file instanceof File) || !file.size) return
      setBusy(true)
      setStatus('')
      try {
        const photo = await api.photos.upload({ file })
        setStatus(`Uploaded ${photo.id} (${photo.size} bytes)`)
      } catch (error) {
        setStatus(error instanceof Error ? error.message : 'Upload failed.')
      } finally {
        setBusy(false)
      }
    }}>
      <label htmlFor="file">Choose a photo</label>
      <p><input id="file" name="file" type="file" accept="image/jpeg,image/png,image/webp" required /></p>
      <button disabled={busy}>{busy ? 'Uploading…' : 'Upload photo'}</button>
    </form>
    <p role="status">{status}</p>
  </main>
}
