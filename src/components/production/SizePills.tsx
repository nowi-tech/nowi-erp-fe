/** A row of size buttons, toggled on and off. */
export default function SizePills({
  sizes,
  isOn,
  onToggle,
}: {
  sizes: string[];
  isOn: (size: string) => boolean;
  onToggle: (size: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {sizes.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={isOn(s)}
          onClick={() => onToggle(s)}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            isOn(s)
              ? 'bg-[var(--color-primary)] text-white'
              : 'bg-[var(--color-surface-2)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
          }`}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
