function Icon({ children, size = 14 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

export function CopyIcon() {
  return (
    <Icon>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </Icon>
  )
}

export function CheckIcon() {
  return (
    <Icon>
      <path d="M3 8.5l3.2 3.2L13 4.8" />
    </Icon>
  )
}

export function ArrowUpIcon() {
  return (
    <Icon>
      <path d="M8 13V3" />
      <path d="M4.5 6.5 8 3l3.5 3.5" />
    </Icon>
  )
}

export function ArrowDownIcon() {
  return (
    <Icon>
      <path d="M8 3v10" />
      <path d="M4.5 9.5 8 13l3.5-3.5" />
    </Icon>
  )
}

export function CloseIcon() {
  return (
    <Icon size={12}>
      <path d="M4 4l8 8" />
      <path d="M12 4l-8 8" />
    </Icon>
  )
}

export function GripIcon() {
  return (
    <Icon size={14}>
      <circle cx="5.5" cy="4" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="4" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="8" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="8" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="12" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="12" r="0.75" fill="currentColor" stroke="none" />
    </Icon>
  )
}
