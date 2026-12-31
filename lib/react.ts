import { createElement, Fragment, type HTMLAttributes, type ReactElement, type ReactNode } from "react";

const marker = "pua-obf";

/** Include this selector in the server-side HTML transformation. */
export const OBFUSCATE_SELECTOR = `.${marker}`;

export interface ObfuscateProps extends Omit<HTMLAttributes<HTMLElement>, "dangerouslySetInnerHTML"> {
  as?: "span" | "div";
  /** When false, omit the children entirely and render the unmarked fallback. */
  when?: boolean;
  fallback?: ReactNode;
}

/** Marks server-rendered children for obfuscation; does not transform HTML itself. */
export function Obfuscate({
  as = "span",
  when = true,
  fallback = null,
  className,
  children,
  ...attributes
}: ObfuscateProps): ReactElement {
  if (!when) return createElement(Fragment, null, fallback);
  const classes = new Set([marker, ...(className?.split(/\s+/).filter(Boolean) ?? [])]);
  return createElement(as, { ...attributes, className: [...classes].join(" ") }, children);
}
