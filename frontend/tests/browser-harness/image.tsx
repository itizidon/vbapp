import type { ImgHTMLAttributes } from "react";
export default function Image({
  src,
  alt,
  className,
  sizes,
  loading,
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src: string | { src: string };
  fill?: boolean;
  priority?: boolean;
}) {
  return (
    // Real image optimization is provided by Next.js outside this Vite harness.
    // eslint-disable-next-line @next/next/no-img-element
    <img className={className} sizes={sizes} loading={loading} alt={alt} src={typeof src === "string" ? src : src.src} />
  );
}
