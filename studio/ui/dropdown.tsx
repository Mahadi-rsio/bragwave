import * as Menu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './button'

type Option = { value: string; label: ReactNode; disabled?: boolean }

export function Dropdown({ label, value, options, onChange, disabled, invalid, trigger }: {
  label: string
  value?: string
  options: Option[]
  onChange: (value: string) => void
  disabled?: boolean
  invalid?: boolean
  trigger?: ReactNode
}) {
  return <Menu.Root modal={false}>
    <Menu.Trigger asChild>
      <Button aria-label={label} aria-invalid={invalid} disabled={disabled}
        variant={trigger ? 'ghost' : 'outline'} className={trigger ? 'menu-trigger' : 'choice-trigger'}>
        {trigger ?? <><span>{options.find(option => option.value === value)?.label}</span><ChevronDown /></>}
      </Button>
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content align="end" sideOffset={5} collisionPadding={8} className="dropdown-content">
        {options.map(option => <Menu.Item key={option.value} disabled={option.disabled}
          className="dropdown-item" onSelect={() => onChange(option.value)}>
          <span>{option.label}</span>
          {option.value === value && <Check size={15} />}
        </Menu.Item>)}
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>
}
