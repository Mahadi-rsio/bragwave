import { Plus, Trash2 } from 'lucide-react'
import type { Control, NodeValue } from '../src/node-kit'
import type { Field } from '../src/function-project'
import { Button } from './ui/button'
import { Dropdown } from './ui/dropdown'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Switch } from './ui/switch'

function ObjectFields({ fields, update }: { fields: Field[]; update: (fields: Field[]) => void }) {
  function changeField(index: number, next: Partial<Field>) {
    update(fields.map((field, i) => i === index ? { ...field, ...next } : field))
  }
  return <div className="data-editor">
    {fields.map((field, index) => <div className="record-row" key={index}>
      <label>Parameter name<Input value={field.name} onChange={event => changeField(index, { name: event.target.value })} /></label>
      <div className="field-choice">Type<Dropdown label={'Type for ' + field.name} value={typeof field.value}
        options={['string', 'number', 'boolean'].map(value => ({ value, label: value }))} onChange={type => {
        const defaults: Record<string, NodeValue> = { string: '', number: 0, boolean: false }
        changeField(index, { value: defaults[type] })
      }} /></div>
      <label>Value{typeof field.value === 'boolean' ? <Switch checked={field.value} onCheckedChange={value => changeField(index, { value })} />
        : <Input type={typeof field.value === 'number' ? 'number' : 'text'} value={field.value}
          onChange={event => changeField(index, { value: event.target.type === 'number' ? Number(event.target.value) : event.target.value })} />}</label>
      <Button size="icon" variant="ghost" aria-label={`Remove field ${index + 1}`}
        onClick={() => update(fields.filter((_, i) => i !== index))}><Trash2 /></Button>
    </div>)}
    <Button variant="outline" size="sm" disabled={fields.length >= 32} onClick={() => {
      let name = 'value'
      for (let i = 2; fields.some(field => field.name === name); i++) name = `value${i}`
      update([...fields, { name, value: '' }])
    }}><Plus /> Add field</Button>
  </div>
}

export function NodeSettings({ controls, settings, update }: {
  controls: readonly Control[]
  settings: Record<string, unknown>
  update: (id: string, value: unknown) => void
}) {
  return <div className="node-settings">{controls.map(control => {
    const id = `node-control-${control.id}`
    const value = settings[control.id]
    return <div className="field" key={control.id}>
      <Label htmlFor={id}>{control.label}</Label>
      {control.type === 'fields' ? <ObjectFields fields={Array.isArray(value) ? value : []} update={value => update(control.id, value)} />
        : control.type === 'textarea' ? <textarea id={id} value={String(value ?? '')} rows={5}
          placeholder={control.placeholder} onChange={event => update(control.id, event.target.value)} />
        : control.type === 'switch' ? <Switch id={id} checked={Boolean(value)} onCheckedChange={checked => update(control.id, checked)} />
        : control.type === 'checkbox' ? <input type="checkbox" id={id} checked={Boolean(value)}
          onChange={event => update(control.id, event.target.checked)} />
        : control.type === 'number' || control.type === 'slider' ? <>
          <Input id={id} type={control.type === 'number' ? 'number' : 'range'} value={String(value ?? control.min)}
            min={control.min} max={control.max} onChange={event => update(control.id, Number(event.target.value))} />
          {control.type === 'slider' && <output htmlFor={id}>{String(value)}</output>}
        </> : <Input id={id} value={String(value ?? '')}
          placeholder={'placeholder' in control ? control.placeholder : undefined} onChange={event => update(control.id, event.target.value)} />}
      {control.help && <p>{control.help}</p>}
    </div>
  })}</div>
}
