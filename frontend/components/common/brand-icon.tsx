import Image from "next/image";
import logo from "@/assets/bharatpath-icon.png";

/** The same BharatPath mark in every portal and authentication flow. */
export function BrandIcon({
  alt = "BharatPath",
  className = "h-9 w-9",
  sizes = "48px",
}: {
  readonly alt?: string;
  readonly className?: string;
  readonly sizes?: string;
}) {
  return (
    <Image
      src={logo}
      alt={alt}
      className={`bp-brand-logo shrink-0 object-contain ${className}`}
      sizes={sizes}
      priority
    />
  );
}
