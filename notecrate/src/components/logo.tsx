// The NoteCrate logo: public/logo.png, black on transparent. Set the size with
// a height class.
export function Logo({ className = "h-9" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a small fixed file, nothing to optimize
  return <img src="/logo.png" alt="NoteCrate" width={670} height={160} className={`w-auto ${className}`} />;
}
