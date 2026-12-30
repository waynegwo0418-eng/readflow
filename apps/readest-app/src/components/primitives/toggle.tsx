import clsx from 'clsx';
import * as React from 'react';

const Toggle = React.forwardRef<
  React.ComponentRef<'input'>,
  React.ComponentPropsWithoutRef<'input'>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    type='checkbox'
    className={clsx('toggle toggle-primary transition-colors duration-150', className)}
    {...props}
  />
));

export { Toggle };
