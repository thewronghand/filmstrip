// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isModalOpen } from '@/lib/cover-nav';

function page(html: string) {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}

describe('isModalOpen', () => {
  it('닫힌 <dialog role="alertdialog">만 있으면 열린 모달이 없다(소유자 화면의 확인 창)', () => {
    expect(isModalOpen(page('<dialog role="alertdialog"></dialog><dialog role="alertdialog"></dialog>'))).toBe(false);
  });
  it('열린 <dialog>가 있으면 열린 모달이다', () => {
    expect(isModalOpen(page('<dialog role="alertdialog"></dialog><dialog open></dialog>'))).toBe(true);
  });
  it('<dialog>가 아닌 role="dialog" 요소는 열린 모달로 본다', () => {
    expect(isModalOpen(page('<div role="dialog"></div>'))).toBe(true);
    expect(isModalOpen(page('<section role="alertdialog"></section>'))).toBe(true);
  });
  it('아무것도 없으면 열린 모달이 없다', () => {
    expect(isModalOpen(page('<main></main>'))).toBe(false);
  });
});
