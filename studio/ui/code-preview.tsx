import { useState } from 'react'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { sql } from '@codemirror/lang-sql'
import { Check, Copy } from 'lucide-react'
import { Button } from './button'

// CodeMirror inserts its layout and token styles at runtime.
const styleNonce = document.querySelector<HTMLMetaElement>('meta[name=studio-style-nonce]')?.content ?? ''
const previewStyles = EditorView.cspNonce.of(styleNonce)

const languages = {
  ts: [previewStyles, javascript({ typescript: true })],
  json: [previewStyles, json()],
  sql: [previewStyles, sql()],
}

export function CodePreview({ code, language, title }: {
  code: string
  language: keyof typeof languages
  title: string
}) {
  const [copy, setCopy] = useState('Copy')
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setCopy('Copied')
    } catch {
      setCopy('Select text to copy')
    }
  }
  return <div className="code-preview">
    <div className="code-header"><strong>{title}</strong>
      <Button variant="ghost" size="sm" onClick={copyCode} onBlur={() => setCopy('Copy')}>
        {copy === 'Copied' ? <Check /> : <Copy />} {copy}
      </Button>
    </div>
    <CodeMirror value={code} readOnly editable={false} extensions={languages[language]}
      basicSetup={{ foldGutter: false, highlightActiveLine: false, highlightActiveLineGutter: false }}
      maxHeight="48dvh" />
  </div>
}
