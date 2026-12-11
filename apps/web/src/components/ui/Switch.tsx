export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  "aria-label": string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, "aria-label": ariaLabel, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-11 w-[59px] shrink-0 items-center justify-center disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex h-[31px] w-[51px] items-center rounded-full transition-colors duration-200 ease-out ${
          checked ? "bg-accent" : "bg-fill"
        }`}
      >
        <span
          className={`inline-block h-[27px] w-[27px] rounded-full bg-white shadow transition-transform duration-200 ease-out ${
            checked ? "translate-x-[22px]" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}
