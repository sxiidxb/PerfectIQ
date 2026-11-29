/**
 * PerfectIQ brand mark.
 *
 * The IQ monogram is the focal point: a charcoal tile with a luminous lime
 * "IQ" and a soft top shine. The wordmark keeps "Perfect" in white and sets
 * the same lime glow on "IQ" so the mark and type read as one identity.
 *
 * Intentionally not a play button, gauge or any other platform trope.
 */
export function Logo({ mark = true, word = true }: { mark?: boolean; word?: boolean }) {
  return (
    <span className="piq-logo" role="img" aria-label="PerfectIQ">
      {mark && (
        <span className="piq-mark" aria-hidden="true">
          IQ
        </span>
      )}
      {word && (
        <span className="piq-word" aria-hidden="true">
          Perfect<span className="piq-iq">IQ</span>
        </span>
      )}
    </span>
  );
}
