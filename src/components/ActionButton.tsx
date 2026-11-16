import { Button, type ButtonProps } from '@astryxdesign/core/Button';

// An explicit name is retained even in accessibility trees that omit the visual text.
export function ActionButton(props: ButtonProps) {
  return <Button {...props} aria-label={props.label} />;
}
