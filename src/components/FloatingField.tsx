'use client';

import { VStack } from '@astryxdesign/core/VStack';
import { useState, type ReactNode } from 'react';

export function floatingFieldState(hasValue: boolean, focused: boolean): 'raised' | 'resting' {
  return hasValue || focused ? 'raised' : 'resting';
}

interface Props {
  children: ReactNode;
  hasValue: boolean;
  isDate?: boolean;
}

export function FloatingField({ children, hasValue, isDate = false }: Props) {
  const [focused, setFocused] = useState(false);

  return <VStack
    className={`floating-field${isDate ? ' floating-field-date' : ''}`}
    data-floating={floatingFieldState(hasValue, focused)}
    onFocusCapture={() => setFocused(true)}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
    }}
  >{children}</VStack>;
}
