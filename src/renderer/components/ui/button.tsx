import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ButtonHTMLAttributes } from "react";
const button = cva("tv-btn", {
  variants: {
    variant: {
      default: "",
      primary: "tv-primary",
      ghost: "tv-ghost",
      danger: "tv-danger",
    },
    size: { default: "", icon: "tv-icon", small: "tv-small" },
  },
  defaultVariants: { variant: "default", size: "default" },
});
export function Button({
  variant,
  size,
  asChild,
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof button> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      type={type}
      className={twMerge(clsx(button({ variant, size }), className))}
      {...props}
    />
  );
}
