/**
 * The Carol InDecor lockup: the square mark, then the name set as text.
 *
 * Built this way because the brand asset demands it. main-logo.webp is a
 * 1254x1254 square whose own artwork is cropped mid-word — "Carol InDecor"
 * runs off the bottom edge of the file. Scaled to a sidebar's height it
 * renders as a monogram with a severed word under it.
 *
 * The public site hits the same problem and solves it the same way: it sizes
 * the file to a 58px square (`.logo-img`) and sets the name beside it as
 * markup (`.logo-text` / `.logo-text-accent`, Fraunces, navy with the blue on
 * "InDecor"). Reproducing that here means the CRM's header is the site's
 * header, and the wordmark stays sharp at every size instead of being a
 * bitmap that was never drawn for it.
 */
export function BrandLockup({
  markSize = "h-9 w-9",
  textSize = "text-lg",
  showText = true,
}: {
  markSize?: string;
  textSize?: string;
  showText?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element -- Next's image
          optimizer (no sharp installed) rejects this WebP's encoding */}
      <img
        src="/brand/carol-logo.webp"
        alt=""
        aria-hidden="true"
        className={`${markSize} shrink-0 object-contain`}
      />
      {showText && (
        <span
          className={`truncate font-heading font-bold tracking-tight text-ink ${textSize}`}
        >
          Carol <span className="text-grad-blue">InDecor</span>
        </span>
      )}
    </span>
  );
}
