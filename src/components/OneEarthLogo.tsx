import type { ComponentProps } from "react";

export function OneEarthLogo(props: Pick<ComponentProps<"img">, "className" | "width" | "height">) {
  return <img {...props} src="/brand/OneEarth-lockup-light-transparent.svg?v=1.6" alt="OneEarth" />;
}
