import { cn } from "@/lib/utils";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

export interface GarlandCornerProps {
  position?: "top-right" | "top-left" | "bottom-right" | "bottom-left";
  size?: "sm" | "md" | "lg" | "hero";
  className?: string;
}

const POSITION_CLASSES: Record<NonNullable<GarlandCornerProps["position"]>, string> = {
  "top-right": "-top-2.5 -right-2.5",
  "top-left": "-top-2.5 -left-2.5 scale-x-[-1]",
  "bottom-right": "-bottom-2.5 -right-2.5 scale-y-[-1]",
  "bottom-left": "-bottom-2.5 -left-2.5 scale-[-1]",
};

const SIZE_CLASSES: Record<NonNullable<GarlandCornerProps["size"]>, string> = {
  sm: "w-16 h-16 sm:w-20 sm:h-20",
  md: "w-20 h-20 sm:w-24 sm:h-24",
  lg: "w-24 h-24 sm:w-28 sm:h-28",
  hero: "w-32 h-32 sm:w-44 sm:h-44 lg:w-52 lg:h-52",
};

/**
 * Natural botanical Christmas floral garland corner spray (green evergreen pine & holly leaves,
 * small red winter blossoms and berries, fine antique-gold stem accents).
 * Uses a genuine alpha-transparent PNG so it rests cleanly on both light and dark surfaces
 * without boxy backgrounds or obscuring card content.
 */
export function GarlandCorner({
  position = "top-right",
  size = "sm",
  className,
}: GarlandCornerProps) {
  const { isNewYearActive } = useNewYearTheme();
  if (isNewYearActive) return (
    <div aria-hidden="true" className={cn("newyear-corner-burst absolute z-20 pointer-events-none select-none", POSITION_CLASSES[position], SIZE_CLASSES[size], className)} />
  );
  return (
    <img
      src="/assets/xmas-garland-corner.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn(
        "pointer-events-none select-none absolute z-20 object-contain transition-opacity duration-300",
        "dark:brightness-105 dark:contrast-105",
        POSITION_CLASSES[position],
        SIZE_CLASSES[size],
        className
      )}
    />
  );
}

export interface GarlandBorderStripProps {
  /** Height in pixels of the slender repeating botanical garland border */
  height?: number;
  className?: string;
}

/**
 * Slender horizontal repeating Christmas floral garland border (green pine/holly/eucalyptus foliage,
 * small red winter flowers & berries, subtle fine gold accents).
 */
export function GarlandBorderStrip({ height = 24, className }: GarlandBorderStripProps) {
  const { isNewYearActive } = useNewYearTheme();
  if (isNewYearActive) return (
    <div aria-hidden="true" className={cn("newyear-festival-strip pointer-events-none select-none w-full", className)} style={{ height: `${height}px` }} />
  );
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none select-none w-full bg-repeat-x bg-center dark:brightness-105 dark:contrast-105",
        className
      )}
      style={{
        height: `${height}px`,
        backgroundImage: "url('/assets/xmas-garland-strip.png')",
        backgroundSize: `auto ${height}px`,
      }}
    />
  );
}
