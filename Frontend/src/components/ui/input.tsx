import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

// shadcn/ui Input with the catalog's existing sizing and colors.
export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input data-slot="input" className={cn('min-w-0', className)} {...props} />;
}
