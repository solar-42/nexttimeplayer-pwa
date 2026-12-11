import type { ButtonHTMLAttributes, ReactNode } from "react";

const BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-[10px] font-semibold transition-transform duration-100 ease-out active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100";

const VARIANTS = {
  filled: "bg-accent-fill text-on-accent",
  tinted: "bg-accent/[0.12] text-accent-text",
  plain: "text-accent-text",
  destructive: "bg-danger text-black",
} as const;

const SIZES = {
  default: "min-h-11 px-4 text-headline",
  compact: "min-h-9 px-3 text-subhead",
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  children: ReactNode;
}

export function Button({
  variant = "plain",
  size = "default",
  className = "",
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={`${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${className}`} {...rest}>
      {children}
    </button>
  );
}
