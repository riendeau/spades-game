interface AntiElevenIndicatorProps {
  /** This round's odds (0–1) of the trap firing on a qualifying 4th bid. */
  chance: number;
  /** The trap has disabled a bid for the 4th bidder this round. */
  fired: boolean;
  compact?: boolean;
}

/**
 * The anti-11 mod's status, shown to every player under the Last Trick button
 * and sized to match it. Normally it shows the round's odds; once the trap
 * fires it turns red with a "!" so the table knows the 4th bidder is
 * constrained.
 */
export function AntiElevenIndicator({
  chance,
  fired,
  compact = false,
}: AntiElevenIndicatorProps) {
  const percent = Math.round(chance * 100);
  const label = fired
    ? 'Anti-11 fired: the 4th bidder cannot bring the table to 11'
    : `Anti-11 odds this round: ${percent}%`;
  const size = compact ? 16 : 20;

  return (
    <div
      data-testid="anti-eleven-indicator"
      data-fired={fired}
      role="status"
      aria-label={label}
      title={label}
      style={{
        background: fired ? '#dc2626' : 'rgba(255,255,255,0.95)',
        color: fired ? '#fff' : '#1f2937',
        borderRadius: '8px',
        padding: compact ? '4px 6px' : '6px 8px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'default',
        userSelect: 'none',
        boxShadow: fired ? '0 0 10px rgba(220,38,38,0.8)' : undefined,
      }}
    >
      <span
        style={{
          width: size,
          height: size,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontWeight: 800,
          fontSize: fired ? size : percent === 100 ? size * 0.42 : size * 0.5,
          letterSpacing: fired ? 0 : '-0.04em',
          lineHeight: 1,
          whiteSpace: 'nowrap',
        }}
      >
        {fired ? '!' : `${percent}%`}
      </span>
    </div>
  );
}
