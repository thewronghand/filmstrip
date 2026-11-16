import { expect, it } from 'vitest';
import { updateDraftBrand, type PresetDraft } from '@/components/PresetForm';

const draft: PresetDraft = {
  key: 'camera:new', kind: 'camera', brand: '', name: '', lens: '', iso: null,
  searchTerm: '', searchEdited: false, dirty: false,
};

it('updates the default search with the brand until the user edits it', () => {
  const automatic = updateDraftBrand(draft, 'Minolta');
  expect(automatic.searchTerm).toBe('Minolta logo');
  expect(automatic.dirty).toBe(true);
  const edited = { ...automatic, searchTerm: 'Konica Minolta', searchEdited: true };
  expect(updateDraftBrand(edited, 'Kyocera').searchTerm).toBe('Konica Minolta');
  expect(updateDraftBrand(automatic, '').dirty).toBe(true);
});
