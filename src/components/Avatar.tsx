import { initials } from '@/lib/format';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

export function Avatar({
  name,
  color,
  size = 'md',
  className = '',
}: {
  name: string;
  color: string;
  size?: AvatarSize;
  className?: string;
}) {
  return (
    <span
      className={`avatar avatar--${size} ${className}`.trim()}
      style={{ backgroundColor: color }}
      // Drawn by CSS so the initials are never read out before the person's name.
      data-initials={initials(name)}
      aria-hidden="true"
    />
  );
}
