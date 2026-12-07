import { GripVerticalIcon } from 'lucide-react';
import type { ReorderHandleProps } from '@/lib/drag-reorder';

interface ReorderGripProps extends ReorderHandleProps {
  label: string;
}

/**
 * What a row is dragged by — and, for a keyboard, what moves it with the up and down arrows. The
 * handle comes from useDragReorder; the label says which row it moves.
 */
export function ReorderGrip({ label, ...handle }: ReorderGripProps) {
  return (
    <button
      type="button"
      aria-label={label}
      className="flex w-12 shrink-0 cursor-grab items-center justify-center text-muted-foreground hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none active:cursor-grabbing"
      {...handle}
    >
      <GripVerticalIcon className="size-4" />
    </button>
  );
}
