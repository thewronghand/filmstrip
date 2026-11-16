import { TextInput } from '@astryxdesign/core/TextInput';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FloatingField, floatingFieldState } from '@/components/FloatingField';

describe('floating field', () => {
  it.each([
    { hasValue: false, focused: false, state: 'resting' },
    { hasValue: false, focused: true, state: 'raised' },
    { hasValue: true, focused: false, state: 'raised' },
    { hasValue: true, focused: true, state: 'raised' },
  ] as const)('uses $state when value=$hasValue and focus=$focused', ({ hasValue, focused, state }) => {
    expect(floatingFieldState(hasValue, focused)).toBe(state);
  });

  it.each([
    { value: '', state: 'resting' },
    { value: '100', state: 'raised' },
  ])('renders the $state state and keeps the label associated', ({ value, state }) => {
    const markup = renderToStaticMarkup(<FloatingField hasValue={Boolean(value)}><TextInput label="ISO" value={value} /></FloatingField>);
    expect(markup).toContain(`data-floating="${state}"`);
    const labelId = markup.match(/<label[^>]*for="([^"]+)"/)?.[1];
    expect(labelId).toBeTruthy();
    expect(markup).toContain(`id="${labelId}"`);
  });
});
