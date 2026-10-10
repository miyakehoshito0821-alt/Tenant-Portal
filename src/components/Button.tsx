import type { ButtonHTMLAttributes } from "react";

// 画面設計書 §3「実装への転記」: .btn-primary / .btn-secondary / .btn-danger / .btn-ghost → variant、.btn-sm → size="sm"
type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant: "primary" | "secondary" | "danger" | "ghost";
  size?: "md" | "sm";
};

export function Button({
  variant,
  size = "md",
  className,
  type = "button",
  ...rest
}: Props) {
  const classes = [`btn-${variant}`, size === "sm" ? "btn-sm" : null, className]
    .filter(Boolean)
    .join(" ");
  return <button type={type} className={classes} {...rest} />;
}
